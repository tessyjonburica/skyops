import {
  FareClass,
  daysBetween,
  localDate,
  localTime,
  type CurrencyCode,
  type Itinerary,
  type ItinerarySegment,
} from '@skyops/domain';
import type { LegSummary } from '../../schedule/index.js';
import type { BucketAvailability } from '../fares/fare-buckets.js';

export const SEARCH_RULES = {
  /** Minimum connection time at the hub (domestic and regional, simplified). */
  minConnectionMinutes: 45,
  /** Longest wait at the hub we still offer. */
  maxConnectionMinutes: 10 * 60,
  /** Online sales close one hour before departure, when check-in closes. */
  salesCutoffMinutes: 60,
  /** "Only N seats left" shows at or below this. */
  lowSeatsThreshold: 9,
} as const;

export interface SearchParams {
  origin: string;
  destination: string;
  /** Departure date, local at the origin. */
  date: string;
  pax: number;
  hub: string;
  now: Date;
}

interface PricedLeg {
  leg: LegSummary;
  bucket: BucketAvailability | null;
}

const minutes = (from: Date, to: Date) =>
  Math.round((to.getTime() - from.getTime()) / 60_000);

/**
 * True when a passenger flying `from` and then `to` changes planes, rather than starting the way
 * back or a new trip: same airport, not straight back again, within the longest wait we offer.
 */
export function isConnection(from: LegSummary, to: LegSummary): boolean {
  return (
    to.origin === from.destination &&
    to.destination !== from.origin &&
    minutes(from.sta, to.std) <= SEARCH_RULES.maxConnectionMinutes
  );
}

/** Cheapest bucket on a leg that still has seats for the whole party (cheapest sells first). */
export function cheapestBucket(
  buckets: BucketAvailability[],
  pax: number,
): BucketAvailability | null {
  let best: BucketAvailability | null = null;
  for (const b of buckets) {
    if (b.available < pax) continue;
    if (!best || b.priceMinor < best.priceMinor) best = b;
  }
  return best;
}

function toSegment({ leg, bucket }: PricedLeg): ItinerarySegment {
  const fareClass = FareClass.safeParse(bucket?.code);
  return {
    legId: leg.id,
    flightNo: leg.flightNo,
    origin: leg.origin,
    destination: leg.destination,
    departureUtc: leg.std.toISOString(),
    arrivalUtc: leg.sta.toISOString(),
    departureLocal: localTime(leg.std, leg.originTimeZone),
    arrivalLocal: localTime(leg.sta, leg.destinationTimeZone),
    departureDate: localDate(leg.std, leg.originTimeZone),
    arrivalDate: localDate(leg.sta, leg.destinationTimeZone),
    durationMinutes: minutes(leg.std, leg.sta),
    status: leg.status,
    fareClass: fareClass.success ? fareClass.data : null,
  };
}

function toItinerary(parts: PricedLeg[], pax: number): Itinerary {
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!first || !last) throw new Error('An itinerary needs at least one leg');
  const segments = parts.map(toSegment);
  const soldOut = parts.some((p) => p.bucket === null);
  const buckets = parts
    .map((p) => p.bucket)
    .filter((b): b is BucketAvailability => b !== null);
  const perPassengerMinor = buckets.reduce((sum, b) => sum + b.priceMinor, 0);
  const departureDate = segments[0]?.departureDate ?? '';
  const arrivalDate =
    segments[segments.length - 1]?.arrivalDate ?? departureDate;
  return {
    id: parts.map((p) => p.leg.id).join('+'),
    segments,
    stops: parts.length - 1,
    durationMinutes: minutes(first.leg.std, last.leg.sta),
    arrivalDayOffset: Math.max(0, daysBetween(departureDate, arrivalDate)),
    fare: soldOut
      ? null
      : {
          currency: (buckets[0]?.currency ?? 'NGN') as CurrencyCode,
          perPassengerMinor,
          totalMinor: perPassengerMinor * pax,
          // An itinerary is only as flexible as its strictest segment.
          refundable: buckets.every((b) => b.refundable),
          changeFeeMinor: buckets.reduce((sum, b) => sum + b.changeFeeMinor, 0),
          baggageKg: Math.min(...buckets.map((b) => b.baggageKg)),
        },
    seatsLeft: soldOut ? 0 : Math.min(...buckets.map((b) => b.available)),
    soldOut,
  };
}

/**
 * Builds the itineraries for one search day from candidate legs: direct legs, plus one-stop
 * connections through the hub when neither end is the hub. For each first leg only the
 * earliest workable connection is offered (bookable if possible), so results stay short.
 * Pure: everything time-related comes from `params.now`.
 */
export function buildItineraries(
  legs: LegSummary[],
  buckets: BucketAvailability[],
  params: SearchParams,
): Itinerary[] {
  const byLeg = new Map<string, BucketAvailability[]>();
  for (const b of buckets)
    byLeg.set(b.legId, [...(byLeg.get(b.legId) ?? []), b]);
  const priced = (leg: LegSummary): PricedLeg => ({
    leg,
    bucket: cheapestBucket(byLeg.get(leg.id) ?? [], params.pax),
  });

  const salesOpen = (leg: LegSummary) =>
    minutes(params.now, leg.std) >= SEARCH_RULES.salesCutoffMinutes;
  const firstLegs = legs.filter(
    (l) =>
      l.origin === params.origin &&
      l.serviceDate === params.date &&
      salesOpen(l),
  );

  const results: Itinerary[] = [];
  for (const leg of firstLegs) {
    if (leg.destination === params.destination)
      results.push(toItinerary([priced(leg)], params.pax));
  }

  const viaHub =
    params.origin !== params.hub && params.destination !== params.hub;
  if (viaHub) {
    const onward = legs.filter(
      (l) => l.origin === params.hub && l.destination === params.destination,
    );
    for (const leg of firstLegs.filter((l) => l.destination === params.hub)) {
      const options = onward
        .filter((o) => {
          const wait = minutes(leg.sta, o.std);
          return (
            wait >= SEARCH_RULES.minConnectionMinutes &&
            wait <= SEARCH_RULES.maxConnectionMinutes
          );
        })
        .map(priced);
      const choice = options.find((o) => o.bucket !== null) ?? options[0];
      if (choice) results.push(toItinerary([priced(leg), choice], params.pax));
    }
  }

  return results.sort(
    (a, b) =>
      Date.parse(a.segments[0]?.departureUtc ?? '') -
        Date.parse(b.segments[0]?.departureUtc ?? '') ||
      a.durationMinutes - b.durationMinutes,
  );
}

/** Cheapest per-passenger fare among bookable itineraries, or null. */
export function cheapestFare(itineraries: Itinerary[]): number | null {
  let best: number | null = null;
  for (const it of itineraries) {
    const p = it.fare?.perPassengerMinor;
    if (p !== undefined && (best === null || p < best)) best = p;
  }
  return best;
}
