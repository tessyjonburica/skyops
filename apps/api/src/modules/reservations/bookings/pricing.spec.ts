import type { LegSummary } from '../../schedule/index.js';
import type { BucketAvailability } from '../fares/fare-buckets.js';
import { quoteTrip, SoldOutError } from './pricing.js';

const leg = (id: string, flightNo: string): LegSummary => ({
  id,
  flightNo,
  serviceDate: '2027-01-15',
  origin: 'LOS',
  destination: 'ABV',
  originCountry: 'NG',
  destinationCountry: 'NG',
  originTimeZone: 'Africa/Lagos',
  destinationTimeZone: 'Africa/Lagos',
  std: new Date('2027-01-15T06:00:00Z'),
  sta: new Date('2027-01-15T07:15:00Z'),
  originCity: 'Lagos',
  destinationCity: 'Abuja',
  etd: null,
  eta: null,
  atd: null,
  ata: null,
  gate: null,
  status: 'SCHEDULED',
  aircraftType: 'B735',
  seatsTotal: 120,
});

const bucket = (
  legId: string,
  code: string,
  priceMinor: number,
  available: number,
) =>
  ({
    legId,
    code,
    priceMinor,
    currency: 'NGN',
    available,
    refundable: code === 'Y',
    changeFeeMinor: 2_500_000,
    baggageKg: 23,
  }) satisfies BucketAvailability;

describe('quoteTrip', () => {
  const a = leg('00000000-0000-4000-8000-000000000001', 'SKO100');
  const b = leg('00000000-0000-4000-8000-000000000002', 'SKO101');

  it('takes the cheapest class with room for every seated passenger, on each leg', () => {
    const q = quoteTrip(
      [a, b],
      [
        bucket(a.id, 'Q', 8_000_000, 1),
        bucket(a.id, 'K', 10_000_000, 5),
        bucket(b.id, 'Q', 8_000_000, 9),
      ],
      { adults: 1, children: 1, infants: 1 },
    );
    expect(q.legs.map((l) => l.rules.fareClass)).toEqual(['K', 'Q']);
    // 2 seats × (100k + 80k) + infant 10% × (100k + 80k)
    expect(q.totalMinor).toBe(2 * 18_000_000 + 1_800_000);
  });

  it('says which flight is sold out', () => {
    expect(() =>
      quoteTrip([a], [bucket(a.id, 'Q', 8_000_000, 1)], {
        adults: 2,
        children: 0,
        infants: 0,
      }),
    ).toThrow(SoldOutError);
  });
});
