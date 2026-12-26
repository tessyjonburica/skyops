import {
  BOOKING_PAYMENT_MINUTES,
  bookingMachine,
  generateLocator,
  infantFare,
  type BookingStatus,
  type CreateBookingRequest,
} from '@skyops/domain';
import { randomInt } from 'node:crypto';
import { Prisma, type PrismaClient } from '../../../generated/prisma/client.js';
import { enqueueEvent, recordAudit, type Tx } from '../../platform/index.js';
import { splitSeat } from '../seats/seat-layout.js';

/** Why a booking could not be made; the service turns these into 409 problems. */
export type BookingFailure =
  | { kind: 'hold'; legId: string; detail: string }
  | { kind: 'soldOut'; legId: string }
  | { kind: 'fareChanged'; totalMinor: number };

export class BookingRejected extends Error {
  constructor(readonly failure: BookingFailure) {
    super(failure.kind);
  }
}

export const TX_OPTIONS = { maxWait: 15_000, timeout: 20_000 } as const;

export interface SoldBucket {
  id: string;
  code: string;
  priceMinor: number;
  currency: string;
}

const bySeatOrder = (a: string, b: string) => {
  const [ra, la] = splitSeat(a);
  const [rb, lb] = splitSeat(b);
  return ra - rb || la.localeCompare(lb);
};

/**
 * Turns a seat hold into a HELD booking, all in one transaction:
 * 1. the hold must still own one live seat per seated passenger on every leg (rows locked);
 * 2. each leg sells from its cheapest fare bucket that still has room for the party:
 *    `sold = sold + n WHERE sold + n <= capacity` (plus the CHECK constraint) means two
 *    bookings can never both take the last seat;
 * 3. booking, passengers, segments (with what each paid), seats SOLD, audit and outbox rows.
 * `connects[i]` says whether flight i connects to flight i + 1; the way back does not.
 * Anything that fails rolls the whole thing back.
 */
export async function createBooking(
  prisma: PrismaClient,
  request: CreateBookingRequest,
  ctx: { now: Date; userId: string | null; connects: boolean[] },
): Promise<{ locator: string }> {
  const seatedPassengers = request.passengers
    .map((p, i) => ({ ...p, index: i }))
    .filter((p) => p.type !== 'INF');
  const seated = seatedPassengers.length;
  const infants = request.passengers.length - seated;
  const expiresAt = new Date(
    ctx.now.getTime() + BOOKING_PAYMENT_MINUTES * 60_000,
  );

  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const seatsByLeg = new Map<string, string[]>();
        for (const legId of request.legIds) {
          const rows = await tx.$queryRaw<Array<{ seatNo: string }>>`
            SELECT "seatNo" FROM res_seat_inventory
            WHERE "legId" = ${legId}::uuid AND "holdId" = ${request.holdId}::uuid
              AND status = 'HELD' AND "heldUntil" > ${ctx.now}
            FOR UPDATE`;
          if (rows.length !== seated) {
            throw new BookingRejected({
              kind: 'hold',
              legId,
              detail:
                rows.length === 0
                  ? 'Your seat hold has expired. Pick your seats again.'
                  : `Your hold has ${rows.length} seats on this flight but ${seated} passengers need one.`,
            });
          }
          seatsByLeg.set(legId, rows.map((r) => r.seatNo).sort(bySeatOrder));
        }

        const sold = new Map<string, SoldBucket>();
        for (const legId of request.legIds) {
          const bucket = await sellCheapest(tx, legId, seated);
          if (!bucket) throw new BookingRejected({ kind: 'soldOut', legId });
          sold.set(legId, bucket);
        }
        const totalMinor = request.legIds.reduce((sum, legId) => {
          const price = sold.get(legId)?.priceMinor ?? 0;
          return sum + seated * price + infants * infantFare(price);
        }, 0);
        if (
          request.quotedTotalMinor !== undefined &&
          totalMinor > request.quotedTotalMinor
        ) {
          throw new BookingRejected({ kind: 'fareChanged', totalMinor });
        }

        const locator = generateLocator(randomInt);
        const lead = request.passengers.find((p) => p.type === 'ADT');
        const booking = await tx.booking.create({
          data: {
            locator,
            userId: ctx.userId,
            contactEmail: request.contact.email,
            contactLastName: (lead?.lastName ?? '').toUpperCase(),
            status: 'HELD',
            totalMinor,
            currency: sold.values().next().value?.currency ?? 'NGN',
            createdAt: ctx.now,
            expiresAt,
          },
        });

        // Adults first, so infants can point at their lap.
        const ids: string[] = [];
        const order = request.passengers
          .map((p, i) => ({ p, i }))
          .sort(
            (a, b) => Number(a.p.type === 'INF') - Number(b.p.type === 'INF'),
          );
        for (const { p, i } of order) {
          const row = await tx.passenger.create({
            data: {
              bookingId: booking.id,
              type: p.type,
              firstName: p.firstName,
              lastName: p.lastName,
              infantOfId: p.infantOf === undefined ? null : ids[p.infantOf],
            },
          });
          ids[i] = row.id;
        }

        // Segments leg by leg, so each one can point at the same passenger's onward segment.
        const segmentIds: string[][] = request.legIds.map(() => []);
        for (let l = request.legIds.length - 1; l >= 0; l--) {
          const legId = request.legIds[l] ?? '';
          const bucket = sold.get(legId);
          const seats = seatsByLeg.get(legId) ?? [];
          if (!bucket) continue;
          for (const [i, p] of request.passengers.entries()) {
            const onward = ctx.connects[l] ? segmentIds[l + 1]?.[i] : undefined;
            const segment = await tx.segment.create({
              data: {
                bookingId: booking.id,
                passengerId: ids[i] ?? '',
                legId,
                fareBucketId: bucket.id,
                fareMinor:
                  p.type === 'INF'
                    ? infantFare(bucket.priceMinor)
                    : bucket.priceMinor,
                connectsToId: onward ?? null,
              },
            });
            (segmentIds[l] ?? []).push(segment.id);
            const seatIndex = seatedPassengers.findIndex((s) => s.index === i);
            const seatNo = seatIndex >= 0 ? seats[seatIndex] : undefined;
            if (seatNo) {
              await tx.seatInventory.update({
                where: { legId_seatNo: { legId, seatNo } },
                data: {
                  status: 'SOLD',
                  segmentId: segment.id,
                  holdId: null,
                  heldUntil: null,
                },
              });
            }
          }
        }

        const summary = {
          locator,
          legIds: request.legIds,
          passengers: request.passengers.length,
          totalMinor,
        };
        await recordAudit(tx, {
          actorId: ctx.userId,
          action: 'booking.created',
          entity: 'Booking',
          entityId: booking.id,
          after: { status: 'HELD', ...summary },
          at: ctx.now,
        });
        await enqueueEvent(tx, {
          type: 'booking.created',
          payload: { bookingId: booking.id, ...summary },
          at: ctx.now,
        });
        return { locator };
      }, TX_OPTIONS);
    } catch (error) {
      // A locator collision (1 in ~887 million) just retries with a new one.
      const collision =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        JSON.stringify(error.meta ?? {}).includes('locator');
      if (!collision || attempt >= 3) throw error;
    }
  }
}

/** Sells `n` seats from the cheapest bucket on the leg that still has room, or returns null. */
export async function sellCheapest(
  tx: Tx,
  legId: string,
  n: number,
): Promise<SoldBucket | null> {
  const buckets = await tx.fareBucket.findMany({
    where: { legId },
    orderBy: { priceMinor: 'asc' },
    select: { code: true },
  });
  for (const { code } of buckets) {
    const [row] = await tx.$queryRaw<SoldBucket[]>`
      UPDATE res_fare_buckets SET sold = sold + ${n}
      WHERE "legId" = ${legId}::uuid AND code = ${code} AND sold + ${n} <= capacity
      RETURNING id, code, "priceMinor", currency`;
    if (row) return row;
  }
  return null;
}

/**
 * Sells `n` seats on a leg for passengers we are rebooking, one bucket per seat. The party shares
 * the cheapest fare with room for everyone; when no single fare has that many left, each seat
 * comes from the cheapest fare that still has one. Null when the flight can't take them all: the
 * caller must then roll back.
 */
export async function sellAcrossFares(
  tx: Tx,
  legId: string,
  n: number,
): Promise<SoldBucket[] | null> {
  const together = await sellCheapest(tx, legId, n);
  if (together) return Array.from({ length: n }, () => together);
  const out: SoldBucket[] = [];
  for (let i = 0; i < n; i++) {
    const bucket = await sellCheapest(tx, legId, 1);
    if (!bucket) return null;
    out.push(bucket);
  }
  return out;
}

/**
 * Moves a booking to a new status through the booking state machine (illegal moves throw),
 * with an audit row and an outbox event in the same transaction.
 */
export async function transitionBooking(
  tx: Tx,
  booking: { id: string; locator: string; status: BookingStatus },
  to: BookingStatus,
  ctx: { now: Date; actorId: string | null; data?: Prisma.BookingUpdateInput },
): Promise<void> {
  bookingMachine.assertTransition(booking.status, to);
  await tx.booking.update({
    where: { id: booking.id },
    data: { ...ctx.data, status: to, version: { increment: 1 } },
  });
  await recordAudit(tx, {
    actorId: ctx.actorId,
    action: `booking.${to.toLowerCase()}`,
    entity: 'Booking',
    entityId: booking.id,
    before: { status: booking.status },
    after: { status: to },
    at: ctx.now,
  });
  await enqueueEvent(tx, {
    type: 'booking.status_changed',
    payload: {
      bookingId: booking.id,
      locator: booking.locator,
      from: booking.status,
      to,
    },
    at: ctx.now,
  });
}

/**
 * Gives a booking's seats and fare inventory back: seats reopen, buckets drop by the seated
 * passengers, segments are cancelled. `only` limits it to some segments (flights already flown stay
 * as they are). Used by expiry and cancellation, inside their transaction.
 */
export async function releaseInventory(
  tx: Tx,
  bookingId: string,
  only: string[] | null = null,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE res_fare_buckets AS b SET sold = b.sold - x.n
    FROM (
      SELECT s."fareBucketId" AS id, count(*)::int AS n
      FROM res_segments s JOIN res_passengers p ON p.id = s."passengerId"
      WHERE s."bookingId" = ${bookingId}::uuid AND p.type <> 'INF' AND s.status <> 'CANCELLED'
        AND (${only}::uuid[] IS NULL OR s.id = ANY(${only}::uuid[]))
      GROUP BY s."fareBucketId"
    ) AS x
    WHERE b.id = x.id`;
  await tx.$executeRaw`
    UPDATE res_seat_inventory SET status = 'OPEN', "segmentId" = NULL
    WHERE "segmentId" IN (
      SELECT id FROM res_segments
      WHERE "bookingId" = ${bookingId}::uuid AND status <> 'CANCELLED'
        AND (${only}::uuid[] IS NULL OR id = ANY(${only}::uuid[]))
    )`;
  await tx.segment.updateMany({
    where: {
      bookingId,
      status: { not: 'CANCELLED' },
      ...(only && { id: { in: only } }),
    },
    data: { status: 'CANCELLED' },
  });
}

/**
 * Expires unpaid bookings whose payment window has passed (sim clock) and frees their seats.
 * Rows another request is working on are skipped and picked up next time.
 */
export async function expireDueBookings(
  prisma: PrismaClient,
  now: Date,
  only?: { locator: string },
): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const due = await tx.$queryRaw<Array<{ id: string; locator: string }>>`
      SELECT id, locator FROM res_bookings
      WHERE status = 'HELD' AND "expiresAt" <= ${now}
        AND (${only?.locator ?? null}::text IS NULL OR locator = ${only?.locator ?? null})
      ORDER BY "expiresAt"
      LIMIT 200
      FOR UPDATE SKIP LOCKED`;
    for (const b of due) {
      await releaseInventory(tx, b.id);
      await transitionBooking(tx, { ...b, status: 'HELD' }, 'EXPIRED', {
        now,
        actorId: null,
        data: { expiresAt: null },
      });
    }
    return due.length;
  }, TX_OPTIONS);
}
