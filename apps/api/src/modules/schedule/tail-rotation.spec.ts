import {
  aircraftTypes,
  airports,
  fleet,
  routes,
  schedule,
} from './demo-network.js';
import { plannedAircraftType } from './gauge.js';
import { planLegs, type ScheduleLine } from './leg-planning.js';
import { assignTails, type RotationLeg } from './tail-rotation.js';

const at = (iso: string) => new Date(iso);
const turn = new Map([
  ['B738', 40],
  ['B735', 35],
]);

const leg = (
  over: Partial<RotationLeg> & Pick<RotationLeg, 'id'>,
): RotationLeg => ({
  origin: 'LOS',
  destination: 'ABV',
  aircraftType: 'B735',
  departure: at('2027-01-15T06:00:00Z'),
  arrival: at('2027-01-15T07:15:00Z'),
  tail: null,
  ...over,
});

describe('assignTails', () => {
  it('chains an out-and-back on one aircraft when the turnaround fits', () => {
    const r = assignTails(
      [{ tail: '5N-SKC', typeCode: 'B735', home: 'LOS' }],
      [
        leg({ id: 'out' }),
        leg({
          id: 'back',
          origin: 'ABV',
          destination: 'LOS',
          departure: at('2027-01-15T08:15:00Z'),
          arrival: at('2027-01-15T09:30:00Z'),
        }),
      ],
      turn,
    );
    expect(r.assigned.get('out')).toBe('5N-SKC');
    expect(r.assigned.get('back')).toBe('5N-SKC');
    expect(r.unassigned).toEqual([]);
  });

  it('never departs before arrival plus the minimum turnaround', () => {
    const r = assignTails(
      [{ tail: '5N-SKC', typeCode: 'B735', home: 'LOS' }],
      [
        leg({ id: 'out' }),
        // 07:15 arrival + 35 min = 07:50; leaving at 07:45 is too tight.
        leg({
          id: 'back',
          origin: 'ABV',
          destination: 'LOS',
          departure: at('2027-01-15T07:45:00Z'),
          arrival: at('2027-01-15T09:00:00Z'),
        }),
      ],
      turn,
    );
    expect(r.unassigned).toEqual(['back']);
  });

  it('ferries an aircraft idle elsewhere for 12 hours, and says so', () => {
    const r = assignTails(
      [{ tail: '5N-SKH', typeCode: 'B735', home: 'ABV' }],
      [leg({ id: 'x' })],
      turn,
    );
    expect(r.assigned.get('x')).toBe('5N-SKH');
    expect(r.ferried).toEqual(['x']);
  });

  it('only uses aircraft of the planned type', () => {
    const r = assignTails(
      [{ tail: '5N-SKA', typeCode: 'B738', home: 'LOS' }],
      [leg({ id: 'x' })],
      turn,
    );
    expect(r.unassigned).toEqual(['x']);
  });

  it('does not ferry an aircraft that was busy recently', () => {
    const r = assignTails(
      [{ tail: '5N-SKH', typeCode: 'B735', home: 'ABV' }],
      [
        leg({
          id: 'in',
          origin: 'LOS',
          destination: 'ABV',
          departure: at('2027-01-14T20:00:00Z'),
          arrival: at('2027-01-14T21:15:00Z'),
          tail: '5N-SKH',
        }),
        leg({ id: 'x', departure: at('2027-01-15T06:00:00Z') }),
      ],
      turn,
    );
    expect(r.unassigned).toEqual(['x']);
  });

  it('keeps tails already set and moves that aircraft along', () => {
    const r = assignTails(
      [
        { tail: '5N-SKC', typeCode: 'B735', home: 'LOS' },
        { tail: '5N-SKD', typeCode: 'B735', home: 'LOS' },
      ],
      [
        leg({ id: 'out', tail: '5N-SKD' }),
        leg({
          id: 'back',
          origin: 'ABV',
          destination: 'LOS',
          departure: at('2027-01-15T08:15:00Z'),
          arrival: at('2027-01-15T09:30:00Z'),
        }),
      ],
      turn,
    );
    expect(r.assigned.has('out')).toBe(false);
    expect(r.assigned.get('back')).toBe('5N-SKD');
  });

  it('a cancelled leg does not move its aircraft', () => {
    const r = assignTails(
      [{ tail: '5N-SKC', typeCode: 'B735', home: 'LOS' }],
      [
        leg({ id: 'out', tail: '5N-SKC', cancelled: true }),
        leg({ id: 'next', departure: at('2027-01-15T06:30:00Z') }),
      ],
      turn,
    );
    expect(r.assigned.get('next')).toBe('5N-SKC');
  });

  // The daily reset plans the next 30 days from scratch, so every start day has to work.
  it.each([
    '2027-01-11',
    '2027-01-12',
    '2027-01-13',
    '2027-01-14',
    '2027-01-15',
    '2027-01-16',
    '2027-01-17',
  ])(
    'covers 30 days of the demo schedule from %s with the demo fleet',
    (start) => {
      const country = new Map(airports.map((a) => [a.iata, a]));
      const lines: ScheduleLine[] = schedule.map(
        ([flightNo, from, to, dep, days]) => {
          const block = routes.find(
            ([a, b]) => (a === from && b === to) || (a === to && b === from),
          )?.[2];
          if (!block) throw new Error(`No route ${from}-${to}`);
          return {
            flightNo,
            daysOfWeek: days,
            departureLocal: dep,
            validFrom: '2026-10-25',
            validTo: '2027-10-30',
            route: {
              id: `${from}-${to}`,
              blockMinutes: block,
              originTimeZone: country.get(from)?.timeZone ?? 'UTC',
            },
          };
        },
      );
      const legs: RotationLeg[] = planLegs(lines, start, 30).map((l) => {
        const [origin = '', destination = ''] = l.routeId.split('-');
        return {
          id: `${l.flightNo}-${l.serviceDate}`,
          origin,
          destination,
          aircraftType: plannedAircraftType({
            originCountry: country.get(origin)?.country ?? '',
            destinationCountry: country.get(destination)?.country ?? '',
            blockMinutes: l.sta.getTime() / 60_000 - l.std.getTime() / 60_000,
          }),
          departure: l.std,
          arrival: l.sta,
          tail: null,
        };
      });
      const r = assignTails(
        fleet,
        legs,
        new Map(aircraftTypes.map((t) => [t.code, t.minTurnaroundMin])),
      );
      expect(r.unassigned).toEqual([]);
      expect(r.assigned.size).toBe(legs.length);
      // Only the first week needs an empty positioning flight; after that the rotations close.
      const firstWeekEnd = new Date(Date.parse(start) + 7 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      expect(r.ferried.every((id) => id.slice(-10) < firstWeekEnd)).toBe(true);
    },
  );
});
