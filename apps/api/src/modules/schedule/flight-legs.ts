import { localDate, type LegStatus } from '@skyops/domain';
import type { PrismaClient } from '../../generated/prisma/client.js';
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
  std: Date;
  sta: Date;
  status: LegStatus;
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
    include: { route: { include: { origin: true, destination: true } } },
    orderBy: [{ std: 'asc' }, { flightNo: 'asc' }],
  });
  return legs.map((l) => ({
    id: l.id,
    flightNo: l.flightNo,
    serviceDate: dateOnly(l.serviceDate),
    origin: l.route.originIata,
    destination: l.route.destinationIata,
    originCountry: l.route.origin.country,
    destinationCountry: l.route.destination.country,
    originTimeZone: l.route.origin.timeZone,
    destinationTimeZone: l.route.destination.timeZone,
    std: l.std,
    sta: l.sta,
    status: l.status,
  }));
}
