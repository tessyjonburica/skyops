import { baseFareNaira, planBuckets } from './fare-plan.js';

const LOS_ABV = {
  originCountry: 'NG',
  destinationCountry: 'NG',
  blockMinutes: 75,
  seats: 120,
};
const LOS_DXB = {
  originCountry: 'NG',
  destinationCountry: 'AE',
  blockMinutes: 480,
  seats: 274,
};

describe('fare plan', () => {
  it('allocates exactly the cabin across Y/M/K/Q', () => {
    for (const route of [LOS_ABV, LOS_DXB]) {
      const total = planBuckets(route).reduce((sum, b) => sum + b.capacity, 0);
      expect(total).toBe(route.seats);
    }
  });

  it('prices in kobo, Y highest and Q lowest, rounded to ₦500', () => {
    expect(baseFareNaira(LOS_ABV)).toBe(100_000);
    const prices = planBuckets(LOS_ABV).map((b) => b.priceMinor);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    for (const p of prices) expect(p % 50_000).toBe(0);
  });

  it('attaches fare rules: only Y is refundable', () => {
    expect(planBuckets(LOS_ABV).map((b) => [b.code, b.refundable])).toEqual([
      ['Y', true],
      ['M', false],
      ['K', false],
      ['Q', false],
    ]);
  });
});
