import type { SeatStatus } from '@skyops/domain';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import type { Tx } from '../../platform/index.js';
import type { AircraftCabin, LegSummary } from '../../schedule/index.js';
import { initialSeats } from './seat-layout.js';

/** A seat row as reservations reads it, with expired holds already shown as OPEN. */
export interface SeatRow {
  seatNo: string;
  status: SeatStatus;
  holdId: string | null;
  heldUntil: Date | null;
}

/**
 * Creates the seat rows for legs that have none yet. Idempotent ((leg_id, seat_no) is the key),
 * so it runs after every leg generation, next to fare buckets.
 */
export async function openSeatInventory(
  prisma: PrismaClient,
  legs: LegSummary[],
  cabins: AircraftCabin[],
): Promise<{ legs: number; seats: number }> {
  if (legs.length === 0) return { legs: 0, seats: 0 };
  // Grouped in the database: Prisma's `distinct` would load every row to do it here.
  const existing = await prisma.seatInventory.groupBy({
    by: ['legId'],
    where: { legId: { in: legs.map((l) => l.id) } },
  });
  const done = new Set(existing.map((s) => s.legId));
  const byCode = new Map(cabins.map((c) => [c.code, c]));
  const todo = legs.filter((l) => !done.has(l.id));
  const data = todo.flatMap((leg) => {
    const cabin = byCode.get(leg.aircraftType);
    if (!cabin) throw new Error(`No cabin layout for ${leg.aircraftType}`);
    return initialSeats(cabin.layout, leg.seatsTotal).map((s) => ({
      ...s,
      legId: leg.id,
    }));
  });
  if (data.length === 0) return { legs: 0, seats: 0 };
  const { count } = await prisma.seatInventory.createMany({
    data,
    skipDuplicates: true,
  });
  return { legs: todo.length, seats: count };
}

/** Every seat on a leg. A hold past its expiry reads as OPEN with no owner. */
export async function readSeats(
  prisma: PrismaClient,
  legId: string,
  now: Date,
): Promise<SeatRow[]> {
  const rows = await prisma.seatInventory.findMany({
    where: { legId },
    select: { seatNo: true, status: true, holdId: true, heldUntil: true },
  });
  return rows.map((r) =>
    r.status === 'HELD' && (!r.heldUntil || r.heldUntil <= now)
      ? { seatNo: r.seatNo, status: 'OPEN', holdId: null, heldUntil: null }
      : r,
  );
}

export type HoldOutcome =
  | { ok: true; seats: string[]; heldUntil: Date }
  | { ok: false; unavailable: string[] };

/**
 * Holds `seats` on a leg for `holdId` until `heldUntil`, all or nothing, in one statement.
 *
 * A seat can be taken when it is OPEN, when its hold has expired, or when this hold already
 * owns it (re-picking extends the hold). Candidate rows are locked with FOR UPDATE SKIP LOCKED,
 * so a racing request never waits: rows another request is holding right now are simply not
 * candidates. Only if every requested seat was locked does the UPDATE run; it also releases
 * any other seats this hold had on the leg (the party changed its mind). Under 50 parallel
 * requests for the last seat exactly one sees it as a candidate.
 */
export async function holdSeats(
  prisma: PrismaClient,
  params: {
    legId: string;
    holdId: string;
    seats: string[];
    now: Date;
    heldUntil: Date;
  },
): Promise<HoldOutcome> {
  const { legId, holdId, seats, now, heldUntil } = params;
  const held = await prisma.$queryRaw<Array<{ seatNo: string }>>`
    WITH candidates AS (
      SELECT "seatNo" FROM res_seat_inventory
      WHERE "legId" = ${legId}::uuid
        AND "seatNo" = ANY(${seats}::text[])
        AND (
          status = 'OPEN'
          OR (status = 'HELD' AND ("heldUntil" <= ${now} OR "holdId" = ${holdId}::uuid))
        )
      FOR UPDATE SKIP LOCKED
    ),
    complete AS (
      SELECT count(*) = ${seats.length} AS ok FROM candidates
    ),
    released AS (
      UPDATE res_seat_inventory
      SET status = 'OPEN', "holdId" = NULL, "heldUntil" = NULL
      WHERE "legId" = ${legId}::uuid
        AND "holdId" = ${holdId}::uuid
        AND status = 'HELD'
        AND NOT ("seatNo" = ANY(${seats}::text[]))
        AND (SELECT ok FROM complete)
      RETURNING "seatNo"
    )
    UPDATE res_seat_inventory AS s
    SET status = 'HELD', "holdId" = ${holdId}::uuid, "heldUntil" = ${heldUntil}
    FROM candidates c
    WHERE s."legId" = ${legId}::uuid
      AND s."seatNo" = c."seatNo"
      AND (SELECT ok FROM complete)
    RETURNING s."seatNo"`;
  if (held.length === seats.length) {
    return { ok: true, seats: [...seats], heldUntil };
  }
  // Nothing changed. Say which seats are gone (taken, blocked, or not on this aircraft).
  const current = new Map(
    (await readSeats(prisma, legId, now)).map((s) => [s.seatNo, s]),
  );
  const unavailable = seats.filter((seatNo) => {
    const s = current.get(seatNo);
    return !s || !(s.status === 'OPEN' || s.holdId === holdId);
  });
  // If every seat looks free now, the race was lost to a request still in flight.
  return { ok: false, unavailable: unavailable.length ? unavailable : seats };
}

/**
 * Locks up to `n` free seats on a leg, from the front, for the caller's transaction to sell. A
 * seat whose hold has expired is free, as it is everywhere else. Fewer come back when the flight
 * is that full.
 */
export async function lockFreeSeats(
  tx: Tx,
  legId: string,
  n: number,
  now: Date,
): Promise<string[]> {
  const rows = await tx.$queryRaw<Array<{ seatNo: string }>>`
    SELECT "seatNo" FROM res_seat_inventory
    WHERE "legId" = ${legId}::uuid
      AND (status = 'OPEN' OR (status = 'HELD' AND "heldUntil" <= ${now}))
    ORDER BY (regexp_replace("seatNo", '\\D', '', 'g'))::int, "seatNo"
    LIMIT ${n}
    FOR UPDATE SKIP LOCKED`;
  return rows.map((r) => r.seatNo);
}

/** Free seats per leg (open, or with an expired hold). Legs with none are left out. */
export async function countFreeSeats(
  prisma: PrismaClient,
  legIds: string[],
  now: Date,
): Promise<Map<string, number>> {
  const rows = await prisma.seatInventory.groupBy({
    by: ['legId'],
    where: {
      legId: { in: legIds },
      OR: [{ status: 'OPEN' }, { status: 'HELD', heldUntil: { lte: now } }],
    },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.legId, r._count._all]));
}

/** Gives back every seat a hold has on a leg. Returns how many were released. */
export async function releaseHold(
  prisma: PrismaClient,
  legId: string,
  holdId: string,
): Promise<number> {
  const { count } = await prisma.seatInventory.updateMany({
    where: { legId, holdId, status: 'HELD' },
    data: { status: 'OPEN', holdId: null, heldUntil: null },
  });
  return count;
}

/** Puts every expired hold back on sale. Reads already treat them as open; this tidies up. */
export async function releaseExpiredHolds(
  prisma: PrismaClient,
  now: Date,
): Promise<number> {
  const { count } = await prisma.seatInventory.updateMany({
    where: { status: 'HELD', heldUntil: { lte: now } },
    data: { status: 'OPEN', holdId: null, heldUntil: null },
  });
  return count;
}
