import type { LegSummary } from '../../schedule/index.js';
import type { BucketAvailability } from '../fares/fare-buckets.js';
import {
  buildItineraries,
  cheapestBucket,
  cheapestFare,
  SEARCH_RULES,
} from './itineraries.js';

const TZ: Record<string, [string, string]> = {
  LOS: ['NG', 'Africa/Lagos'],
  ABV: ['NG', 'Africa/Lagos'],
  PHC: ['NG', 'Africa/Lagos'],
  ACC: ['GH', 'Africa/Accra'],
  DXB: ['AE', 'Asia/Dubai'],
};

let seq = 0;
function leg(
  flightNo: string,
  origin: string,
  destination: string,
  std: string,
  block: number,
  serviceDate = std.slice(0, 10),
): LegSummary {
  seq += 1;
  const start = new Date(std);
  const [oc, otz] = TZ[origin] ?? ['NG', 'Africa/Lagos'];
  const [dc, dtz] = TZ[destination] ?? ['NG', 'Africa/Lagos'];
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    flightNo,
    serviceDate,
    origin,
    destination,
    originCountry: oc,
    destinationCountry: dc,
    originTimeZone: otz,
    destinationTimeZone: dtz,
    std: start,
    sta: new Date(start.getTime() + block * 60_000),
    originCity: origin,
    destinationCity: destination,
    etd: null,
    eta: null,
    atd: null,
    ata: null,
    gate: null,
    status: 'SCHEDULED',
    aircraftType: 'B735',
    seatsTotal: 120,
  };
}

function buckets(
  l: LegSummary,
  available: Partial<Record<'Y' | 'M' | 'K' | 'Q', number>>,
  base = 100_000_00,
): BucketAvailability[] {
  const factor = { Y: 1.8, M: 1.3, K: 1, Q: 0.8 } as const;
  return (['Y', 'M', 'K', 'Q'] as const).map((code) => ({
    legId: l.id,
    code,
    priceMinor: Math.round(base * factor[code]),
    currency: 'NGN',
    available: available[code] ?? 0,
    refundable: code === 'Y',
    changeFeeMinor: code === 'Y' ? 0 : 1_500_000,
    baggageKg: code === 'Q' ? 15 : 23,
  }));
}

const NOW = new Date('2027-01-15T00:00:00Z');
const params = {
  origin: 'LOS',
  destination: 'ABV',
  date: '2027-01-15',
  pax: 1,
  hub: 'LOS',
  now: NOW,
};

describe('cheapestBucket', () => {
  it('sells the cheapest bucket that fits the whole party', () => {
    const l = leg('SKO100', 'LOS', 'ABV', '2027-01-15T06:00:00Z', 75);
    expect(cheapestBucket(buckets(l, { Q: 3, K: 10 }), 2)?.code).toBe('Q');
    expect(cheapestBucket(buckets(l, { Q: 1, K: 10 }), 2)?.code).toBe('K');
    expect(cheapestBucket(buckets(l, { Q: 1 }), 2)).toBeNull();
  });
});

describe('buildItineraries', () => {
  it('returns direct flights on the date, in departure order, with local times', () => {
    const late = leg('SKO104', 'LOS', 'ABV', '2027-01-15T16:00:00Z', 75);
    const early = leg('SKO100', 'LOS', 'ABV', '2027-01-15T06:00:00Z', 75);
    const tomorrow = leg('SKO100', 'LOS', 'ABV', '2027-01-16T06:00:00Z', 75);
    const result = buildItineraries(
      [late, early, tomorrow],
      [
        ...buckets(late, { K: 5 }),
        ...buckets(early, { Q: 5 }),
        ...buckets(tomorrow, { Q: 5 }),
      ],
      params,
    );
    expect(result.map((r) => r.segments[0]?.flightNo)).toEqual([
      'SKO100',
      'SKO104',
    ]);
    expect(result[0]?.segments[0]).toMatchObject({
      departureLocal: '07:00',
      arrivalLocal: '08:15',
      fareClass: 'Q',
    });
    expect(result[0]).toMatchObject({
      stops: 0,
      durationMinutes: 75,
      soldOut: false,
      seatsLeft: 5,
    });
  });

  it('prices the whole party and keeps fare rules', () => {
    const l = leg('SKO100', 'LOS', 'ABV', '2027-01-15T06:00:00Z', 75);
    const [it] = buildItineraries([l], buckets(l, { Q: 5 }), {
      ...params,
      pax: 3,
    });
    expect(it?.fare).toEqual({
      currency: 'NGN',
      perPassengerMinor: 8_000_000,
      totalMinor: 24_000_000,
      refundable: false,
      changeFeeMinor: 1_500_000,
      baggageKg: 15,
    });
  });

  it('shows a sold-out flight with no fare instead of hiding it', () => {
    const l = leg('SKO100', 'LOS', 'ABV', '2027-01-15T06:00:00Z', 75);
    const [it] = buildItineraries([l], buckets(l, {}), params);
    expect(it).toMatchObject({ soldOut: true, fare: null, seatsLeft: 0 });
  });

  it('stops selling one hour before departure', () => {
    const l = leg('SKO100', 'LOS', 'ABV', '2027-01-15T06:00:00Z', 75);
    const justBefore = new Date(
      l.std.getTime() - (SEARCH_RULES.salesCutoffMinutes - 1) * 60_000,
    );
    expect(
      buildItineraries([l], buckets(l, { Q: 5 }), {
        ...params,
        now: justBefore,
      }),
    ).toEqual([]);
  });

  it('connects through the hub with the minimum connection time, earliest bookable onward flight', () => {
    const phcLos = leg('SKO111', 'PHC', 'LOS', '2027-01-15T08:30:00Z', 65); // arrives 09:35Z
    const tooTight = leg('SKO140', 'LOS', 'ACC', '2027-01-15T10:00:00Z', 70); // 25 min
    const soldOut = leg('SKO144', 'LOS', 'ACC', '2027-01-15T11:00:00Z', 70);
    const ok = leg('SKO142', 'LOS', 'ACC', '2027-01-15T17:00:00Z', 70);
    const result = buildItineraries(
      [phcLos, tooTight, soldOut, ok],
      [
        ...buckets(phcLos, { K: 4 }),
        ...buckets(tooTight, { Q: 9 }),
        ...buckets(soldOut, {}),
        ...buckets(ok, { M: 2 }),
      ],
      { ...params, origin: 'PHC', destination: 'ACC' },
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.segments.map((s) => s.flightNo)).toEqual([
      'SKO111',
      'SKO142',
    ]);
    expect(result[0]).toMatchObject({ stops: 1, seatsLeft: 2, soldOut: false });
    expect(result[0]?.segments[1]).toMatchObject({
      departureLocal: '18:00',
      arrivalLocal: '18:10',
    });
    expect(result[0]?.fare?.perPassengerMinor).toBe(10_000_000 + 13_000_000);
  });

  it('does not offer connections when the trip starts or ends at the hub', () => {
    const losAcc = leg('SKO140', 'LOS', 'ACC', '2027-01-15T07:30:00Z', 70);
    const result = buildItineraries([losAcc], buckets(losAcc, { Q: 1 }), {
      ...params,
      destination: 'ACC',
    });
    expect(result.map((r) => r.stops)).toEqual([0]);
  });

  it('marks next-day arrivals (+1) by local date', () => {
    const losDxb = leg('SKO150', 'LOS', 'DXB', '2027-01-15T22:15:00Z', 480); // 23:15 LT → 10:15 LT next day
    const [it] = buildItineraries([losDxb], buckets(losDxb, { K: 1 }), {
      ...params,
      destination: 'DXB',
    });
    expect(it?.arrivalDayOffset).toBe(1);
    expect(it?.segments[0]).toMatchObject({
      departureLocal: '23:15',
      arrivalLocal: '10:15',
      arrivalDate: '2027-01-16',
    });
  });

  it('finds the cheapest bookable fare for the date strip', () => {
    const a = leg('SKO100', 'LOS', 'ABV', '2027-01-15T06:00:00Z', 75);
    const b = leg('SKO102', 'LOS', 'ABV', '2027-01-15T10:30:00Z', 75);
    const result = buildItineraries(
      [a, b],
      [...buckets(a, { K: 1 }), ...buckets(b, { Q: 1 })],
      params,
    );
    expect(cheapestFare(result)).toBe(8_000_000);
    expect(cheapestFare([])).toBeNull();
  });
});
