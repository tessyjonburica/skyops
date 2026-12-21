import {
  propagateDelays,
  taskWindows,
  turnsOf,
  type RotationLegTimes,
} from './turnaround-plan.js';

const t = (hhmm: string) => new Date(`2027-01-15T${hhmm}:00Z`);
const hhmm = (d: Date | undefined) => d?.toISOString().slice(11, 16);

const leg = (
  id: string,
  origin: string,
  destination: string,
  std: string,
  sta: string,
  over: Partial<RotationLegTimes> = {},
): RotationLegTimes => ({
  id,
  flightNo: id,
  origin,
  destination,
  status: 'SCHEDULED',
  std: t(std),
  sta: t(sta),
  etd: null,
  eta: null,
  atd: null,
  ata: null,
  ...over,
});

describe('taskWindows', () => {
  it('splits a 40-minute turn into tasks, boarding ending at departure', () => {
    const w = taskWindows(t('08:00'), t('08:40'), 40);
    const byTask = Object.fromEntries(
      w.map((x) => [x.task, [hhmm(x.start), hhmm(x.end)]]),
    );
    expect(byTask).toEqual({
      DEBOARD: ['08:00', '08:08'],
      CLEAN: ['08:08', '08:20'],
      CATER: ['08:08', '08:18'],
      FUEL: ['08:10', '08:22'],
      BOARD: ['08:22', '08:40'],
    });
  });

  it('with spare ground time, boarding still ends at departure', () => {
    const board = taskWindows(t('08:00'), t('09:30'), 40).find(
      (x) => x.task === 'BOARD',
    );
    expect([hhmm(board?.start), hhmm(board?.end)]).toEqual(['09:12', '09:30']);
  });

  it('a short turn pushes boarding past departure (an overrun)', () => {
    const board = taskWindows(t('08:00'), t('08:30'), 40).find(
      (x) => x.task === 'BOARD',
    );
    expect(hhmm(board?.end)).toBe('08:40');
  });

  it('the first flight of the day has no deboarding', () => {
    expect(taskWindows(null, t('07:00'), 40).map((x) => x.task)).not.toContain(
      'DEBOARD',
    );
  });
});

describe('propagateDelays', () => {
  const rotation = () => [
    leg('SKO100', 'LOS', 'ABV', '06:00', '07:15'),
    leg('SKO101', 'ABV', 'LOS', '08:15', '09:30'),
    leg('SKO102', 'LOS', 'ABV', '10:30', '11:45'),
    leg('SKO103', 'ABV', 'LOS', '13:00', '14:15'),
  ];

  it('does nothing when every turn has the minimum', () => {
    expect(propagateDelays(rotation(), 35)).toEqual([]);
  });

  it('a late inbound pushes the next departure to arrival + minimum turnaround', () => {
    const legs = rotation();
    legs[0] = {
      ...legs[0]!,
      status: 'AIRBORNE',
      etd: t('07:00'),
      eta: t('08:15'),
    };
    const k = propagateDelays(legs, 35);
    expect(k[0]).toMatchObject({
      legId: 'SKO101',
      minutes: 35,
      inboundFlightNo: 'SKO100',
    });
    expect(hhmm(k[0]?.etd)).toBe('08:50');
    expect(hhmm(k[0]?.eta)).toBe('10:05');
  });

  it('ripples down the tail until slack absorbs it', () => {
    const legs = rotation();
    legs[0] = { ...legs[0]!, etd: t('08:00'), eta: t('09:15') };
    const k = propagateDelays(legs, 35);
    // 09:15 + 35 = 09:50 → arrives 11:05; +35 = 11:40 → arrives 12:55; +35 = 13:30.
    expect(k.map((x) => [x.legId, hhmm(x.etd)])).toEqual([
      ['SKO101', '09:50'],
      ['SKO102', '11:40'],
      ['SKO103', '13:30'],
    ]);
  });

  it('only moves estimates later, never earlier', () => {
    const legs = rotation();
    legs[1] = {
      ...legs[1]!,
      status: 'DELAYED',
      etd: t('10:00'),
      eta: t('11:15'),
    };
    const k = propagateDelays(legs, 35);
    // SKO101's own (manual) delay stands, and it knocks on down the rotation.
    expect(k.map((x) => [x.legId, hhmm(x.etd)])).toEqual([
      ['SKO102', '11:50'],
      ['SKO103', '13:40'],
    ]);
  });

  it('leaves legs that have already left alone, and skips cancelled ones', () => {
    const legs = rotation();
    legs[0] = { ...legs[0]!, status: 'ARRIVED', ata: t('09:00') };
    legs[1] = { ...legs[1]!, status: 'DEPARTED', atd: t('08:20') };
    legs[2] = { ...legs[2]!, status: 'CANCELLED' };
    expect(propagateDelays(legs, 35)).toEqual([]);
  });
});

describe('turnsOf', () => {
  it('pairs each departure with the inbound that brought the aircraft', () => {
    const turns = turnsOf([
      leg('SKO100', 'LOS', 'ABV', '06:00', '07:15'),
      leg('SKO101', 'ABV', 'LOS', '08:15', '09:30'),
    ]);
    expect(turns.map((x) => [x.outbound.id, x.inbound?.id ?? null])).toEqual([
      ['SKO100', null],
      ['SKO101', 'SKO100'],
    ]);
  });
});
