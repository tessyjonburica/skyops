import {
  changeableOnline,
  changeQuote,
  generateTicketNumber,
  infantFare,
  refundQuote,
  simulateCharge,
  type BookingStatus,
  type ChangeQuote,
  type ChangeReason,
  type PaidSegment,
  type PayRequest,
  type RefundQuote,
} from '@skyops/domain';
import { randomInt, randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { enqueueEvent, recordAudit, type Tx } from '../../platform/index.js';
import type { LegSummary } from '../../schedule/index.js';
import {
  releaseInventory,
  sellCheapest,
  transitionBooking,
  TX_OPTIONS,
} from '../bookings/booking-store.js';

/** Statuses a passenger can still cancel or change online. */
const MANAGEABLE: BookingStatus[] = [
  'HELD',
  'CONFIRMED',
  'TICKETED',
  'CHECKED_IN',
  'DISRUPTED',
];

/**
 * The airline disrupted the trip: changes and refunds are on us. A cancelled flight counts at
 * once, before a controller has applied the recovery plan that marks the booking DISRUPTED.
 */
const reasonFor = (
  status: BookingStatus,
  flights: LegSummary[],
): ChangeReason =>
  status === 'DISRUPTED' || flights.some((l) => l.status === 'CANCELLED')
    ? 'INVOLUNTARY'
    : 'VOLUNTARY';

/** When the flight leaves as far as we know now (a delay moves it). */
const departureOf = (leg: LegSummary): Date => leg.atd ?? leg.etd ?? leg.std;

const hasLeft = (leg: LegSummary, now: Date): boolean =>
  leg.status !== 'CANCELLED' && (leg.atd !== null || departureOf(leg) <= now);

/** Online changes have closed: check-in is over for a flight that is still going. */
const isTooLate = (leg: LegSummary, now: Date): boolean =>
  leg.status !== 'CANCELLED' && !changeableOnline(now, departureOf(leg));

export type ManageFailure =
  | { kind: 'notFound' }
  | { kind: 'notManageable'; status: BookingStatus }
  | { kind: 'tooLate'; flightNo: string }
  | { kind: 'flightNotOnBooking' }
  | { kind: 'alreadyCheckedIn' }
  | { kind: 'connection' }
  | { kind: 'soldOut' }
  | { kind: 'quoteChanged'; quote: RefundQuote | ChangeQuote }
  | { kind: 'cardRequired'; dueMinor: number }
  | { kind: 'declined'; reason: string };

/** Thrown inside a transaction so everything it did rolls back. */
export class ManageRejected extends Error {
  constructor(readonly failure: ManageFailure) {
    super(failure.kind);
  }
}

interface LockedBooking {
  id: string;
  locator: string;
  status: BookingStatus;
  totalMinor: number;
  currency: string;
}

async function lockBooking(tx: Tx, locator: string): Promise<LockedBooking> {
  const [row] = await tx.$queryRaw<LockedBooking[]>`
    SELECT id, locator, status, "totalMinor", currency FROM res_bookings
    WHERE locator = ${locator} FOR UPDATE`;
  if (!row) throw new ManageRejected({ kind: 'notFound' });
  if (!MANAGEABLE.includes(row.status)) {
    throw new ManageRejected({ kind: 'notManageable', status: row.status });
  }
  return row;
}

const activeSegments = (tx: Tx, bookingId: string) =>
  tx.segment.findMany({
    where: { bookingId, status: { notIn: ['CANCELLED', 'FLOWN'] } },
    include: {
      passenger: { select: { type: true } },
      fareBucket: { select: { refundable: true, changeFeeMinor: true } },
      connectsFrom: { select: { id: true } },
    },
  });
type ActiveSegment = Awaited<ReturnType<typeof activeSegments>>[number];

const paid = (
  s: ActiveSegment,
  leg: LegSummary,
  unpaid: boolean,
): PaidSegment => ({
  segmentId: s.id,
  passengerType: s.passenger.type,
  fareMinor: unpaid ? 0 : s.fareMinor,
  refundable: s.fareBucket.refundable,
  changeFeeMinor: s.fareBucket.changeFeeMinor,
  departure: departureOf(leg),
  cancelled: leg.status === 'CANCELLED',
});

function legOf(legs: LegSummary[], id: string): LegSummary {
  const leg = legs.find((l) => l.id === id);
  if (!leg) throw new Error(`Leg ${id} not found`);
  return leg;
}

/** What cancelling the rest of the booking would refund now. Read-only. */
export async function quoteCancellation(
  prisma: PrismaClient,
  params: { locator: string; legs: LegSummary[]; now: Date },
): Promise<RefundQuote> {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, params.locator);
    return cancellationQuote(tx, booking, params.legs, params.now);
  }, TX_OPTIONS);
}

async function cancellationQuote(
  tx: Tx,
  booking: LockedBooking,
  legs: LegSummary[],
  now: Date,
): Promise<RefundQuote> {
  const all = (await activeSegments(tx, booking.id)).map((segment) => ({
    segment,
    leg: legOf(legs, segment.legId),
  }));
  // A flight that has left stays as it was: only what is still ahead can be cancelled.
  const ahead = all.filter(({ leg }) => !hasLeft(leg, now));
  const late =
    ahead.find(({ leg }) => isTooLate(leg, now)) ??
    (ahead.length === 0 ? all[0] : undefined);
  if (late) {
    throw new ManageRejected({ kind: 'tooLate', flightNo: late.leg.flightNo });
  }
  return refundQuote(
    ahead.map(({ segment, leg }) =>
      paid(segment, leg, booking.status === 'HELD'),
    ),
    {
      now,
      reason: reasonFor(
        booking.status,
        ahead.map(({ leg }) => leg),
      ),
    },
  );
}

/**
 * Cancels every flight of the booking that hasn't left yet, in one transaction: seats and fares go
 * back on sale, tickets are refunded or voided, the booking becomes CANCELLED, and REFUNDED when money goes back.
 */
export async function cancelBooking(
  prisma: PrismaClient,
  params: {
    locator: string;
    legs: LegSummary[];
    now: Date;
    actorId: string | null;
    expectedRefundMinor?: number;
  },
): Promise<RefundQuote> {
  const { now, actorId } = params;
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, params.locator);
    const quote = await cancellationQuote(tx, booking, params.legs, now);
    if (
      params.expectedRefundMinor !== undefined &&
      params.expectedRefundMinor !== quote.refundMinor
    ) {
      throw new ManageRejected({ kind: 'quoteChanged', quote });
    }
    await recordAudit(tx, {
      actorId,
      action: 'booking.cancel_quote',
      entity: 'Booking',
      entityId: booking.id,
      after: {
        reason: quote.reason,
        refundMinor: quote.refundMinor,
        forfeitMinor: quote.forfeitMinor,
      },
      at: now,
    });
    for (const line of quote.lines) {
      await tx.ticket.updateMany({
        where: { segmentId: line.segmentId },
        data: { status: line.refundMinor > 0 ? 'REFUNDED' : 'VOID' },
      });
    }
    await releaseInventory(
      tx,
      booking.id,
      quote.lines.map((l) => l.segmentId),
    );
    await transitionBooking(tx, booking, 'CANCELLED', {
      now,
      actorId,
      data: { expiresAt: null },
    });
    if (quote.refundMinor > 0) {
      await tx.payment.create({
        data: {
          bookingId: booking.id,
          amountMinor: quote.refundMinor,
          currency: booking.currency,
          status: 'REFUNDED',
          idempotencyKey: `refund:${booking.id}`,
          providerRef: `SIM-RF-${booking.locator}`,
          createdAt: now,
        },
      });
      await transitionBooking(
        tx,
        { ...booking, status: 'CANCELLED' },
        'REFUNDED',
        { now, actorId },
      );
    }
    return quote;
  }, TX_OPTIONS);
}

/** The booking's passengers on one leg, checked for an online change. */
async function changeableSegments(
  tx: Tx,
  bookingId: string,
  fromLeg: LegSummary,
  now: Date,
): Promise<ActiveSegment[]> {
  const all = (await activeSegments(tx, bookingId)).filter(
    (s) => s.legId === fromLeg.id,
  );
  if (all.length === 0) {
    throw new ManageRejected({ kind: 'flightNotOnBooking' });
  }
  if (all.some((s) => s.status === 'CHECKED_IN' || s.status === 'BOARDED')) {
    throw new ManageRejected({ kind: 'alreadyCheckedIn' });
  }
  if (all.some((s) => s.connectsToId !== null || s.connectsFrom !== null)) {
    throw new ManageRejected({ kind: 'connection' });
  }
  if (isTooLate(fromLeg, now)) {
    throw new ManageRejected({ kind: 'tooLate', flightNo: fromLeg.flightNo });
  }
  return all;
}

/** Prices moving the leg's passengers to new fares (adult fare, and infant fare for laps). */
export function priceChange(
  segments: ActiveSegment[],
  fromLeg: LegSummary,
  adultFareMinor: number,
  reason: ChangeReason,
): ChangeQuote {
  return changeQuote(
    segments.map((s) => ({
      from: paid(s, fromLeg, false),
      newFareMinor:
        s.passenger.type === 'INF'
          ? infantFare(adultFareMinor)
          : adultFareMinor,
    })),
    { reason },
  );
}

/** Reads what the leg's passengers would change (for quoting options). Read-only. */
export async function segmentsToChange(
  prisma: PrismaClient,
  params: { locator: string; fromLeg: LegSummary; now: Date },
): Promise<{ segments: ActiveSegment[]; reason: ChangeReason }> {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, params.locator);
    if (booking.status === 'HELD') {
      throw new ManageRejected({ kind: 'notManageable', status: 'HELD' });
    }
    return {
      segments: await changeableSegments(
        tx,
        booking.id,
        params.fromLeg,
        params.now,
      ),
      reason: reasonFor(booking.status, [params.fromLeg]),
    };
  }, TX_OPTIONS);
}

/**
 * Moves every passenger on one leg to another flight on the same route, in one transaction:
 *
 * 1. Sell the cheapest fare with room on the new flight and pick seats together from the front.
 * 2. Price it with the fare rules; it must match what the passenger agreed to.
 * 3. Charge anything due on the (simulated) card. A decline rolls everything back.
 * 4. Old seats and fares go back on sale, old tickets become EXCHANGED, new segments and
 *    tickets are issued, and a DISRUPTED booking is TICKETED again.
 */
export async function changeFlight(
  prisma: PrismaClient,
  params: {
    locator: string;
    fromLeg: LegSummary;
    toLeg: LegSummary;
    expectedDueMinor: number;
    card?: PayRequest['card'];
    now: Date;
    actorId: string | null;
  },
): Promise<ChangeQuote> {
  const { fromLeg, toLeg, now, actorId } = params;
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, params.locator);
    if (booking.status === 'HELD') {
      throw new ManageRejected({ kind: 'notManageable', status: 'HELD' });
    }
    const reason = reasonFor(booking.status, [fromLeg]);
    const segments = await changeableSegments(tx, booking.id, fromLeg, now);
    const seated = segments.filter((s) => s.passenger.type !== 'INF');

    const bucket = await sellCheapest(tx, toLeg.id, seated.length);
    if (!bucket) throw new ManageRejected({ kind: 'soldOut' });
    const seats = await tx.$queryRaw<Array<{ seatNo: string }>>`
      SELECT "seatNo" FROM res_seat_inventory
      WHERE "legId" = ${toLeg.id}::uuid AND status = 'OPEN'
      ORDER BY (regexp_replace("seatNo", '\\D', '', 'g'))::int, "seatNo"
      LIMIT ${seated.length}
      FOR UPDATE SKIP LOCKED`;
    if (seats.length < seated.length) {
      throw new ManageRejected({ kind: 'soldOut' });
    }

    const quote = priceChange(segments, fromLeg, bucket.priceMinor, reason);
    if (quote.dueMinor !== params.expectedDueMinor) {
      throw new ManageRejected({ kind: 'quoteChanged', quote });
    }
    if (quote.dueMinor > 0) {
      if (!params.card) {
        throw new ManageRejected({
          kind: 'cardRequired',
          dueMinor: quote.dueMinor,
        });
      }
      const charge = simulateCharge(params.card, {
        year: now.getUTCFullYear(),
        month: now.getUTCMonth() + 1,
      });
      if (!charge.approved) {
        throw new ManageRejected({ kind: 'declined', reason: charge.reason });
      }
      const id = randomUUID();
      await tx.payment.create({
        data: {
          id,
          bookingId: booking.id,
          amountMinor: quote.dueMinor,
          currency: booking.currency,
          status: 'SUCCEEDED',
          idempotencyKey: `change:${id}`,
          providerRef: `SIM-${id.slice(0, 8).toUpperCase()}`,
          cardLast4: params.card.number.slice(-4),
          createdAt: now,
        },
      });
    }
    if (quote.refundMinor > 0) {
      const id = randomUUID();
      await tx.payment.create({
        data: {
          id,
          bookingId: booking.id,
          amountMinor: quote.refundMinor,
          currency: booking.currency,
          status: 'REFUNDED',
          idempotencyKey: `change-refund:${id}`,
          providerRef: `SIM-RF-${id.slice(0, 8).toUpperCase()}`,
          createdAt: now,
        },
      });
    }

    // Give the old leg's fares and seats back, and close the old segments and tickets.
    const oldIds = segments.map((s) => s.id);
    const soldByBucket = new Map<string, number>();
    for (const s of seated) {
      soldByBucket.set(
        s.fareBucketId,
        (soldByBucket.get(s.fareBucketId) ?? 0) + 1,
      );
    }
    for (const [id, n] of soldByBucket) {
      await tx.fareBucket.update({
        where: { id },
        data: { sold: { decrement: n } },
      });
    }
    await tx.seatInventory.updateMany({
      where: { segmentId: { in: oldIds } },
      data: { status: 'OPEN', segmentId: null, holdId: null, heldUntil: null },
    });
    await tx.ticket.updateMany({
      where: { segmentId: { in: oldIds } },
      data: { status: 'EXCHANGED' },
    });
    await tx.segment.updateMany({
      where: { id: { in: oldIds } },
      data: { status: 'CANCELLED' },
    });

    // New segments, seats and tickets, adults first in the same seat order.
    const fareOf = new Map(
      quote.lines.map((l) => [l.segmentId, l.newFareMinor]),
    );
    let seatIndex = 0;
    for (const s of [
      ...seated,
      ...segments.filter((x) => x.passenger.type === 'INF'),
    ]) {
      const created = await tx.segment.create({
        data: {
          bookingId: booking.id,
          passengerId: s.passengerId,
          legId: toLeg.id,
          fareBucketId: bucket.id,
          fareMinor: fareOf.get(s.id) ?? 0,
          status: 'CONFIRMED',
        },
      });
      if (s.passenger.type !== 'INF') {
        const seatNo = seats[seatIndex++]!.seatNo;
        await tx.seatInventory.update({
          where: { legId_seatNo: { legId: toLeg.id, seatNo } },
          data: {
            status: 'SOLD',
            segmentId: created.id,
            holdId: null,
            heldUntil: null,
          },
        });
      }
      await tx.ticket.create({
        data: {
          number: generateTicketNumber(randomInt),
          passengerId: s.passengerId,
          segmentId: created.id,
          issuedAt: now,
        },
      });
    }

    // The fares now held: up by any increase, down only by what was refunded. Fees aren't fares.
    if (reason === 'VOLUNTARY') {
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          totalMinor:
            booking.totalMinor +
            quote.dueMinor -
            quote.feeMinor -
            quote.refundMinor,
          version: { increment: 1 },
        },
      });
    } else {
      // Same fares, but a recovery plan built before this change must notice it.
      await tx.booking.update({
        where: { id: booking.id },
        data: { version: { increment: 1 } },
      });
    }
    await recordAudit(tx, {
      actorId,
      action: 'booking.changed',
      entity: 'Booking',
      entityId: booking.id,
      before: { flightNo: fromLeg.flightNo, serviceDate: fromLeg.serviceDate },
      after: {
        flightNo: toLeg.flightNo,
        serviceDate: toLeg.serviceDate,
        reason,
        feeMinor: quote.feeMinor,
        dueMinor: quote.dueMinor,
        refundMinor: quote.refundMinor,
      },
      at: now,
    });
    await enqueueEvent(tx, {
      type: 'booking.changed',
      payload: {
        bookingId: booking.id,
        locator: booking.locator,
        fromLegId: fromLeg.id,
        toLegId: toLeg.id,
        reason,
      },
      at: now,
    });
    if (booking.status === 'DISRUPTED') {
      await transitionBooking(tx, booking, 'TICKETED', { now, actorId });
    }
    return quote;
  }, TX_OPTIONS);
}
