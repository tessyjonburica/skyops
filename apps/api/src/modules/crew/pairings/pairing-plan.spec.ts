import type { LegSummary } from '../../schedule/index.js';
import { planPairings } from './pairing-plan.js';

const leg = (
  flightNo: string,
  origin: string,
  destination: string,
  std: string,
  sta: string,
  status: LegSummary['status'] = 'SCHEDULED',
): LegSummary => ({
  id: `${flightNo}-${std}`,
  flightNo,
  serviceDate: std.slice(0, 10),
  origin,
  destination,
  originCountry: 'NG',
  destinationCountry: 'NG',
  originTimeZone: 'Africa/Lagos',
  destinationTimeZone: 'Africa/Lagos',
  originCity: origin,
  destinationCity: destination,
  std: new Date(std),
  sta: new Date(sta),
  etd: null,
  eta: null,
  atd: null,
  ata: null,
  status,
  gate: null,
  aircraftType: 'B735',
  seatsTotal: 120,
});

describe('planPairings', () => {
  const day = [
    leg('SKO100', 'LOS', 'ABV', '2027-01-15T06:00:00Z', '2027-01-15T07:15:00Z'),
    leg('SKO101', 'ABV', 'LOS', '2027-01-15T08:15:00Z', '2027-01-15T09:30:00Z'),
    leg('SKO102', 'LOS', 'ABV', '2027-01-15T10:30:00Z', '2027-01-15T11:45:00Z'),
    leg('SKO103', 'ABV', 'LOS', '2027-01-15T13:00:00Z', '2027-01-15T14:15:00Z'),
  ];

  it('chains a template into a pairing that starts and ends at base', () => {
    const [p] = planPairings(day);
    expect(p?.code).toBe('SKO100-20270115');
    expect(p?.base).toBe('LOS');
    expect(p?.legIds).toHaveLength(4);
    expect(p?.startAt.toISOString()).toBe('2027-01-15T05:00:00.000Z'); // report 60 min before
    expect(p?.endAt.toISOString()).toBe('2027-01-15T14:45:00.000Z'); // release 30 min after
  });

  it('leaves out a pairing with a cancelled leg', () => {
    const cancelled = day.map((l, i) =>
      i === 2 ? { ...l, status: 'CANCELLED' as const } : l,
    );
    expect(
      planPairings(cancelled).find((p) => p.code === 'SKO100-20270115'),
    ).toBeUndefined();
  });

  it('waits for a layover of at least 12 hours at an outstation', () => {
    const plans = planPairings([
      leg(
        'SKO150',
        'LOS',
        'DXB',
        '2027-01-17T22:15:00Z',
        '2027-01-18T06:15:00Z',
      ),
      leg(
        'SKO151',
        'DXB',
        'LOS',
        '2027-01-17T23:30:00Z',
        '2027-01-18T07:30:00Z',
      ), // before arrival
      leg(
        'SKO151',
        'DXB',
        'LOS',
        '2027-01-18T15:15:00Z',
        '2027-01-18T23:15:00Z',
      ), // 9h on the ground: neither a quick turn nor a rest
      leg(
        'SKO151',
        'DXB',
        'LOS',
        '2027-01-19T23:30:00Z',
        '2027-01-20T07:30:00Z',
      ), // 41h layover
    ]);
    expect(
      plans.find((p) => p.code === 'SKO150-20270117')?.endAt.toISOString(),
    ).toBe('2027-01-20T08:00:00.000Z');
  });
});
