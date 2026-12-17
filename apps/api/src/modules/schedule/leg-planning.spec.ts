import { planLegs, type ScheduleLine } from './leg-planning.js';

const line = (over: Partial<ScheduleLine> = {}): ScheduleLine => ({
  flightNo: 'SKO100',
  daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
  departureLocal: '07:00',
  validFrom: '2026-10-25',
  validTo: '2027-10-30',
  route: {
    id: 'route-los-abv',
    blockMinutes: 75,
    originTimeZone: 'Africa/Lagos',
  },
  ...over,
});

describe('planLegs', () => {
  it('creates one leg per operating day with UTC times from the origin time zone', () => {
    const legs = planLegs([line()], '2027-01-15', 3);
    expect(legs.map((l) => l.serviceDate)).toEqual([
      '2027-01-15',
      '2027-01-16',
      '2027-01-17',
    ]);
    expect(legs[0]?.std.toISOString()).toBe('2027-01-15T06:00:00.000Z'); // 07:00 LT, UTC+1
    expect(legs[0]?.sta.toISOString()).toBe('2027-01-15T07:15:00.000Z'); // + 75 min block
  });

  it('honours days of week (2027-01-15 is a Friday)', () => {
    const legs = planLegs([line({ daysOfWeek: [1, 3, 5] })], '2027-01-15', 7);
    expect(legs.map((l) => l.serviceDate)).toEqual([
      '2027-01-15',
      '2027-01-18',
      '2027-01-20',
    ]);
  });

  it('honours validity dates, inclusive', () => {
    const legs = planLegs(
      [line({ validFrom: '2027-01-16', validTo: '2027-01-17' })],
      '2027-01-15',
      5,
    );
    expect(legs.map((l) => l.serviceDate)).toEqual([
      '2027-01-16',
      '2027-01-17',
    ]);
  });

  it('keeps the service date local when the UTC departure falls on the previous day', () => {
    const dxb = line({
      flightNo: 'SKO151',
      departureLocal: '03:30',
      route: {
        id: 'route-dxb-los',
        blockMinutes: 480,
        originTimeZone: 'Asia/Dubai',
      },
    });
    const [leg] = planLegs([dxb], '2027-01-15', 1);
    expect(leg?.serviceDate).toBe('2027-01-15');
    expect(leg?.std.toISOString()).toBe('2027-01-14T23:30:00.000Z');
  });

  it('sorts by departure time, so output is deterministic', () => {
    const legs = planLegs(
      [
        line({ flightNo: 'SKO104', departureLocal: '17:00' }),
        line({ flightNo: 'SKO102', departureLocal: '11:30' }),
      ],
      '2027-01-15',
      1,
    );
    expect(legs.map((l) => l.flightNo)).toEqual(['SKO102', 'SKO104']);
  });
});
