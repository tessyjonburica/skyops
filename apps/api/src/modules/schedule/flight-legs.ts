import { localDate, SeatMapLayout, type LegStatus } from '@skyops/domain';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { plannedAircraftType } from './gauge.js';
import { planLegs, type ScheduleLine } from './leg-planning.js';

/** How far ahead legs are generated (spec: 30 days, to keep the free database small). */
export const LEG_HORIZON_DAYS = 30;

const HUB_TIME_ZONE = 'Africa/Lagos';

/** What other modules see of a flight leg. Read-only; schedule owns the table. */
export interface LegSummary {
  id: string;
  flightNo: string;
  serviceDate: string;
  origin: string;
  destination: string;
  originCountry: string;
  destinationCountry: string;
  originTimeZone: string;
  destinationTimeZone: string;
  originCity: string;
  destinationCity: string;
  std: Date;
  sta: Date;
  /** Estimated departure, when ops has set one. */
  etd: Date | null;
  /** Estimated arrival, and actual off-block and on-block times, when known. */
  eta: Date | null;
  atd: Date | null;
  ata: Date | null;
  status: LegStatus;
  /** Departure gate code, or null until one is assigned. */
  gate: string | null;
  /** Type of the assigned tail, or the type the route is planned with. */
  aircraftType: string;
  /** Sellable seats on that type. */
  seatsTotal: number;
}

/** An aircraft type's cabin, for seat maps. */
export interface AircraftCabin {
  code: string;
  seatsTotal: number;
  layout: SeatMapLayout;
}

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const asDbDate = (date: string) => new Date(`${date}T00:00:00Z`);

/**
 * Creates the dated legs for today (hub date) and the next LEG_HORIZON_DAYS − 1 days.
 * Idempotent: (flight_no, service_date) is unique, so existing legs are left untouched.
 */
export async function generateFlightLegs(
  prisma: PrismaClient,
  now: Date,
  days = LEG_HORIZON_DAYS,
): Promise<{ firstDate: string; days: number; created: number }> {
  const firstDate = localDate(now, HUB_TIME_ZONE);
  const entries = await prisma.scheduleEntry.findMany({
    include: { route: { include: { origin: true } } },
  });
  const lines: ScheduleLine[] = entries.map((e) => ({
    flightNo: e.flightNo,
    daysOfWeek: e.daysOfWeek,
    departureLocal: e.departureLocal,
    validFrom: dateOnly(e.validFrom),
    validTo: dateOnly(e.validTo),
    route: {
      id: e.routeId,
      blockMinutes: e.route.blockMinutes,
      originTimeZone: e.route.origin.timeZone,
    },
  }));
  const planned = planLegs(lines, firstDate, days);
  const { count } = await prisma.flightLeg.createMany({
    data: planned.map((l) => ({ ...l, serviceDate: asDbDate(l.serviceDate) })),
    skipDuplicates: true,
  });
  return { firstDate, days, created: count };
}

export interface LegQuery {
  /** Origin–destination pairs to include; omit for every route. */
  pairs?: Array<{ origin: string; destination: string }>;
  /** Inclusive range of service dates (local at origin). */
  fromDate: string;
  toDate: string;
}

/** Bookable-looking legs (not cancelled) for the given city pairs and dates, by departure time. */
export async function findFlightLegs(
  prisma: PrismaClient,
  query: LegQuery,
): Promise<LegSummary[]> {
  if (query.pairs?.length === 0) return [];
  const legs = await prisma.flightLeg.findMany({
    where: {
      serviceDate: {
        gte: asDbDate(query.fromDate),
        lte: asDbDate(query.toDate),
      },
      status: { not: 'CANCELLED' },
      ...(query.pairs && {
        route: {
          OR: query.pairs.map((p) => ({
            originIata: p.origin,
            destinationIata: p.destination,
          })),
        },
      }),
    },
    include: legInclude,
    orderBy: [{ std: 'asc' }, { flightNo: 'asc' }],
  });
  return toSummaries(prisma, legs);
}

/** The legs with these ids (any status), in no particular order; unknown ids are left out. */
export async function getFlightLegs(
  prisma: PrismaClient,
  ids: string[],
): Promise<LegSummary[]> {
  if (ids.length === 0) return [];
  const legs = await prisma.flightLeg.findMany({
    where: { id: { in: ids } },
    include: legInclude,
  });
  return toSummaries(prisma, legs);
}

/** Cabin layouts of the given aircraft types. */
export async function findAircraftCabins(
  prisma: PrismaClient,
  codes: string[],
): Promise<AircraftCabin[]> {
  if (codes.length === 0) return [];
  const types = await prisma.aircraftType.findMany({
    where: { code: { in: [...new Set(codes)] } },
  });
  return types.map((t) => ({
    code: t.code,
    seatsTotal: t.seatsTotal,
    layout: SeatMapLayout.parse(t.seatMap),
  }));
}

const legInclude = {
  route: { include: { origin: true, destination: true } },
  aircraft: true,
  gate: { select: { code: true } },
} satisfies Prisma.FlightLegInclude;

type LegRow = Prisma.FlightLegGetPayload<{ include: typeof legInclude }>;

async function toSummaries(
  prisma: PrismaClient,
  legs: LegRow[],
): Promise<LegSummary[]> {
  const typeOf = (l: LegRow) =>
    l.aircraft?.typeCode ??
    plannedAircraftType({
      originCountry: l.route.origin.country,
      destinationCountry: l.route.destination.country,
      blockMinutes: l.route.blockMinutes,
    });
  const seats = new Map(
    (
      await prisma.aircraftType.findMany({
        where: { code: { in: [...new Set(legs.map(typeOf))] } },
        select: { code: true, seatsTotal: true },
      })
    ).map((t) => [t.code, t.seatsTotal]),
  );
  return legs.map((l) => {
    const aircraftType = typeOf(l);
    const seatsTotal = seats.get(aircraftType);
    if (seatsTotal === undefined) {
      throw new Error(`Aircraft type ${aircraftType} is not in the fleet data`);
    }
    return {
      id: l.id,
      flightNo: l.flightNo,
      serviceDate: dateOnly(l.serviceDate),
      origin: l.route.originIata,
      destination: l.route.destinationIata,
      originCountry: l.route.origin.country,
      destinationCountry: l.route.destination.country,
      originTimeZone: l.route.origin.timeZone,
      destinationTimeZone: l.route.destination.timeZone,
      originCity: l.route.origin.city,
      destinationCity: l.route.destination.city,
      std: l.std,
      sta: l.sta,
      etd: l.etd,
      eta: l.eta,
      atd: l.atd,
      ata: l.ata,
      status: l.status,
      gate: l.gate?.code ?? null,
      aircraftType,
      seatsTotal,
    };
  });
}
