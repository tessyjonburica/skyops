import { z } from 'zod';
import { PassengerType } from './booking.js';

/*
 * Refund and change-fee rules, in one place. Every fare bucket carries `refundable`,
 * `changeFeeMinor` and `baggageKg`; these functions turn them into money for manage booking
 * (voluntary) and disruption recovery (involuntary, always free).
 */

/** Online changes and cancellations close with check-in, 1 h before departure. */
export const ONLINE_CHANGE_CUTOFF_MINUTES = 60;

/** Who asked for the change: the passenger, or the airline (delay, cancellation, diversion). */
export const ChangeReason = z.enum(['VOLUNTARY', 'INVOLUNTARY']);
export type ChangeReason = z.infer<typeof ChangeReason>;

/** One passenger on one leg, as paid. */
export interface PaidSegment {
  segmentId: string;
  passengerType: PassengerType;
  fareMinor: number;
  refundable: boolean;
  changeFeeMinor: number;
  departure: Date;
  /** The airline cancelled this flight: refunded in full, even after its planned departure. */
  cancelled?: boolean;
}

export const RefundBasis = z.enum(['REFUNDABLE', 'NON_REFUNDABLE', 'INVOLUNTARY', 'DEPARTED']);
export type RefundBasis = z.infer<typeof RefundBasis>;

export const RefundLine = z.object({
  segmentId: z.uuid(),
  paidMinor: z.number().int().nonnegative(),
  refundMinor: z.number().int().nonnegative(),
  basis: RefundBasis,
});
export type RefundLine = z.infer<typeof RefundLine>;

export const RefundQuote = z.object({
  reason: ChangeReason,
  refundMinor: z.number().int().nonnegative(),
  /** What the passenger gives up by cancelling. */
  forfeitMinor: z.number().int().nonnegative(),
  lines: z.array(RefundLine),
});
export type RefundQuote = z.infer<typeof RefundQuote>;

export const ChangeLine = z.object({
  segmentId: z.uuid(),
  oldFareMinor: z.number().int().nonnegative(),
  newFareMinor: z.number().int().nonnegative(),
  feeMinor: z.number().int().nonnegative(),
  /** Positive: the passenger pays more. Negative: the fare went down. */
  fareDifferenceMinor: z.number().int(),
  /** Money back when the new fare is cheaper and the old one refundable. */
  refundMinor: z.number().int().nonnegative(),
});
export type ChangeLine = z.infer<typeof ChangeLine>;

export const ChangeQuote = z.object({
  reason: ChangeReason,
  feeMinor: z.number().int().nonnegative(),
  /** Fee plus every positive fare difference. */
  dueMinor: z.number().int().nonnegative(),
  refundMinor: z.number().int().nonnegative(),
  lines: z.array(ChangeLine),
});
export type ChangeQuote = z.infer<typeof ChangeQuote>;

/** True while the passenger can still change or cancel this leg online. */
export function changeableOnline(now: Date, departure: Date): boolean {
  return departure.getTime() - now.getTime() >= ONLINE_CHANGE_CUTOFF_MINUTES * 60_000;
}

/**
 * Money back for cancelling these segments.
 *
 * - Involuntary (the airline disrupted the trip): every unflown segment back in full.
 * - Voluntary: refundable fares back in full; non-refundable fares are forfeited.
 * - A flight the airline cancelled: always back in full.
 * - A segment that has already departed is never refunded.
 */
export function refundQuote(
  segments: PaidSegment[],
  ctx: { now: Date; reason: ChangeReason },
): RefundQuote {
  const lines = segments.map((s): RefundLine => {
    const basis: RefundBasis = s.cancelled
      ? 'INVOLUNTARY'
      : s.departure <= ctx.now
        ? 'DEPARTED'
        : ctx.reason === 'INVOLUNTARY'
          ? 'INVOLUNTARY'
          : s.refundable
            ? 'REFUNDABLE'
            : 'NON_REFUNDABLE';
    const refundMinor = basis === 'INVOLUNTARY' || basis === 'REFUNDABLE' ? s.fareMinor : 0;
    return { segmentId: s.segmentId, paidMinor: s.fareMinor, refundMinor, basis };
  });
  const refundMinor = sum(lines.map((l) => l.refundMinor));
  return {
    reason: ctx.reason,
    refundMinor,
    forfeitMinor: sum(lines.map((l) => l.paidMinor)) - refundMinor,
    lines,
  };
}

/**
 * What moving these segments to new fares costs.
 *
 * - Involuntary: free. No fee and no fare difference, whatever the new flight costs.
 * - Voluntary: the old fare's change fee for each seated passenger (lap infants pay none), plus
 *   any increase in fare. A cheaper new fare comes back only if the old fare was refundable.
 */
export function changeQuote(
  changes: Array<{ from: PaidSegment; newFareMinor: number }>,
  ctx: { reason: ChangeReason },
): ChangeQuote {
  const lines = changes.map(({ from, newFareMinor }): ChangeLine => {
    if (ctx.reason === 'INVOLUNTARY') {
      return {
        segmentId: from.segmentId,
        oldFareMinor: from.fareMinor,
        newFareMinor,
        feeMinor: 0,
        fareDifferenceMinor: 0,
        refundMinor: 0,
      };
    }
    const fareDifferenceMinor = newFareMinor - from.fareMinor;
    return {
      segmentId: from.segmentId,
      oldFareMinor: from.fareMinor,
      newFareMinor,
      feeMinor: from.passengerType === 'INF' ? 0 : from.changeFeeMinor,
      fareDifferenceMinor,
      refundMinor: fareDifferenceMinor < 0 && from.refundable ? -fareDifferenceMinor : 0,
    };
  });
  const feeMinor = sum(lines.map((l) => l.feeMinor));
  return {
    reason: ctx.reason,
    feeMinor,
    dueMinor: feeMinor + sum(lines.map((l) => Math.max(0, l.fareDifferenceMinor))),
    refundMinor: sum(lines.map((l) => l.refundMinor)),
    lines,
  };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
