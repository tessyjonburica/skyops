import type { CurrencyCode, FareClass } from '@skyops/domain';

/**
 * How each leg's fare buckets are opened. Phase 1 simplification, labelled as such: the cabin
 * size comes from the gauge the route is planned with (domestic 737-500/E195, regional 737-800,
 * long-haul 777) until tail assignment lands, and prices come from block time.
 */
export interface BucketPlan {
  code: FareClass;
  priceMinor: number;
  currency: CurrencyCode;
  capacity: number;
  refundable: boolean;
  changeFeeMinor: number;
  baggageKg: number;
}

export interface RoutePlanInput {
  originCountry: string;
  destinationCountry: string;
  blockMinutes: number;
}

const NAIRA = 100; // minor units per naira (kobo)

/** Share of the cabin, price factor and rules per fare class; cheapest class sells first. */
const CLASSES: Array<{
  code: FareClass;
  share: number;
  priceFactor: number;
  refundable: boolean;
  changeFeeNaira: number;
  baggageKg: number;
}> = [
  {
    code: 'Y',
    share: 0.2,
    priceFactor: 1.8,
    refundable: true,
    changeFeeNaira: 0,
    baggageKg: 32,
  },
  {
    code: 'M',
    share: 0.3,
    priceFactor: 1.3,
    refundable: false,
    changeFeeNaira: 15_000,
    baggageKg: 23,
  },
  {
    code: 'K',
    share: 0.3,
    priceFactor: 1.0,
    refundable: false,
    changeFeeNaira: 25_000,
    baggageKg: 23,
  },
  {
    code: 'Q',
    share: 0.2,
    priceFactor: 0.8,
    refundable: false,
    changeFeeNaira: 40_000,
    baggageKg: 15,
  },
];

export function cabinSeats(route: RoutePlanInput): number {
  const domestic = route.originCountry === route.destinationCountry;
  if (domestic) return 120;
  return route.blockMinutes > 240 ? 274 : 168;
}

/** K-class (reference) one-way fare in naira, rounded to ₦500. */
export function baseFareNaira(route: RoutePlanInput): number {
  const domestic = route.originCountry === route.destinationCountry;
  const raw = domestic
    ? 40_000 + 800 * route.blockMinutes
    : 150_000 + 2_500 * route.blockMinutes;
  return Math.round(raw / 500) * 500;
}

/** The four buckets for one leg. Capacities always add up to the cabin size. */
export function planBuckets(route: RoutePlanInput): BucketPlan[] {
  const seats = cabinSeats(route);
  const base = baseFareNaira(route);
  let allocated = 0;
  return CLASSES.map((c, i) => {
    const capacity =
      i === CLASSES.length - 1
        ? seats - allocated
        : Math.round(seats * c.share);
    allocated += capacity;
    return {
      code: c.code,
      priceMinor: Math.round((base * c.priceFactor) / 500) * 500 * NAIRA,
      currency: 'NGN',
      capacity,
      refundable: c.refundable,
      changeFeeMinor: c.changeFeeNaira * NAIRA,
      baggageKg: c.baggageKg,
    };
  });
}
