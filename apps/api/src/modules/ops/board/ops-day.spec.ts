import type { OpsLegView } from '@skyops/domain';
import { alerts, delayMinutes, kpis } from './ops-day.js';

const t = (hhmm: string) => new Date(`2027-01-15T${hhmm}:00Z`);

const view = (id: string, over: Partial<OpsLegView> = {}): OpsLegView => ({
  id,
  flightNo: id,
  serviceDate: '2027-01-15',
  origin: 'LOS',
  destination: 'ABV',
  originTimeZone: 'Africa/Lagos',
  destinationTimeZone: 'Africa/Lagos',
  status: 'SCHEDULED',
  std: '2027-01-15T08:00:00.000Z',
  sta: '2027-01-15T09:15:00.000Z',
  etd: null,
  eta: null,
  atd: null,
  ata: null,
  delayMin: 0,
  tail: '5N-SKC',
  aircraftType: 'B735',
  gate: 'D1',
  seatsTotal: 100,
  booked: 80,
  crewLegality: 'LEGAL',
  crewCount: 6,
  version: 0,
  ...over,
});

describe('delayMinutes', () => {
  it('uses actual, else estimated, departure and never goes negative', () => {
    expect(delayMinutes({ std: t('08:00'), etd: t('08:40'), atd: null })).toBe(
      40,
    );
    expect(
      delayMinutes({ std: t('08:00'), etd: t('08:40'), atd: t('08:20') }),
    ).toBe(20);
    expect(delayMinutes({ std: t('08:00'), etd: null, atd: t('07:55') })).toBe(
      0,
    );
  });
});

describe('kpis', () => {
  it('works out OTP, delays, cancellations, load factor and passengers affected', () => {
    const k = kpis('2027-01-15', [
      view('a', {
        atd: '2027-01-15T08:10:00.000Z',
        delayMin: 10,
        status: 'AIRBORNE',
      }),
      view('b', {
        atd: '2027-01-15T08:45:00.000Z',
        delayMin: 45,
        status: 'DEPARTED',
      }),
      view('c', { status: 'DELAYED', delayMin: 30, booked: 50 }),
      view('d', { status: 'CANCELLED', booked: 40 }),
      view('e'),
    ]);
    expect(k).toEqual({
      date: '2027-01-15',
      flights: 5,
      onTimePct: 50, // a on time (≤15), b late
      departed: 2,
      delayed: 2, // b and c
      cancelled: 1,
      diverted: 0,
      avgDelayMin: 38, // (45 + 30) / 2, rounded
      loadFactorPct: 72.5, // (80 + 80 + 50 + 80) / 400 seats; d does not operate
      passengersAffected: 170, // b 80 + c 50 + d 40
    });
  });

  it('has no OTP before anything leaves, and no load factor with no seats', () => {
    const k = kpis('2027-01-15', []);
    expect(k.onTimePct).toBeNull();
    expect(k.loadFactorPct).toBeNull();
  });
});

describe('alerts', () => {
  it('lists critical problems first, one per kind and flight', () => {
    const a = alerts({
      legs: [
        view('SKO100', { status: 'DELAYED', delayMin: 25 }),
        view('SKO101', { status: 'CANCELLED' }),
        view('SKO102', { crewLegality: 'ILLEGAL' }),
        view('SKO103', { tail: null }),
      ],
      gateIssues: [
        {
          kind: 'OVERLAP',
          legId: 'SKO100',
          otherLegId: 'SKO103',
          message: 'overlap',
        },
        { kind: 'SIZE', legId: 'SKO100', message: 'too big' },
      ],
      noGate: [],
      shortTurns: [{ legId: 'SKO103', groundMin: 20, minMin: 35 }],
    });
    expect(a.map((x) => x.kind)).toEqual([
      'CANCELLED',
      'CREW_ILLEGAL',
      'DELAY',
      'GATE_CONFLICT',
      'NO_AIRCRAFT',
      'TURNAROUND_SHORT',
    ]);
  });

  it('does not flag crew or delays on flights that have already arrived', () => {
    const a = alerts({
      legs: [
        view('x', {
          status: 'ARRIVED',
          delayMin: 40,
          atd: '2027-01-15T08:40:00.000Z',
          ata: '2027-01-15T09:55:00.000Z',
          crewLegality: 'ILLEGAL',
        }),
      ],
      gateIssues: [],
      noGate: [],
      shortTurns: [],
    });
    expect(a).toEqual([]);
  });
});
