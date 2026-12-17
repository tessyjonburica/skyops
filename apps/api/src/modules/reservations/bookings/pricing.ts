import {
  FareClass,
  infantFare,
  type BookingQuote,
  type CurrencyCode,
  type Party,
  type QuoteLeg,
} from '@skyops/domain';
import type { LegSummary } from '../../schedule/index.js';
import type { BucketAvailability } from '../fares/fare-buckets.js';
import { cheapestBucket } from '../search/itineraries.js';

export class SoldOutError extends Error {
  constructor(readonly leg: LegSummary) {
    super(`${leg.flightNo} has no fare left for the whole party`);
  }
}

/**
 * Prices a trip: on each leg the cheapest fare class with a seat for every seated passenger
 * (adults and children pay it; a lap infant pays 10%). Pure, so search, checkout and booking
 * all agree.
 */
export function quoteTrip(
  legs: LegSummary[],
  buckets: BucketAvailability[],
  party: Party,
): BookingQuote {
  const seated = party.adults + party.children;
  let currency: CurrencyCode = 'NGN';
  const quoted: QuoteLeg[] = legs.map((leg) => {
    const bucket = cheapestBucket(
      buckets.filter((b) => b.legId === leg.id),
      seated,
    );
    if (!bucket) throw new SoldOutError(leg);
    currency = bucket.currency as CurrencyCode;
    return {
      legId: leg.id,
      flightNo: leg.flightNo,
      origin: leg.origin,
      destination: leg.destination,
      departureUtc: leg.std.toISOString(),
      rules: {
        fareClass: FareClass.parse(bucket.code),
        refundable: bucket.refundable,
        changeFeeMinor: bucket.changeFeeMinor,
        baggageKg: bucket.baggageKg,
      },
      adultFareMinor: bucket.priceMinor,
      infantFareMinor: infantFare(bucket.priceMinor),
    };
  });
  return {
    legs: quoted,
    party,
    totalMinor: quoted.reduce(
      (sum, l) =>
        sum + seated * l.adultFareMinor + party.infants * l.infantFareMinor,
      0,
    ),
    currency,
  };
}
