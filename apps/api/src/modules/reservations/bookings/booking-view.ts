import {
  checkInState,
  checkInWindow,
  FareClass,
  localTime,
  type BookingView,
  type CurrencyCode,
} from '@skyops/domain';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import type { LegSummary } from '../../schedule/index.js';

const include = {
  passengers: { orderBy: { id: 'asc' } },
  segments: {
    include: {
      fareBucket: {
        select: {
          code: true,
          refundable: true,
          changeFeeMinor: true,
          baggageKg: true,
        },
      },
      seat: { select: { seatNo: true } },
      ticket: { select: { number: true } },
    },
  },
} as const;

export async function findBookingRow(
  prisma: Pick<PrismaClient, 'booking'>,
  locator: string,
) {
  return prisma.booking.findUnique({ where: { locator }, include });
}
export type BookingRow = NonNullable<
  Awaited<ReturnType<typeof findBookingRow>>
>;

const normalise = (s: string) => s.trim().toUpperCase().replace(/\s+/g, ' ');

/** True when the last name matches the contact or any passenger on the booking (any case). */
export function lastNameMatches(row: BookingRow, lastName: string): boolean {
  const wanted = normalise(lastName);
  return (
    normalise(row.contactLastName) === wanted ||
    row.passengers.some((p) => normalise(p.lastName) === wanted)
  );
}

/** The booking as the API returns it, with flight details from schedule. */
export function toBookingView(
  row: BookingRow,
  legs: LegSummary[],
  now: Date,
): BookingView {
  const legById = new Map(legs.map((l) => [l.id, l]));
  // Passengers in a stable, human order: adults, children, then infants.
  const typeOrder = { ADT: 0, CHD: 1, INF: 2 } as const;
  const passengers = [...row.passengers].sort(
    (a, b) => typeOrder[a.type] - typeOrder[b.type],
  );
  const paxOrder = new Map(passengers.map((p, i) => [p.id, i]));
  const segments = row.segments
    .map((s) => {
      const leg = legById.get(s.legId);
      if (!leg) throw new Error(`Leg ${s.legId} of ${row.locator} not found`);
      return { s, leg };
    })
    .sort(
      (a, b) =>
        a.leg.std.getTime() - b.leg.std.getTime() ||
        (paxOrder.get(a.s.passengerId) ?? 0) -
          (paxOrder.get(b.s.passengerId) ?? 0),
    );
  const rules = new Map<string, BookingView['rules'][number]>();
  for (const { s, leg } of segments) {
    if (!rules.has(leg.id)) {
      rules.set(leg.id, {
        legId: leg.id,
        fareClass: FareClass.parse(s.fareBucket.code),
        refundable: s.fareBucket.refundable,
        changeFeeMinor: s.fareBucket.changeFeeMinor,
        baggageKg: s.fareBucket.baggageKg,
      });
    }
  }
  return {
    locator: row.locator,
    status: row.status,
    contactEmail: row.contactEmail,
    contactLastName: row.contactLastName,
    totalMinor: row.totalMinor,
    currency: row.currency as CurrencyCode,
    createdAt: row.createdAt.toISOString(),
    expiresAt:
      row.status === 'HELD' && row.expiresAt
        ? row.expiresAt.toISOString()
        : null,
    passengers: passengers.map((p) => ({
      id: p.id,
      type: p.type,
      firstName: p.firstName,
      lastName: p.lastName,
      infantOfId: p.infantOfId,
    })),
    segments: segments.map(({ s, leg }) => ({
      id: s.id,
      passengerId: s.passengerId,
      legId: leg.id,
      flightNo: leg.flightNo,
      origin: leg.origin,
      destination: leg.destination,
      serviceDate: leg.serviceDate,
      departureUtc: leg.std.toISOString(),
      arrivalUtc: leg.sta.toISOString(),
      departureLocal: localTime(leg.std, leg.originTimeZone),
      arrivalLocal: localTime(leg.sta, leg.destinationTimeZone),
      legStatus: leg.status,
      status: s.status,
      fareClass: FareClass.parse(s.fareBucket.code),
      fareMinor: s.fareMinor,
      seatNo: s.seat?.seatNo ?? null,
      ticketNumber: s.ticket?.number ?? null,
      checkIn: checkInView(leg, now),
    })),
    rules: [...rules.values()],
  };
}

function checkInView(leg: LegSummary, now: Date) {
  const window = checkInWindow(leg.std, leg.etd);
  return {
    opensUtc: window.opensAt.toISOString(),
    closesUtc: window.closesAt.toISOString(),
    state:
      leg.status === 'CANCELLED'
        ? ('CLOSED' as const)
        : checkInState(now, window),
  };
}
