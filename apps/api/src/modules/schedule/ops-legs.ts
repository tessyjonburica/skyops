import { ConflictException, NotFoundException } from '@nestjs/common';
import { addDays, legMachine, type LegStatus } from '@skyops/domain';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { enqueueEvent, recordAudit, type Tx } from '../platform/index.js';
import { fleet as demoFleet } from './demo-network.js';
import { plannedAircraftType } from './gauge.js';
import { assignTails } from './tail-rotation.js';

/*
 * What operations control needs from the schedule: legs with their tail, gate and version,
 * gates, and the writes ops makes to a leg (status, estimates, gate, tail). Schedule owns the
 * tables; every write bumps the leg's version and records an audit row and an outbox event in
 * the same transaction.
 */

/** A flight leg as operations sees it. */
export interface OpsLegRow {
  id: string;
  flightNo: string;
  serviceDate: string;
  origin: string;
  destination: string;
  originTimeZone: string;
  destinationTimeZone: string;
  originLat: number;
  originLon: number;
  destinationLat: number;
  destinationLon: number;
  blockMinutes: number;
  std: Date;
  sta: Date;
  etd: Date | null;
  eta: Date | null;
  atd: Date | null;
  ata: Date | null;
  status: LegStatus;
  tail: string | null;
  gateId: string | null;
  gate: string | null;
  aircraftType: string;
  seatsTotal: number;
  minTurnaroundMin: number;
  version: number;
}

export interface GateRow {
  id: string;
  airport: string;
  code: string;
  size: 'NARROW_BODY' | 'WIDE_BODY';
  isActive: boolean;
}

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const asDbDate = (date: string) => new Date(`${date}T00:00:00Z`);

const include = {
  route: { include: { origin: true, destination: true } },
  aircraft: true,
  gate: { select: { code: true } },
} satisfies Prisma.FlightLegInclude;
type Row = Prisma.FlightLegGetPayload<{ include: typeof include }>;

async function toRows(
  db: PrismaClient | Tx,
  legs: Row[],
): Promise<OpsLegRow[]> {
  const typeOf = (l: Row) =>
    l.aircraft?.typeCode ??
    plannedAircraftType({
      originCountry: l.route.origin.country,
      destinationCountry: l.route.destination.country,
      blockMinutes: l.route.blockMinutes,
    });
  const types = new Map(
    (
      await db.aircraftType.findMany({
        select: { code: true, seatsTotal: true, minTurnaroundMin: true },
      })
    ).map((t) => [t.code, t]),
  );
  return legs.map((l) => {
    const aircraftType = typeOf(l);
    const t = types.get(aircraftType);
    if (!t)
      throw new Error(`Aircraft type ${aircraftType} is not in the fleet data`);
    return {
      id: l.id,
      flightNo: l.flightNo,
      serviceDate: dateOnly(l.serviceDate),
      origin: l.route.originIata,
      destination: l.route.destinationIata,
      originTimeZone: l.route.origin.timeZone,
      destinationTimeZone: l.route.destination.timeZone,
      originLat: l.route.origin.latitude,
      originLon: l.route.origin.longitude,
      destinationLat: l.route.destination.latitude,
      destinationLon: l.route.destination.longitude,
      blockMinutes: l.route.blockMinutes,
      std: l.std,
      sta: l.sta,
      etd: l.etd,
      eta: l.eta,
      atd: l.atd,
      ata: l.ata,
      status: l.status,
      tail: l.tail,
      gateId: l.gateId,
      gate: l.gate?.code ?? null,
      aircraftType,
      seatsTotal: t.seatsTotal,
      minTurnaroundMin: t.minTurnaroundMin,
      version: l.version,
    };
  });
}

export interface OpsLegFilter {
  /** Inclusive service dates (local at origin). */
  fromDate?: string;
  toDate?: string;
  /** Departures scheduled in [from, to). */
  stdFrom?: Date;
  stdTo?: Date;
  statuses?: LegStatus[];
  /** Departing from or arriving at. */
  airport?: string;
  tails?: string[];
  ids?: string[];
}

/** Legs for operations, by scheduled departure. */
export async function findOpsLegs(
  db: PrismaClient | Tx,
  f: OpsLegFilter,
): Promise<OpsLegRow[]> {
  const where: Prisma.FlightLegWhereInput = {
    ...((f.fromDate || f.toDate) && {
      serviceDate: {
        ...(f.fromDate && { gte: asDbDate(f.fromDate) }),
        ...(f.toDate && { lte: asDbDate(f.toDate) }),
      },
    }),
    ...((f.stdFrom || f.stdTo) && {
      std: {
        ...(f.stdFrom && { gte: f.stdFrom }),
        ...(f.stdTo && { lt: f.stdTo }),
      },
    }),
    ...(f.statuses && { status: { in: f.statuses } }),
    ...(f.airport && {
      route: {
        OR: [{ originIata: f.airport }, { destinationIata: f.airport }],
      },
    }),
    ...(f.tails && { tail: { in: f.tails } }),
    ...(f.ids && { id: { in: f.ids } }),
  };
  const legs = await db.flightLeg.findMany({
    where,
    include,
    orderBy: [{ std: 'asc' }, { flightNo: 'asc' }],
  });
  return toRows(db, legs);
}

/** One leg for ops, or 404. */
export async function getOpsLeg(
  db: PrismaClient | Tx,
  id: string,
): Promise<OpsLegRow> {
  const [leg] = await findOpsLegs(db, { ids: [id] });
  if (!leg)
    throw new NotFoundException({ status: 404, title: 'No such flight' });
  return leg;
}

/** Gates, optionally at one airport, by code. */
export async function listGates(
  db: PrismaClient | Tx,
  airport?: string,
): Promise<GateRow[]> {
  const gates = await db.gate.findMany({
    where: airport ? { airportIata: airport } : {},
    orderBy: [{ airportIata: 'asc' }, { code: 'asc' }],
  });
  return gates.map((g) => ({
    id: g.id,
    airport: g.airportIata,
    code: g.code,
    size: g.size,
    isActive: g.isActive,
  }));
}

/** The fleet with each aircraft's type and home base (where its first rotation starts). */
export async function listFleet(
  db: PrismaClient | Tx,
): Promise<
  Array<{ tail: string; typeCode: string; home: string; status: string }>
> {
  const homes = new Map(demoFleet.map((f) => [f.tail, f.home]));
  const aircraft = await db.aircraft.findMany({ orderBy: { tail: 'asc' } });
  return aircraft.map((a) => ({
    tail: a.tail,
    typeCode: a.typeCode,
    home: homes.get(a.tail) ?? 'LOS',
    status: a.status,
  }));
}

/**
 * Gives every leg in the date range that has no tail one, by rotation (tail-rotation.ts).
 * Two days before the range are read for context so rotations carry over. Idempotent.
 */
export async function assignHorizonTails(
  prisma: PrismaClient,
  fromDate: string,
  toDate: string,
): Promise<{ assigned: number; unassigned: number; ferried: number }> {
  const legs = await findOpsLegs(prisma, {
    fromDate: addDays(fromDate, -2),
    toDate,
  });
  const fleet = (await listFleet(prisma)).filter((a) => a.status === 'ACTIVE');
  const turns = new Map(legs.map((l) => [l.aircraftType, l.minTurnaroundMin]));
  for (const t of await prisma.aircraftType.findMany())
    turns.set(t.code, t.minTurnaroundMin);
  const result = assignTails(
    fleet,
    legs.map((l) => ({
      id: l.id,
      origin: l.origin,
      destination: l.destination,
      aircraftType: l.aircraftType,
      departure: l.atd ?? l.etd ?? l.std,
      arrival: l.ata ?? l.eta ?? l.sta,
      tail: l.tail,
      cancelled: l.status === 'CANCELLED',
    })),
    turns,
  );
  const byTail = new Map<string, string[]>();
  for (const [legId, tail] of result.assigned) {
    byTail.set(tail, [...(byTail.get(tail) ?? []), legId]);
  }
  for (const [tail, ids] of byTail) {
    await prisma.flightLeg.updateMany({
      where: { id: { in: ids }, tail: null },
      data: { tail },
    });
  }
  return {
    assigned: result.assigned.size,
    unassigned: result.unassigned.length,
    ferried: result.ferried.length,
  };
}

const stale = (flightNo: string) =>
  new ConflictException({
    status: 409,
    title: 'Flight changed',
    detail: `Someone else changed ${flightNo} just now. Reload and try again.`,
  });

const iso = (d: Date | null) => d?.toISOString() ?? null;

export interface StatusChange {
  legId: string;
  to: LegStatus;
  at: Date;
  actorId: string | null;
  /** The version the caller saw; omit to accept any. */
  version?: number;
  cause?: string;
  divertTo?: string;
  /** Who moved it: a controller, or the ops clock moving flights along. */
  source: 'MANUAL' | 'AUTO';
  /** When it actually happened, for off- and on-block times (defaults to `at`). */
  happenedAt?: Date;
}

/**
 * Moves a leg through its lifecycle (legMachine), stamping actual times: off-block on DEPARTED,
 * on-block on ARRIVED. Writes audit and a `leg.status_changed` event.
 */
export async function changeLegStatus(
  prisma: PrismaClient,
  c: StatusChange,
): Promise<OpsLegRow> {
  return prisma.$transaction(async (tx) => {
    const leg = await getOpsLeg(tx, c.legId);
    if (c.version !== undefined && c.version !== leg.version)
      throw stale(leg.flightNo);
    if (!legMachine.canTransition(leg.status, c.to)) {
      throw new ConflictException({
        status: 409,
        title: 'Not allowed',
        detail: `${leg.flightNo} is ${leg.status.toLowerCase()} and cannot become ${c.to.toLowerCase()}.`,
      });
    }
    const data: Prisma.FlightLegUpdateManyMutationInput = {
      status: c.to,
      version: { increment: 1 },
    };
    const when = c.happenedAt ?? c.at;
    if (c.to === 'DEPARTED') data.atd = when;
    if (c.to === 'ARRIVED') data.ata = when;
    const { count } = await tx.flightLeg.updateMany({
      where: { id: leg.id, version: leg.version },
      data,
    });
    if (count === 0) throw stale(leg.flightNo);
    const payload = {
      legId: leg.id,
      flightNo: leg.flightNo,
      from: leg.status,
      to: c.to,
      source: c.source,
      cause: c.cause ?? null,
      divertTo: c.divertTo ?? null,
      atd: c.to === 'DEPARTED' ? when.toISOString() : iso(leg.atd),
      ata: c.to === 'ARRIVED' ? when.toISOString() : iso(leg.ata),
    };
    await recordAudit(tx, {
      actorId: c.actorId,
      action: `leg.${c.to.toLowerCase()}`,
      entity: 'flight_leg',
      entityId: leg.id,
      before: { status: leg.status },
      after: payload,
      at: c.at,
    });
    await enqueueEvent(tx, { type: 'leg.status_changed', payload, at: c.at });
    return getOpsLeg(tx, leg.id);
  });
}

export interface EstimateChange {
  legId: string;
  etd: Date;
  eta: Date;
  cause: string;
}

/**
 * Sets new estimated times on legs that have not left (late-inbound knock-on delays). A leg
 * estimated to leave after schedule becomes DELAYED. Each changed leg gets an audit row and a
 * `leg.delayed` event, so crew legality is re-checked.
 */
export async function setLegEstimates(
  prisma: PrismaClient,
  changes: EstimateChange[],
  actorId: string | null,
  at: Date,
): Promise<string[]> {
  if (changes.length === 0) return [];
  return prisma.$transaction(async (tx) => {
    const changed: string[] = [];
    for (const c of changes) {
      const leg = await getOpsLeg(tx, c.legId);
      if (!['SCHEDULED', 'DELAYED', 'BOARDING'].includes(leg.status)) continue;
      const late = c.etd.getTime() > leg.std.getTime();
      const status: LegStatus =
        late && leg.status === 'SCHEDULED' ? 'DELAYED' : leg.status;
      const { count } = await tx.flightLeg.updateMany({
        where: { id: leg.id, version: leg.version },
        data: { etd: c.etd, eta: c.eta, status, version: { increment: 1 } },
      });
      if (count === 0) throw stale(leg.flightNo);
      const minutes = Math.round(
        (c.etd.getTime() - leg.std.getTime()) / 60_000,
      );
      const payload = {
        legId: leg.id,
        flightNo: leg.flightNo,
        minutes,
        cause: c.cause,
        etd: c.etd.toISOString(),
        eta: c.eta.toISOString(),
      };
      await recordAudit(tx, {
        actorId,
        action: 'leg.delayed',
        entity: 'flight_leg',
        entityId: leg.id,
        before: { status: leg.status, etd: iso(leg.etd), eta: iso(leg.eta) },
        after: { status, etd: payload.etd, eta: payload.eta, cause: c.cause },
        at,
      });
      await enqueueEvent(tx, { type: 'leg.delayed', payload, at });
      changed.push(leg.id);
    }
    return changed;
  });
}

/**
 * A new arrival estimate for a flight in the air (delay detected from its live position).
 * Writes audit and a `leg.delayed` event so crew legality and the next leg on the tail react.
 */
export async function setArrivalEstimate(
  prisma: PrismaClient,
  legId: string,
  eta: Date,
  cause: string,
  at: Date,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const leg = await getOpsLeg(tx, legId);
    if (leg.status !== 'AIRBORNE') return false;
    const { count } = await tx.flightLeg.updateMany({
      where: { id: leg.id, version: leg.version },
      data: { eta, version: { increment: 1 } },
    });
    if (count === 0) return false;
    const etd = leg.atd ?? leg.etd ?? leg.std;
    const payload = {
      legId: leg.id,
      flightNo: leg.flightNo,
      minutes: Math.round((eta.getTime() - leg.sta.getTime()) / 60_000),
      cause,
      etd: etd.toISOString(),
      eta: eta.toISOString(),
    };
    await recordAudit(tx, {
      actorId: null,
      action: 'leg.eta_detected',
      entity: 'flight_leg',
      entityId: leg.id,
      before: { eta: iso(leg.eta) },
      after: payload,
      at,
    });
    await enqueueEvent(tx, { type: 'leg.delayed', payload, at });
    return true;
  });
}

export interface GateAssignment {
  legId: string;
  /** Gate id, or null to clear. */
  gateId: string | null;
  version?: number;
}

/**
 * Sets departure gates in one transaction, with audit and a `gate.changed` event per leg whose
 * gate actually changed. Returns the legs changed.
 */
export async function setLegGates(
  prisma: PrismaClient,
  assignments: GateAssignment[],
  actorId: string | null,
  at: Date,
  reason: string,
): Promise<number> {
  if (assignments.length === 0) return 0;
  return prisma.$transaction((tx) =>
    setLegGatesIn(tx, assignments, actorId, at, reason),
  );
}

/** setLegGates inside the caller's transaction (recovery plans apply in one transaction). */
export async function setLegGatesIn(
  tx: Tx,
  assignments: GateAssignment[],
  actorId: string | null,
  at: Date,
  reason: string,
): Promise<number> {
  const gates = new Map((await listGates(tx)).map((g) => [g.id, g]));
  let changed = 0;
  for (const a of assignments) {
    const leg = await getOpsLeg(tx, a.legId);
    if (a.version !== undefined && a.version !== leg.version)
      throw stale(leg.flightNo);
    if (leg.gateId === a.gateId) continue;
    const gate = a.gateId ? gates.get(a.gateId) : null;
    if (a.gateId && (!gate || gate.airport !== leg.origin)) {
      throw new ConflictException({
        status: 409,
        title: 'Wrong airport',
        detail: `That gate is not at ${leg.origin}.`,
      });
    }
    const { count } = await tx.flightLeg.updateMany({
      where: { id: leg.id, version: leg.version },
      data: { gateId: a.gateId, version: { increment: 1 } },
    });
    if (count === 0) throw stale(leg.flightNo);
    const payload = {
      legId: leg.id,
      flightNo: leg.flightNo,
      airport: leg.origin,
      from: leg.gate,
      to: gate?.code ?? null,
      reason,
    };
    await recordAudit(tx, {
      actorId,
      action: 'leg.gate_changed',
      entity: 'flight_leg',
      entityId: leg.id,
      before: { gate: leg.gate },
      after: payload,
      at,
    });
    await enqueueEvent(tx, { type: 'gate.changed', payload, at });
    changed += 1;
  }
  return changed;
}
