import {
  allocateGates,
  gateIssues,
  gateSlots,
  type GateSlot,
  type GateSpec,
} from './gate-plan.js';

const t = (hhmm: string) => new Date(`2027-01-15T${hhmm}:00Z`);
const gate = (
  id: string,
  size: GateSpec['size'] = 'NARROW_BODY',
  isActive = true,
): GateSpec => ({
  id,
  code: id,
  size,
  isActive,
});
const slot = (
  legId: string,
  from: string,
  to: string,
  over: Partial<GateSlot> = {},
): GateSlot => ({
  legId,
  flightNo: legId,
  aircraftType: 'B735',
  from: t(from),
  to: t(to),
  gateId: null,
  locked: false,
  ...over,
});

describe('gateSlots', () => {
  it('starts at the inbound arrival when the aircraft turns here within 3 hours', () => {
    const [s] = gateSlots(
      [
        {
          id: 'out',
          flightNo: 'SKO101',
          aircraftType: 'B735',
          tail: '5N-SKC',
          departure: t('09:00'),
          gateId: null,
          locked: false,
        },
      ],
      [
        { tail: '5N-SKC', arrival: t('08:10') },
        { tail: '5N-SKD', arrival: t('08:30') },
      ],
    );
    expect(s?.from).toEqual(t('08:10'));
    expect(s?.to).toEqual(t('09:00'));
  });

  it('starts 60 minutes before departure with no inbound or a long sit', () => {
    const [s] = gateSlots(
      [
        {
          id: 'out',
          flightNo: 'SKO101',
          aircraftType: 'B735',
          tail: '5N-SKC',
          departure: t('12:00'),
          gateId: null,
          locked: false,
        },
      ],
      [{ tail: '5N-SKC', arrival: t('07:00') }],
    );
    expect(s?.from).toEqual(t('11:00'));
  });
});

describe('gateIssues', () => {
  it('flags two flights on one gate closer than 15 minutes', () => {
    const issues = gateIssues(
      [gate('D1')],
      [
        slot('a', '08:00', '09:00', { gateId: 'D1' }),
        slot('b', '09:10', '10:00', { gateId: 'D1' }),
      ],
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      kind: 'OVERLAP',
      legId: 'b',
      otherLegId: 'a',
    });
  });

  it('accepts exactly the 15-minute buffer', () => {
    expect(
      gateIssues(
        [gate('D1')],
        [
          slot('a', '08:00', '09:00', { gateId: 'D1' }),
          slot('b', '09:15', '10:00', { gateId: 'D1' }),
        ],
      ),
    ).toEqual([]);
  });

  it('flags a wide-body on a narrow-body gate, and closed gates', () => {
    const issues = gateIssues(
      [gate('D1'), gate('D2', 'NARROW_BODY', false)],
      [
        slot('a', '08:00', '09:00', { gateId: 'D1', aircraftType: 'B772' }),
        slot('b', '08:00', '09:00', { gateId: 'D2' }),
      ],
    );
    expect(issues.map((i) => i.kind).sort()).toEqual(['INACTIVE', 'SIZE']);
  });
});

describe('allocateGates', () => {
  it('gives overlapping flights different gates', () => {
    const r = allocateGates(
      [gate('D1'), gate('D2')],
      [slot('a', '08:00', '09:00'), slot('b', '08:30', '09:30')],
    );
    expect(r.changes.get('a')).toBe('D1');
    expect(r.changes.get('b')).toBe('D2');
  });

  it('reuses a gate once the buffer has passed', () => {
    const r = allocateGates(
      [gate('D1')],
      [slot('a', '08:00', '09:00'), slot('b', '09:15', '10:00')],
    );
    expect([...r.changes.values()]).toEqual(['D1', 'D1']);
    expect(r.unassigned).toEqual([]);
  });

  it('keeps wide-body gates for wide-bodies and narrow-bodies on narrow gates first', () => {
    const r = allocateGates(
      [gate('I1', 'WIDE_BODY'), gate('D1')],
      [
        slot('nb', '08:00', '09:00'),
        slot('wb', '08:00', '09:00', { aircraftType: 'B772' }),
      ],
    );
    expect(r.changes.get('nb')).toBe('D1');
    expect(r.changes.get('wb')).toBe('I1');
  });

  it('leaves a leg unassigned rather than double-booking', () => {
    const r = allocateGates(
      [gate('D1')],
      [slot('a', '08:00', '09:00'), slot('b', '08:30', '09:30')],
    );
    expect(r.unassigned).toEqual(['b']);
  });

  it('keeps a working current gate and never moves a flight that has left', () => {
    const r = allocateGates(
      [gate('D1'), gate('D2')],
      [
        slot('gone', '08:00', '09:00', { gateId: 'D2', locked: true }),
        slot('kept', '10:00', '11:00', { gateId: 'D2' }),
        slot('moved', '08:30', '09:30', { gateId: 'D2' }),
      ],
    );
    expect(r.changes.has('gone')).toBe(false);
    expect(r.changes.has('kept')).toBe(false);
    expect(r.changes.get('moved')).toBe('D1');
  });

  it('skips closed gates', () => {
    const r = allocateGates(
      [gate('D1', 'NARROW_BODY', false), gate('D2')],
      [slot('a', '08:00', '09:00')],
    );
    expect(r.changes.get('a')).toBe('D2');
  });
});
