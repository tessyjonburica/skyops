import { describe, expect, it } from 'vitest';
import { changeableOnline, changeQuote, refundQuote, type PaidSegment } from './fare-rules.js';

const now = new Date('2027-01-10T12:00:00Z');
const later = new Date('2027-01-15T09:00:00Z');
const past = new Date('2027-01-09T09:00:00Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Fare classes as seeded: Y refundable, M/K/Q not, with rising change fees. */
const seg = (
  n: number,
  fare: 'Y' | 'M' | 'K' | 'Q',
  over: Partial<PaidSegment> = {},
): PaidSegment => ({
  segmentId: id(n),
  passengerType: 'ADT',
  fareMinor: { Y: 14_400_000, M: 10_400_000, K: 8_000_000, Q: 6_400_000 }[fare],
  refundable: fare === 'Y',
  changeFeeMinor: { Y: 0, M: 1_500_000, K: 2_500_000, Q: 4_000_000 }[fare],
  departure: later,
  ...over,
});

describe('refundQuote', () => {
  it.each([
    ['Y voluntary', seg(1, 'Y'), 'VOLUNTARY', 14_400_000, 'REFUNDABLE'],
    ['M voluntary', seg(1, 'M'), 'VOLUNTARY', 0, 'NON_REFUNDABLE'],
    ['Q voluntary', seg(1, 'Q'), 'VOLUNTARY', 0, 'NON_REFUNDABLE'],
    ['Q involuntary', seg(1, 'Q'), 'INVOLUNTARY', 6_400_000, 'INVOLUNTARY'],
    ['Y departed', seg(1, 'Y', { departure: past }), 'VOLUNTARY', 0, 'DEPARTED'],
    ['Q departed, involuntary', seg(1, 'Q', { departure: past }), 'INVOLUNTARY', 0, 'DEPARTED'],
    [
      'Q cancelled by the airline, after its planned departure',
      seg(1, 'Q', { departure: past, cancelled: true }),
      'INVOLUNTARY',
      6_400_000,
      'INVOLUNTARY',
    ],
  ] as const)('%s', (_name, s, reason, refund, basis) => {
    const q = refundQuote([s], { now, reason });
    expect(q.refundMinor).toBe(refund);
    expect(q.forfeitMinor).toBe(s.fareMinor - refund);
    expect(q.lines[0]?.basis).toBe(basis);
  });

  it('adds up a mixed trip: refundable outbound, non-refundable return', () => {
    const q = refundQuote(
      [seg(1, 'Y'), seg(2, 'K'), seg(3, 'K', { passengerType: 'INF', fareMinor: 800_000 })],
      {
        now,
        reason: 'VOLUNTARY',
      },
    );
    expect(q.refundMinor).toBe(14_400_000);
    expect(q.forfeitMinor).toBe(8_800_000);
  });
});

describe('changeQuote', () => {
  it('voluntary: change fee plus a higher fare', () => {
    const q = changeQuote([{ from: seg(1, 'K'), newFareMinor: 10_400_000 }], {
      reason: 'VOLUNTARY',
    });
    expect(q).toMatchObject({ feeMinor: 2_500_000, dueMinor: 4_900_000, refundMinor: 0 });
    expect(q.lines[0]?.fareDifferenceMinor).toBe(2_400_000);
  });

  it('voluntary: a cheaper fare is not refunded on a non-refundable ticket', () => {
    const q = changeQuote([{ from: seg(1, 'M'), newFareMinor: 6_400_000 }], {
      reason: 'VOLUNTARY',
    });
    expect(q).toMatchObject({ feeMinor: 1_500_000, dueMinor: 1_500_000, refundMinor: 0 });
  });

  it('voluntary: a refundable ticket changes free and gets the difference back', () => {
    const q = changeQuote([{ from: seg(1, 'Y'), newFareMinor: 8_000_000 }], {
      reason: 'VOLUNTARY',
    });
    expect(q).toMatchObject({ feeMinor: 0, dueMinor: 0, refundMinor: 6_400_000 });
  });

  it('voluntary: lap infants pay no change fee, only their fare difference', () => {
    const inf = seg(2, 'Q', { passengerType: 'INF', fareMinor: 640_000 });
    const q = changeQuote(
      [
        { from: seg(1, 'Q'), newFareMinor: 8_000_000 },
        { from: inf, newFareMinor: 800_000 },
      ],
      { reason: 'VOLUNTARY' },
    );
    expect(q.feeMinor).toBe(4_000_000);
    expect(q.dueMinor).toBe(4_000_000 + 1_600_000 + 160_000);
  });

  it('involuntary changes are always free, even to a dearer flight', () => {
    const q = changeQuote(
      [
        { from: seg(1, 'Q'), newFareMinor: 14_400_000 },
        { from: seg(2, 'M'), newFareMinor: 6_400_000 },
      ],
      { reason: 'INVOLUNTARY' },
    );
    expect(q).toMatchObject({ feeMinor: 0, dueMinor: 0, refundMinor: 0 });
  });
});

describe('changeableOnline', () => {
  it('closes 1 h before departure', () => {
    expect(changeableOnline(new Date('2027-01-15T07:59:59Z'), later)).toBe(true);
    expect(changeableOnline(new Date('2027-01-15T08:00:00Z'), later)).toBe(true);
    expect(changeableOnline(new Date('2027-01-15T08:00:01Z'), later)).toBe(false);
  });
});
