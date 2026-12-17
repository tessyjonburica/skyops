import {
  checkInState,
  checkInWindow,
  type BookingStatus,
} from '@skyops/domain';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { enqueueEvent, recordAudit } from '../../platform/index.js';
import type { LegSummary } from '../../schedule/index.js';
import { transitionBooking, TX_OPTIONS } from '../bookings/booking-store.js';

export type CheckInOutcome =
  | { kind: 'notFound' }
  | { kind: 'flightNotOnBooking' }
  | { kind: 'notCheckable'; status: BookingStatus }
  | { kind: 'notOpen'; flightNo: string; opensAt: Date }
  | { kind: 'closed'; flightNo: string }
  | { kind: 'done'; legIds: string[]; alreadyCheckedIn: boolean };

const CHECKABLE: BookingStatus[] = ['TICKETED', 'CHECKED_IN'];
const TYPE_ORDER = { ADT: 0, CHD: 1, INF: 2 } as const;

/**
 * Checks a booking in, in one transaction, for every flight whose window is open now
 * (or only `legId`):
 *
 * 1. Lock the booking row, so two check-ins for the same booking queue up.
 * 2. Every passenger's CONFIRMED segment on an open flight becomes CHECKED_IN, with the time and
 *    the next check-in sequence number on that flight. Sequence numbers come from the flight's
 *    advisory lock, and a unique (legId, boardingSeq) index backs it up.
 * 3. TICKETED bookings move to CHECKED_IN, with audit and outbox rows.
 *
 * Checking in again returns the existing passes; it never issues new sequence numbers.
 */
export async function checkInBooking(
  prisma: PrismaClient,
  params: {
    locator: string;
    legs: LegSummary[];
    legId?: string;
    now: Date;
    actorId: string | null;
  },
): Promise<CheckInOutcome> {
  const { locator, now, actorId } = params;
  return prisma.$transaction(async (tx) => {
    const [booking] = await tx.$queryRaw<
      Array<{ id: string; status: BookingStatus; locator: string }>
    >`SELECT id, status, locator FROM res_bookings WHERE locator = ${locator} FOR UPDATE`;
    if (!booking) return { kind: 'notFound' };
    if (!CHECKABLE.includes(booking.status)) {
      return { kind: 'notCheckable', status: booking.status };
    }

    const segments = await tx.segment.findMany({
      where: {
        bookingId: booking.id,
        status: { in: ['CONFIRMED', 'CHECKED_IN'] },
        ...(params.legId && { legId: params.legId }),
      },
      select: {
        id: true,
        legId: true,
        status: true,
        passenger: { select: { type: true, id: true } },
      },
    });
    if (segments.length === 0) return { kind: 'flightNotOnBooking' };

    const legById = new Map(params.legs.map((l) => [l.id, l]));
    const legs = [...new Set(segments.map((s) => s.legId))]
      .map((id) => {
        const leg = legById.get(id);
        if (!leg) throw new Error(`Leg ${id} of ${locator} not found`);
        const window = checkInWindow(leg.std, leg.etd);
        const state =
          leg.status === 'CANCELLED' ? 'CLOSED' : checkInState(now, window);
        return { leg, window, state };
      })
      .sort((a, b) => a.leg.std.getTime() - b.leg.std.getTime());

    const open = legs.filter((l) => l.state === 'OPEN');
    if (open.length === 0) {
      const next = legs.find((l) => l.state === 'NOT_OPEN');
      if (next) {
        return {
          kind: 'notOpen',
          flightNo: next.leg.flightNo,
          opensAt: next.window.opensAt,
        };
      }
      const last = legs[legs.length - 1]!;
      return { kind: 'closed', flightNo: last.leg.flightNo };
    }

    const openIds = open.map((l) => l.leg.id);
    let checkedIn = 0;
    for (const legId of openIds) {
      const todo = segments
        .filter((s) => s.legId === legId && s.status === 'CONFIRMED')
        .sort(
          (a, b) =>
            TYPE_ORDER[a.passenger.type] - TYPE_ORDER[b.passenger.type] ||
            a.passenger.id.localeCompare(b.passenger.id),
        );
      if (todo.length === 0) continue;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${legId}, 0))`;
      const { _max } = await tx.segment.aggregate({
        where: { legId },
        _max: { boardingSeq: true },
      });
      let seq = _max.boardingSeq ?? 0;
      for (const s of todo) {
        seq += 1;
        await tx.segment.update({
          where: { id: s.id },
          data: { status: 'CHECKED_IN', checkedInAt: now, boardingSeq: seq },
        });
      }
      checkedIn += todo.length;
    }

    if (checkedIn === 0) {
      return { kind: 'done', legIds: openIds, alreadyCheckedIn: true };
    }
    await recordAudit(tx, {
      actorId,
      action: 'booking.check_in',
      entity: 'Booking',
      entityId: booking.id,
      after: { legIds: openIds, passengers: checkedIn },
      at: now,
    });
    await enqueueEvent(tx, {
      type: 'booking.checked_in',
      payload: { bookingId: booking.id, locator, legIds: openIds },
      at: now,
    });
    if (booking.status === 'TICKETED') {
      await transitionBooking(tx, booking, 'CHECKED_IN', { now, actorId });
    }
    return { kind: 'done', legIds: openIds, alreadyCheckedIn: false };
  }, TX_OPTIONS);
}
