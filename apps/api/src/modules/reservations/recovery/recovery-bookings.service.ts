import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  bookingMachine,
  COMPENSATION_OFFER_HOURS,
  OFFER_ANSWER_BEFORE_DEPARTURE_MIN,
  voucherFor,
  type BookingStatus,
  type Clock,
  type OfferChoice,
  type OfferResponse,
  type PaxLine,
  type PaxPassenger,
  type RebookingOfferView,
  type RebookJourney,
} from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { SegmentStatus } from '../../../generated/prisma/enums.js';
import {
  enqueueEvent,
  notify,
  OutboxRelay,
  recordAudit,
  type Tx,
} from '../../platform/index.js';
import { transitionBooking, TX_OPTIONS } from '../bookings/booking-store.js';
import { bucketAvailability } from '../fares/fare-buckets.js';
import { countFreeSeats } from '../seats/seat-inventory.js';
import {
  moveSegments,
  rebookConflict,
  restoreBookingStatus,
  undoMove,
  type SegmentMove,
} from './segment-moves.js';

/** A passenger's segment on a disrupted flight, as the recovery planner needs it. */
export interface AffectedSegment {
  segmentId: string;
  legId: string;
  status: SegmentStatus;
  fareCode: string;
  fareMinor: number;
  booking: {
    id: string;
    locator: string;
    status: BookingStatus;
    createdAt: Date;
    currency: string;
    userId: string | null;
  };
  passenger: {
    id: string;
    name: string;
    type: 'ADT' | 'CHD' | 'INF';
    loyaltyTier: 'NONE' | 'SILVER' | 'GOLD';
    ssrCodes: string[];
  };
  /** The passenger's next flight on the booking, when this one connects to it. */
  onward: { segmentId: string; legId: string; fareMinor: number } | null;
}

/** What applying one passenger line changed, kept on the plan for rollback. */
export interface PaxLineBefore {
  lineId: string;
  bookingId: string;
  bookingStatus: BookingStatus;
  offerId: string;
  move: SegmentMove | null;
  /** Segments marked DISRUPTED (no flight found), with their previous status. */
  disrupted: Array<{ id: string; status: SegmentStatus }>;
}

/** Stored in res_rebooking_offers.options. */
interface OfferOptions {
  lineId: string;
  reason: string;
  segmentIds: string[];
  from: RebookJourney;
  proposed: RebookJourney | null;
  alternatives: RebookJourney[];
  refundMinor: number;
  voucherMinor: number;
  currency: string;
  passengers: PaxPassenger[];
}

const ACTIVE_BOOKINGS: BookingStatus[] = [
  'CONFIRMED',
  'TICKETED',
  'CHECKED_IN',
  'DISRUPTED',
];

/**
 * Reservations' side of disruption recovery: who is booked on disrupted flights, seats left on
 * the flights they could move to, the rebookings a plan applies (and rolls back) inside its
 * transaction, and the passengers' offers: keep the new flight, pick another, or take a refund
 * or voucher.
 */
@Injectable()
export class RecoveryBookingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(OutboxRelay) private readonly relay: OutboxRelay,
  ) {}

  // ─── Planning reads ─────────────────────────────────────────────────

  /** Live passengers (not flown, not cancelled) on these flights. */
  async affected(legIds: string[]): Promise<AffectedSegment[]> {
    if (legIds.length === 0) return [];
    const rows = await this.prisma.segment.findMany({
      where: {
        legId: { in: legIds },
        status: { in: ['CONFIRMED', 'CHECKED_IN', 'DISRUPTED'] },
        booking: { status: { in: ACTIVE_BOOKINGS } },
      },
      include: {
        booking: true,
        passenger: true,
        fareBucket: { select: { code: true } },
        connectsTo: {
          select: { id: true, legId: true, status: true, fareMinor: true },
        },
      },
      orderBy: [{ bookingId: 'asc' }, { passengerId: 'asc' }],
    });
    return rows.map((r) => ({
      segmentId: r.id,
      legId: r.legId,
      status: r.status,
      fareCode: r.fareBucket.code,
      fareMinor: r.fareMinor,
      booking: {
        id: r.booking.id,
        locator: r.booking.locator,
        status: r.booking.status,
        createdAt: r.booking.createdAt,
        currency: r.booking.currency,
        userId: r.booking.userId,
      },
      passenger: {
        id: r.passenger.id,
        name: `${r.passenger.firstName} ${r.passenger.lastName}`,
        type: r.passenger.type,
        loyaltyTier: r.passenger.loyaltyTier,
        ssrCodes: r.passenger.ssrCodes,
      },
      onward:
        r.connectsTo && r.connectsTo.status !== 'CANCELLED'
          ? {
              segmentId: r.connectsTo.id,
              legId: r.connectsTo.legId,
              fareMinor: r.connectsTo.fareMinor,
            }
          : null,
    }));
  }

  /**
   * How many passengers each flight can still take, so a plan can always be applied: seats left
   * over every fare, but no more than the seats nobody owns or is holding right now.
   */
  async seatsLeft(legIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>(legIds.map((id) => [id, 0]));
    for (const b of await bucketAvailability(this.prisma, legIds)) {
      out.set(b.legId, (out.get(b.legId) ?? 0) + b.available);
    }
    const free = await countFreeSeats(this.prisma, legIds, this.clock.now());
    for (const [id, n] of out) out.set(id, Math.min(n, free.get(id) ?? 0));
    return out;
  }

  /** "id:version" of each booking, for a plan's staleness check. */
  async bookingStates(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.booking.findMany({
      where: { id: { in: ids } },
      select: { id: true, version: true },
    });
    const v = new Map(rows.map((r) => [r.id, r.version]));
    return [...ids].sort().map((id) => `${id}:${v.get(id) ?? 'gone'}`);
  }

  /** True when a passenger has already answered one of this plan's offers. */
  async answeredOffers(planId: string): Promise<number> {
    return this.prisma.rebookingOffer.count({
      where: { recoveryPlanId: planId, choice: { not: null } },
    });
  }

  // ─── Plan apply and rollback (inside the plan's transaction) ────────

  /**
   * Applies one passenger line: moves the party to the chosen journey (or, when nothing
   * arrives in time, marks their segments disrupted), opens an offer with the alternatives and
   * a deadline, and marks the booking DISRUPTED until they answer.
   */
  async applyLine(
    tx: Tx,
    p: {
      line: PaxLine;
      /** Index of the option to book (0 = proposed), or null when there is none. */
      choice: number | null;
      planId: string;
      reason: string;
      actorId: string | null;
    },
  ): Promise<PaxLineBefore> {
    const now = this.clock.now();
    const chosen =
      p.choice === null ? null : (p.line.options[p.choice] ?? null);
    const booking = await this.lockBooking(tx, p.line.bookingId);
    let move: SegmentMove | null = null;
    const disrupted: PaxLineBefore['disrupted'] = [];
    let segmentIds = p.line.segmentIds;
    if (chosen) {
      move = await moveSegments(tx, {
        bookingId: booking.id,
        segmentIds: p.line.segmentIds,
        toLegIds: chosen.legIds,
        now,
      });
      segmentIds = move.newSegmentIds;
    } else {
      const rows = await tx.segment.findMany({
        where: { id: { in: p.line.segmentIds }, bookingId: booking.id },
        select: { id: true, status: true },
      });
      if (
        rows.length !== p.line.segmentIds.length ||
        rows.some((r) => r.status === 'CANCELLED' || r.status === 'FLOWN')
      ) {
        throw rebookConflict(
          'Booking changed',
          `Booking ${booking.locator} changed since the plan was built. Regenerate the plan.`,
        );
      }
      disrupted.push(...rows);
      await tx.segment.updateMany({
        where: { id: { in: p.line.segmentIds } },
        data: { status: 'DISRUPTED' },
      });
    }

    const alternatives = chosen
      ? p.line.options.filter((_, i) => i !== p.choice).slice(0, 3)
      : [];
    const departure = chosen?.flights[0]?.std;
    const deadline = departure
      ? new Date(
          Math.max(
            now.getTime() + 30 * 60_000,
            Date.parse(departure) - OFFER_ANSWER_BEFORE_DEPARTURE_MIN * 60_000,
          ),
        )
      : new Date(now.getTime() + COMPENSATION_OFFER_HOURS * 3_600_000);
    const options: OfferOptions = {
      lineId: p.line.id,
      reason: p.reason,
      segmentIds,
      from: p.line.from,
      proposed: chosen,
      alternatives,
      refundMinor: p.line.refundMinor,
      voucherMinor: p.line.voucherMinor,
      currency: p.line.currency,
      passengers: p.line.passengers,
    };
    const offerId = randomUUID();
    await tx.rebookingOffer.create({
      data: {
        id: offerId,
        segmentId: segmentIds[0] as string,
        recoveryPlanId: p.planId,
        options: options as unknown as Prisma.InputJsonValue,
        deadline,
      },
    });
    if (bookingMachine.canTransition(booking.status, 'DISRUPTED')) {
      await transitionBooking(tx, booking, 'DISRUPTED', {
        now,
        actorId: p.actorId,
      });
    }
    await recordAudit(tx, {
      actorId: p.actorId,
      action: chosen ? 'booking.rebooked' : 'booking.disrupted_no_flight',
      entity: 'Booking',
      entityId: booking.id,
      before: { flights: p.line.from.flights.map((f) => f.flightNo) },
      after: {
        flights: chosen?.flights.map((f) => f.flightNo) ?? [],
        planId: p.planId,
        offerId,
        reason: 'INVOLUNTARY',
      },
      at: now,
    });
    await enqueueEvent(tx, {
      type: 'rebooking.offered',
      payload: {
        bookingId: booking.id,
        locator: booking.locator,
        offerId,
        planId: p.planId,
      },
      at: now,
    });
    if (booking.userId) {
      await notify(tx, {
        userId: booking.userId,
        type: 'rebooking.offer',
        body: chosen
          ? `${p.reason}. We have moved booking ${booking.locator} to ${chosen.flights.map((f) => f.flightNo).join(' + ')}. Keep it, pick another flight, or take a refund or voucher.`
          : `${p.reason}. No flight gets you there within a day, so choose a full refund or a voucher for booking ${booking.locator}.`,
        at: now,
      });
    }
    return {
      lineId: p.line.id,
      bookingId: booking.id,
      bookingStatus: booking.status,
      offerId,
      move,
      disrupted,
    };
  }

  /** Puts one passenger line back exactly as it was (plan rollback). */
  async revertLine(
    tx: Tx,
    b: PaxLineBefore,
    ctx: { actorId: string | null },
  ): Promise<void> {
    const now = this.clock.now();
    await this.lockBooking(tx, b.bookingId);
    const offer = await tx.rebookingOffer.findUnique({
      where: { id: b.offerId },
    });
    if (offer?.choice) {
      throw rebookConflict(
        'Passenger already answered',
        'A passenger has answered their rebooking offer, so the plan cannot be rolled back.',
      );
    }
    await tx.rebookingOffer.deleteMany({ where: { id: b.offerId } });
    if (b.move) await undoMove(tx, b.move, now);
    for (const d of b.disrupted) {
      await tx.segment.update({
        where: { id: d.id },
        data: { status: d.status },
      });
    }
    await restoreBookingStatus(tx, b.bookingId, b.bookingStatus, {
      now,
      actorId: ctx.actorId,
      reason: 'Recovery plan rolled back',
    });
  }

  // ─── Passenger offers ───────────────────────────────────────────────

  /** Offers on a booking, newest first (expired ones settled first). */
  async offersFor(locator: string): Promise<RebookingOfferView[]> {
    await this.expireDue();
    const booking = await this.prisma.booking.findUnique({
      where: { locator: locator.toUpperCase() },
      select: { id: true, locator: true },
    });
    if (!booking) return [];
    const offers = await this.prisma.rebookingOffer.findMany({
      where: { segment: { bookingId: booking.id } },
      orderBy: { deadline: 'desc' },
    });
    return offers.map((o) => offerView(o, booking.locator));
  }

  /** A passenger answers an offer. Involuntary: whatever they pick costs them nothing. */
  async respond(
    locator: string,
    offerId: string,
    req: OfferResponse,
    actorId: string | null,
  ): Promise<RebookingOfferView> {
    const now = this.clock.now();
    const view = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT o.id FROM res_rebooking_offers o
        JOIN res_segments s ON s.id = o."segmentId"
        JOIN res_bookings b ON b.id = s."bookingId"
        WHERE o.id = ${offerId}::uuid AND b.locator = ${locator.toUpperCase()}
        FOR UPDATE OF o`;
      if (!locked) {
        throw new NotFoundException({ status: 404, title: 'No such offer' });
      }
      const offer = await tx.rebookingOffer.findUniqueOrThrow({
        where: { id: offerId },
        include: { segment: { select: { bookingId: true } } },
      });
      if (offer.choice) {
        throw rebookConflict(
          'Already answered',
          'This offer has already been answered.',
        );
      }
      if (offer.deadline <= now) {
        throw rebookConflict(
          'Offer closed',
          'The deadline to answer has passed, so the proposed flight was kept.',
        );
      }
      const o = offer.options as unknown as OfferOptions;
      if (req.choice === 'ACCEPT_PROPOSED' && !o.proposed) {
        throw rebookConflict(
          'No flight to keep',
          'Choose a refund or a voucher.',
        );
      }
      const chosen = await this.settle(tx, {
        offerId,
        planId: offer.recoveryPlanId,
        bookingId: offer.segment.bookingId,
        options: o,
        choice: req.choice,
        alternative: req.alternative,
        actorId,
        now,
      });
      const updated = await tx.rebookingOffer.update({
        where: { id: offerId },
        data: {
          choice: req.choice,
          chosenLegId: chosen?.legIds[0] ?? null,
          respondedAt: now,
        },
      });
      return offerView(updated, locator.toUpperCase());
    }, TX_OPTIONS);
    this.relay.nudge();
    return view;
  }

  /** Offers past their deadline keep the proposed flight (or are refunded when there is none). */
  async expireDue(): Promise<number> {
    const now = this.clock.now();
    const due = await this.prisma.rebookingOffer.findMany({
      where: { choice: null, deadline: { lte: now } },
      select: { id: true },
      take: 100,
    });
    let settled = 0;
    for (const { id } of due) {
      await this.prisma.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM res_rebooking_offers
          WHERE id = ${id}::uuid AND choice IS NULL FOR UPDATE SKIP LOCKED`;
        if (!row) return;
        const offer = await tx.rebookingOffer.findUniqueOrThrow({
          where: { id },
          include: { segment: { select: { bookingId: true } } },
        });
        const o = offer.options as unknown as OfferOptions;
        const choice: OfferChoice = o.proposed ? 'ACCEPT_PROPOSED' : 'REFUND';
        const chosen = await this.settle(tx, {
          offerId: id,
          planId: offer.recoveryPlanId,
          bookingId: offer.segment.bookingId,
          options: o,
          choice,
          alternative: undefined,
          actorId: null,
          now,
        });
        await tx.rebookingOffer.update({
          where: { id },
          data: {
            choice,
            chosenLegId: chosen?.legIds[0] ?? null,
            respondedAt: now,
          },
        });
        settled += 1;
      }, TX_OPTIONS);
    }
    return settled;
  }

  // ─── Internals ──────────────────────────────────────────────────────

  private async lockBooking(tx: Tx, bookingId: string) {
    const [row] = await tx.$queryRaw<
      Array<{
        id: string;
        locator: string;
        status: BookingStatus;
        userId: string | null;
        currency: string;
      }>
    >`SELECT id, locator, status, "userId", currency FROM res_bookings WHERE id = ${bookingId}::uuid FOR UPDATE`;
    if (!row) {
      throw rebookConflict(
        'Booking gone',
        'A booking in the plan no longer exists.',
      );
    }
    return row;
  }

  /** Carries out a passenger's choice; returns the journey they end up on, if any. */
  private async settle(
    tx: Tx,
    p: {
      offerId: string;
      planId: string;
      bookingId: string;
      options: OfferOptions;
      choice: OfferChoice;
      alternative: number | undefined;
      actorId: string | null;
      now: Date;
    },
  ): Promise<RebookJourney | null> {
    const booking = await this.lockBooking(tx, p.bookingId);
    const o = p.options;
    let chosen: RebookJourney | null = null;
    if (p.choice === 'ACCEPT_PROPOSED') {
      chosen = o.proposed;
    } else if (p.choice === 'ALTERNATIVE') {
      const alt = o.alternatives[p.alternative ?? -1];
      if (!alt)
        throw rebookConflict(
          'No such flight',
          'Pick one of the flights offered.',
        );
      await moveSegments(tx, {
        bookingId: booking.id,
        segmentIds: o.segmentIds,
        toLegIds: alt.legIds,
        now: p.now,
      });
      chosen = alt;
    } else {
      await this.giveBack(tx, booking, o, p.choice, p.planId, p.actorId, p.now);
    }
    const remaining = await tx.segment.count({
      where: {
        bookingId: booking.id,
        status: { in: ['CONFIRMED', 'CHECKED_IN', 'DISRUPTED'] },
      },
    });
    if (booking.status === 'DISRUPTED') {
      const to: BookingStatus =
        remaining > 0
          ? 'TICKETED'
          : p.choice === 'REFUND'
            ? 'REFUNDED'
            : 'CANCELLED';
      await transitionBooking(tx, booking, to, {
        now: p.now,
        actorId: p.actorId,
      });
    }
    await recordAudit(tx, {
      actorId: p.actorId,
      action: 'booking.offer_answered',
      entity: 'Booking',
      entityId: booking.id,
      after: {
        offerId: p.offerId,
        choice: p.choice,
        flights: chosen?.flights.map((f) => f.flightNo) ?? [],
        automatic: p.actorId === null,
      },
      at: p.now,
    });
    await enqueueEvent(tx, {
      type: 'rebooking.answered',
      payload: {
        bookingId: booking.id,
        locator: booking.locator,
        offerId: p.offerId,
        choice: p.choice,
      },
      at: p.now,
    });
    return chosen;
  }

  /** Refund or voucher: the disrupted part of the trip is given up, and the money comes back. */
  private async giveBack(
    tx: Tx,
    booking: { id: string; locator: string; currency: string },
    o: OfferOptions,
    choice: 'REFUND' | 'VOUCHER',
    planId: string,
    actorId: string | null,
    now: Date,
  ): Promise<void> {
    const segs = await tx.segment.findMany({
      where: { id: { in: o.segmentIds } },
      include: { passenger: { select: { type: true } } },
    });
    const live = segs.filter(
      (s) => s.status !== 'CANCELLED' && s.status !== 'FLOWN',
    );
    for (const s of live.filter((x) => x.passenger.type !== 'INF')) {
      await tx.fareBucket.update({
        where: { id: s.fareBucketId },
        data: { sold: { decrement: 1 } },
      });
    }
    const ids = live.map((s) => s.id);
    await tx.seatInventory.updateMany({
      where: { segmentId: { in: ids } },
      data: { status: 'OPEN', segmentId: null },
    });
    await tx.ticket.updateMany({
      where: { segmentId: { in: ids } },
      data: { status: choice === 'REFUND' ? 'REFUNDED' : 'VOID' },
    });
    await tx.segment.updateMany({
      where: { id: { in: ids } },
      data: { status: 'CANCELLED', connectsToId: null },
    });
    const paid = live.reduce((s, x) => s + x.fareMinor, 0);
    const amount = choice === 'REFUND' ? paid : voucherFor(paid);
    await tx.compensation.create({
      data: {
        bookingId: booking.id,
        type: choice,
        amountMinor: amount,
        currency: booking.currency,
        reason: o.reason,
        recoveryPlanId: planId,
        createdAt: now,
      },
    });
    if (choice === 'REFUND' && amount > 0) {
      const id = randomUUID();
      await tx.payment.create({
        data: {
          id,
          bookingId: booking.id,
          amountMinor: amount,
          currency: booking.currency,
          status: 'REFUNDED',
          idempotencyKey: `disruption-refund:${id}`,
          providerRef: `SIM-RF-${id.slice(0, 8).toUpperCase()}`,
          createdAt: now,
        },
      });
    }
    await recordAudit(tx, {
      actorId,
      action:
        choice === 'REFUND'
          ? 'booking.disruption_refund'
          : 'booking.voucher_issued',
      entity: 'Booking',
      entityId: booking.id,
      after: {
        amountMinor: amount,
        currency: booking.currency,
        segments: ids.length,
      },
      at: now,
    });
  }
}

function offerView(
  o: {
    id: string;
    options: Prisma.JsonValue;
    deadline: Date;
    choice: OfferChoice | null;
    chosenLegId: string | null;
    respondedAt: Date | null;
  },
  locator: string,
): RebookingOfferView {
  const opt = o.options as unknown as OfferOptions;
  const all = [opt.proposed, ...opt.alternatives].filter(
    (j): j is RebookJourney => j !== null,
  );
  return {
    id: o.id,
    locator,
    reason: opt.reason,
    from: opt.from,
    proposed: opt.proposed,
    alternatives: opt.alternatives,
    refundMinor: opt.refundMinor,
    voucherMinor: opt.voucherMinor,
    currency: opt.currency,
    deadline: o.deadline.toISOString(),
    defaultChoice: opt.proposed ? 'ACCEPT_PROPOSED' : 'REFUND',
    choice: o.choice,
    chosen:
      o.choice === 'REFUND' || o.choice === 'VOUCHER'
        ? null
        : (all.find((j) => j.legIds[0] === o.chosenLegId) ?? null),
    respondedAt: o.respondedAt?.toISOString() ?? null,
    passengers: opt.passengers,
  };
}
