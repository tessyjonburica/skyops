import { generateTicketNumber, type BookingStatus } from '@skyops/domain';
import { ConflictException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { enqueueEvent, recordAudit, type Tx } from '../../platform/index.js';
import type {
  SegmentStatus,
  TicketStatus,
} from '../../../generated/prisma/enums.js';
import { sellAcrossFares } from '../bookings/booking-store.js';
import { lockFreeSeats } from '../seats/seat-inventory.js';

/*
 * The inventory side of involuntary rebooking, always inside the caller's transaction:
 * move a party's segments onto other flights (selling seats without ever overselling), and put
 * them back exactly as they were (plan rollback).
 */

export const rebookConflict = (title: string, detail: string) =>
  new ConflictException({ status: 409, title, detail });

/** One replaced segment as it was, so a rollback can restore it. */
export interface OldSegment {
  id: string;
  legId: string;
  passengerId: string;
  status: SegmentStatus;
  seatNo: string | null;
  fareBucketId: string;
  seated: boolean;
  ticketStatus: TicketStatus | null;
  connectsToId: string | null;
  /** The inbound segment that pointed at this one. */
  inboundId: string | null;
}

export interface SegmentMove {
  bookingId: string;
  old: OldSegment[];
  /** New segment ids, per passenger in leg order. */
  newSegmentIds: string[];
}

/**
 * Moves the passengers of `segmentIds` (one or more consecutive flights each) onto `toLegIds`:
 * sells the cheapest fares with room on each new flight (`sold + n <= capacity`, so a full
 * flight refuses), seats the party together from the front, issues new tickets, and gives the
 * old seats and fares back. Involuntary, so the fare paid carries over and nothing is charged.
 * Connections around the moved part are re-linked.
 */
export async function moveSegments(
  tx: Tx,
  p: { bookingId: string; segmentIds: string[]; toLegIds: string[]; now: Date },
): Promise<SegmentMove> {
  const rows = await tx.segment.findMany({
    where: { id: { in: p.segmentIds }, bookingId: p.bookingId },
    include: {
      passenger: { select: { id: true, type: true } },
      seat: { select: { seatNo: true } },
      ticket: { select: { status: true } },
      connectsFrom: { select: { id: true } },
      leg: { select: { std: true } },
    },
  });
  if (rows.length !== p.segmentIds.length) {
    throw rebookConflict(
      'Booking changed',
      'A passenger in the plan is no longer on that flight. Regenerate the plan.',
    );
  }
  if (rows.some((r) => r.status === 'CANCELLED' || r.status === 'FLOWN')) {
    throw rebookConflict(
      'Booking changed',
      'A passenger in the plan has already been moved or has flown.',
    );
  }
  const passengers = [...new Set(rows.map((r) => r.passengerId))];
  const seatedIds = passengers.filter(
    (id) => rows.find((r) => r.passengerId === id)?.passenger.type !== 'INF',
  );

  // Sell and seat on every new flight first: a full flight aborts before anything changes.
  const sold: Array<{
    legId: string;
    /** One per seated passenger, in the same order as `seats`. */
    bucketIds: string[];
    seats: string[];
  }> = [];
  for (const legId of p.toLegIds) {
    const buckets = await sellAcrossFares(tx, legId, seatedIds.length);
    if (!buckets) {
      throw rebookConflict(
        'No seats left',
        'A flight in the plan filled up meanwhile. Regenerate the plan.',
      );
    }
    const seats = await lockFreeSeats(tx, legId, seatedIds.length, p.now);
    if (seats.length < seatedIds.length) {
      throw rebookConflict(
        'No seats left',
        'A flight in the plan has no open seats left. Regenerate the plan.',
      );
    }
    sold.push({
      legId,
      bucketIds: buckets.map((b) => b.id),
      seats,
    });
  }

  // Remember the old segments, then release them.
  const old: OldSegment[] = rows.map((r) => ({
    id: r.id,
    legId: r.legId,
    passengerId: r.passengerId,
    status: r.status,
    seatNo: r.seat?.seatNo ?? null,
    fareBucketId: r.fareBucketId,
    seated: r.passenger.type !== 'INF',
    ticketStatus: r.ticket?.status ?? null,
    connectsToId: r.connectsToId,
    inboundId: r.connectsFrom?.id ?? null,
  }));
  const moving = new Set(p.segmentIds);
  await tx.segment.updateMany({
    where: { id: { in: p.segmentIds } },
    data: { connectsToId: null },
  });
  for (const o of old.filter((x) => x.seated)) {
    await tx.fareBucket.update({
      where: { id: o.fareBucketId },
      data: { sold: { decrement: 1 } },
    });
  }
  await tx.seatInventory.updateMany({
    where: { segmentId: { in: p.segmentIds } },
    data: { status: 'OPEN', segmentId: null, holdId: null, heldUntil: null },
  });
  await tx.ticket.updateMany({
    where: { segmentId: { in: p.segmentIds } },
    data: { status: 'EXCHANGED' },
  });
  await tx.segment.updateMany({
    where: { id: { in: p.segmentIds } },
    data: { status: 'CANCELLED' },
  });

  // New segments per passenger, last flight first so each can point at its onward one.
  const newIds: string[] = [];
  for (const passengerId of passengers) {
    const mine = old
      .filter((o) => o.passengerId === passengerId)
      .sort(
        (a, b) =>
          rows.find((r) => r.id === a.id)!.leg.std.getTime() -
          rows.find((r) => r.id === b.id)!.leg.std.getTime(),
      );
    const first = mine[0]!;
    const last = mine[mine.length - 1]!;
    const paid = rows
      .filter((r) => r.passengerId === passengerId)
      .reduce((s, r) => s + r.fareMinor, 0);
    const seatIndex = seatedIds.indexOf(passengerId);
    // An onward segment outside the move stays connected to the new last flight.
    let onward: string | null =
      last.connectsToId && !moving.has(last.connectsToId)
        ? last.connectsToId
        : null;
    const created: string[] = [];
    for (let i = sold.length - 1; i >= 0; i--) {
      const s = sold[i]!;
      const share =
        i === 0
          ? paid - Math.floor(paid / sold.length) * (sold.length - 1)
          : Math.floor(paid / sold.length);
      const seg = await tx.segment.create({
        data: {
          bookingId: p.bookingId,
          passengerId,
          legId: s.legId,
          // A lap infant has no seat of their own: they go with the first passenger's fare.
          fareBucketId: s.bucketIds[Math.max(seatIndex, 0)]!,
          fareMinor: share,
          status: 'CONFIRMED',
          connectsToId: onward,
        },
      });
      onward = seg.id;
      created.unshift(seg.id);
      if (seatIndex >= 0) {
        const seatNo = s.seats[seatIndex]!;
        await tx.seatInventory.update({
          where: { legId_seatNo: { legId: s.legId, seatNo } },
          data: {
            status: 'SOLD',
            segmentId: seg.id,
            holdId: null,
            heldUntil: null,
          },
        });
      }
      await tx.ticket.create({
        data: {
          number: generateTicketNumber(randomInt),
          passengerId,
          segmentId: seg.id,
          issuedAt: p.now,
        },
      });
    }
    // An inbound segment outside the move now connects to the new first flight.
    if (first.inboundId && !moving.has(first.inboundId)) {
      await tx.segment.update({
        where: { id: first.inboundId },
        data: { connectsToId: created[0] ?? null },
      });
    }
    newIds.push(...created);
  }
  return { bookingId: p.bookingId, old, newSegmentIds: newIds };
}

/**
 * Undoes `moveSegments` exactly: the new segments, seats, fares and tickets go away and the old
 * ones come back, with their seat when it is still free. Refuses (and so aborts the rollback)
 * when a flight the passengers return to has no room left.
 */
export async function undoMove(
  tx: Tx,
  m: SegmentMove,
  now: Date,
): Promise<void> {
  const fresh = await tx.segment.findMany({
    where: { id: { in: m.newSegmentIds } },
    include: {
      passenger: { select: { type: true } },
      connectsFrom: { select: { id: true } },
    },
  });
  if (
    fresh.some((s) => s.status !== 'CONFIRMED' && s.status !== 'CHECKED_IN')
  ) {
    throw rebookConflict(
      'Passengers have moved on',
      'Some rebooked passengers have changed or flown since, so the plan cannot be rolled back.',
    );
  }
  const freshIds = new Set(m.newSegmentIds);
  await tx.rebookingOffer.deleteMany({
    where: { segmentId: { in: m.newSegmentIds } },
  });
  await tx.segment.updateMany({
    where: { id: { in: m.newSegmentIds } },
    data: { connectsToId: null },
  });
  // Inbound segments outside the move go back to pointing at nothing for now.
  for (const s of fresh) {
    if (s.connectsFrom && !freshIds.has(s.connectsFrom.id)) {
      await tx.segment.update({
        where: { id: s.connectsFrom.id },
        data: { connectsToId: null },
      });
    }
  }
  for (const s of fresh.filter((x) => x.passenger.type !== 'INF')) {
    await tx.fareBucket.update({
      where: { id: s.fareBucketId },
      data: { sold: { decrement: 1 } },
    });
  }
  await tx.seatInventory.updateMany({
    where: { segmentId: { in: m.newSegmentIds } },
    data: { status: 'OPEN', segmentId: null },
  });
  await tx.ticket.deleteMany({ where: { segmentId: { in: m.newSegmentIds } } });
  await tx.segment.deleteMany({ where: { id: { in: m.newSegmentIds } } });

  for (const o of m.old) {
    if (o.seated) {
      const n = await tx.$executeRaw`
        UPDATE res_fare_buckets SET sold = sold + 1
        WHERE id = ${o.fareBucketId}::uuid AND sold + 1 <= capacity`;
      if (n === 0) {
        throw rebookConflict(
          'No room to roll back',
          'A flight the passengers would return to has sold out since.',
        );
      }
      let seatNo = o.seatNo;
      if (seatNo) {
        const back = await tx.$executeRaw`
          UPDATE res_seat_inventory
          SET status = 'SOLD', "segmentId" = ${o.id}::uuid, "holdId" = NULL, "heldUntil" = NULL
          WHERE "legId" = ${o.legId}::uuid AND "seatNo" = ${seatNo}
            AND (status = 'OPEN' OR (status = 'HELD' AND "heldUntil" <= ${now}))`;
        if (back === 0) seatNo = null;
      }
      if (!seatNo) {
        const [open] = await lockFreeSeats(tx, o.legId, 1, now);
        if (!open) {
          throw rebookConflict(
            'No room to roll back',
            'A flight the passengers would return to has no open seat left.',
          );
        }
        await tx.seatInventory.update({
          where: { legId_seatNo: { legId: o.legId, seatNo: open } },
          data: {
            status: 'SOLD',
            segmentId: o.id,
            holdId: null,
            heldUntil: null,
          },
        });
      }
    }
    await tx.segment.update({
      where: { id: o.id },
      data: { status: o.status, connectsToId: o.connectsToId },
    });
    if (o.ticketStatus) {
      await tx.ticket.updateMany({
        where: { segmentId: o.id },
        data: { status: o.ticketStatus },
      });
    }
    if (o.inboundId) {
      await tx.segment.update({
        where: { id: o.inboundId },
        data: { connectsToId: o.id },
      });
    }
  }
}

/** Sets a booking's status directly (plan rollback restores what it was), with audit and outbox. */
export async function restoreBookingStatus(
  tx: Tx,
  bookingId: string,
  to: BookingStatus,
  ctx: { now: Date; actorId: string | null; reason: string },
): Promise<void> {
  const b = await tx.booking.findUnique({ where: { id: bookingId } });
  if (!b || b.status === to) return;
  await tx.booking.update({
    where: { id: bookingId },
    data: { status: to, version: { increment: 1 } },
  });
  await recordAudit(tx, {
    actorId: ctx.actorId,
    action: `booking.${to.toLowerCase()}`,
    entity: 'Booking',
    entityId: bookingId,
    before: { status: b.status },
    after: { status: to, reason: ctx.reason },
    at: ctx.now,
  });
  await enqueueEvent(tx, {
    type: 'booking.status_changed',
    payload: { bookingId, locator: b.locator, from: b.status, to },
    at: ctx.now,
  });
}
