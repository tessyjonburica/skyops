import { baseFareNaira, cabinSeats, planBuckets } from './fare-plan.js';

const LOS_ABV = {
  originCountry: 'NG',
  destinationCountry: 'NG',
  blockMinutes: 75,
};
const LOS_DXB = {
  originCountry: 'NG',
  destinationCountry: 'AE',
  blockMinutes: 480,
};

describe('fare plan', () => {
  it('sizes the cabin by route type', () => {
    expect(cabinSeats(LOS_ABV)).toBe(120);
    expect(
      cabinSeats({ ...LOS_ABV, destinationCountry: 'GH', blockMinutes: 70 }),
    ).toBe(168);
    expect(cabinSeats(LOS_DXB)).toBe(274);
  });

  it('allocates exactly the cabin across Y/M/K/Q', () => {
    for (const route of [LOS_ABV, LOS_DXB]) {
      const total = planBuckets(route).reduce((sum, b) => sum + b.capacity, 0);
      expect(total).toBe(cabinSeats(route));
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
