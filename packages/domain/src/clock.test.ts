import { describe, expect, it } from 'vitest';
import { ClockChange, SwitchableClock } from './clock.js';

/** A fake wall clock the test moves by hand. */
function fakeWall(startIso: string) {
  let t = new Date(startIso).getTime();
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}
const MIN = 60_000;

describe('SwitchableClock', () => {
  it('live follows the wall clock', () => {
    const wall = fakeWall('2026-12-17T20:00:00Z');
    const clock = new SwitchableClock({ mode: 'live' }, wall.now);
    wall.advance(5 * MIN);
    expect(clock.state()).toEqual({ now: '2026-12-17T20:05:00.000Z', mode: 'live', speed: 1 });
  });

  it('60x makes a real minute an hour, and a speed change keeps the current time', () => {
    const wall = fakeWall('2026-12-17T20:00:00Z');
    const clock = new SwitchableClock(
      { mode: 'sim', start: new Date('2027-01-15T05:00:00Z'), speed: 1 },
      wall.now,
    );
    clock.apply({ speed: 60 });
    wall.advance(MIN);
    expect(clock.now().toISOString()).toBe('2027-01-15T06:00:00.000Z');
    clock.apply({ speed: 10 });
    wall.advance(MIN);
    expect(clock.now().toISOString()).toBe('2027-01-15T06:10:00.000Z');
  });

  it('jumps to a time and keeps running from there', () => {
    const wall = fakeWall('2026-12-17T20:00:00Z');
    const clock = new SwitchableClock({ mode: 'live' }, wall.now);
    expect(clock.apply({ jumpTo: '2027-01-15T13:35:00Z', speed: 10 })).toEqual({
      now: '2027-01-15T13:35:00.000Z',
      mode: 'sim',
      speed: 10,
    });
    wall.advance(3 * MIN);
    expect(clock.now().toISOString()).toBe('2027-01-15T14:05:00.000Z');
  });

  it('switching to sim starts from now, and back to live returns to the wall clock', () => {
    const wall = fakeWall('2026-12-17T20:00:00Z');
    const clock = new SwitchableClock({ mode: 'live' }, wall.now);
    clock.apply({ mode: 'sim' });
    expect(clock.state()).toMatchObject({ mode: 'sim', now: '2026-12-17T20:00:00.000Z', speed: 1 });
    clock.apply({ jumpTo: '2027-03-01T00:00:00Z' });
    clock.apply({ mode: 'live' });
    expect(clock.state()).toEqual({ now: '2026-12-17T20:00:00.000Z', mode: 'live', speed: 1 });
  });
});

describe('ClockChange', () => {
  it.each([
    [{ speed: 10 }, true],
    [{ mode: 'live' }, true],
    [{ jumpTo: '2027-01-15T14:35:00+01:00' }, true],
    [{}, false],
    [{ speed: 5 }, false],
    [{ mode: 'live', speed: 60 }, false],
    [{ jumpTo: 'tomorrow' }, false],
  ])('%j valid: %s', (input, ok) => {
    expect(ClockChange.safeParse(input).success).toBe(ok);
  });
});
