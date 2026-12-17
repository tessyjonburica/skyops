import {
  generateTicketNumber,
  simulateCharge,
  type PayRequest,
  type PaymentStatus,
} from '@skyops/domain';
import { randomInt } from 'node:crypto';
import { Prisma, type PrismaClient } from '../../../generated/prisma/client.js';
import { enqueueEvent, recordAudit, type Tx } from '../../platform/index.js';
import { transitionBooking, TX_OPTIONS } from '../bookings/booking-store.js';

export interface PaymentRow {
  id: string;
  bookingId: string;
  status: PaymentStatus;
  amountMinor: number;
  currency: string;
  cardLast4: string | null;
  failureReason: string | null;
}

export type PayOutcome =
  | { kind: 'paid' | 'declined'; payment: PaymentRow; replayed: boolean }
  | { kind: 'keyReused' }
  | { kind: 'notPayable'; status: string }
  | { kind: 'notFound' };

const COLUMNS = Prisma.sql`id, "bookingId", status, "amountMinor", currency, "cardLast4", "failureReason"`;

/**
 * Pays a HELD booking exactly once per Idempotency-Key, in one transaction:
 *
 * 1. Lock the booking row (concurrent payments for one booking queue here).
 * 2. INSERT the payment with ON CONFLICT (idempotencyKey) DO NOTHING. If another request with
 *    the same key got there first, Postgres makes us wait for it to commit, and we return its
 *    stored result instead of charging again: a double-click or a network retry is safe.
 * 3. Charge the simulated provider. Declined: the payment is FAILED, the booking stays HELD and
 *    a new key can try again. Approved: SUCCEEDED, booking HELD → CONFIRMED → TICKETED, and one
 *    13-digit e-ticket per passenger and segment.
 */
export async function payBooking(
  prisma: PrismaClient,
  params: {
    locator: string;
    key: string;
    card: PayRequest['card'];
    now: Date;
    actorId: string | null;
  },
): Promise<PayOutcome> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction((tx) => payInTx(tx, params), TX_OPTIONS);
    } catch (error) {
      // An e-ticket number collision (1 in 10 billion) retries the whole payment.
      const collision =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        JSON.stringify(error.meta ?? {}).includes('number');
      if (!collision || attempt >= 3) throw error;
    }
  }
}

async function payInTx(
  tx: Tx,
  { locator, key, card, now, actorId }: Parameters<typeof payBooking>[1],
): Promise<PayOutcome> {
  const [booking] = await tx.$queryRaw<
    Array<{
      id: string;
      status: string;
      totalMinor: number;
      currency: string;
      locator: string;
    }>
  >`SELECT id, status, "totalMinor", currency, locator FROM res_bookings
    WHERE locator = ${locator} FOR UPDATE`;
  if (!booking) return { kind: 'notFound' };

  const [inserted] = await tx.$queryRaw<PaymentRow[]>`
    INSERT INTO res_payments (id, "bookingId", "amountMinor", currency, status, "idempotencyKey",
                              "cardLast4", "createdAt")
    VALUES (gen_random_uuid(), ${booking.id}::uuid, ${booking.totalMinor}, ${booking.currency},
            'PENDING', ${key}, ${card.number.slice(-4)}, ${now})
    ON CONFLICT ("idempotencyKey") DO NOTHING
    RETURNING ${COLUMNS}`;

  if (!inserted) {
    const [existing] = await tx.$queryRaw<PaymentRow[]>`
      SELECT ${COLUMNS} FROM res_payments WHERE "idempotencyKey" = ${key}`;
    if (!existing || existing.bookingId !== booking.id)
      return { kind: 'keyReused' };
    return {
      kind: existing.status === 'SUCCEEDED' ? 'paid' : 'declined',
      payment: existing,
      replayed: true,
    };
  }

  if (booking.status !== 'HELD') {
    // Nothing to charge: drop the pending row so this key isn't spent on a no-op.
    await tx.payment.delete({ where: { id: inserted.id } });
    return { kind: 'notPayable', status: booking.status };
  }

  const outcome = simulateCharge(card, {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
  });
  if (!outcome.approved) {
    const failed = await tx.payment.update({
      where: { id: inserted.id },
      data: { status: 'FAILED', failureReason: outcome.reason },
    });
    await recordAudit(tx, {
      actorId,
      action: 'payment.failed',
      entity: 'Booking',
      entityId: booking.id,
      after: { paymentId: failed.id, reason: outcome.reason },
      at: now,
    });
    return {
      kind: 'declined',
      payment: { ...inserted, ...pick(failed) },
      replayed: false,
    };
  }

  const paid = await tx.payment.update({
    where: { id: inserted.id },
    data: {
      status: 'SUCCEEDED',
      providerRef: `SIM-${inserted.id.slice(0, 8).toUpperCase()}`,
    },
  });
  const ref = { id: booking.id, locator: booking.locator };
  await transitionBooking(tx, { ...ref, status: 'HELD' }, 'CONFIRMED', {
    now,
    actorId,
    data: { expiresAt: null },
  });
  const segments = await tx.segment.findMany({
    where: { bookingId: booking.id, status: { not: 'CANCELLED' } },
    select: { id: true, passengerId: true },
  });
  const tickets = segments.map((s) => ({
    number: generateTicketNumber(randomInt),
    passengerId: s.passengerId,
    segmentId: s.id,
    issuedAt: now,
  }));
  await tx.ticket.createMany({ data: tickets });
  await transitionBooking(tx, { ...ref, status: 'CONFIRMED' }, 'TICKETED', {
    now,
    actorId,
  });
  await enqueueEvent(tx, {
    type: 'booking.ticketed',
    payload: {
      bookingId: booking.id,
      locator: booking.locator,
      paymentId: paid.id,
      tickets: tickets.map((t) => t.number),
    },
    at: now,
  });
  return {
    kind: 'paid',
    payment: { ...inserted, ...pick(paid) },
    replayed: false,
  };
}

const pick = (p: {
  status: PaymentStatus;
  failureReason: string | null;
}): Pick<PaymentRow, 'status' | 'failureReason'> => ({
  status: p.status,
  failureReason: p.failureReason,
});
