import { describe, expect, it } from 'vitest';
import {
  IllegalTransitionError,
  RecordLocator,
  SimulationClock,
  TailNumber,
  bookingMachine,
  generateRecordLocator,
  legMachine,
} from './index.js';

describe('flight leg state machine', () => {
  it('allows the normal day of operations', () => {
    expect(legMachine.canTransition('SCHEDULED', 'BOARDING')).toBe(true);
    expect(legMachine.canTransition('AIRBORNE', 'LANDED')).toBe(true);
  });

  it('rejects impossible jumps', () => {
    expect(legMachine.canTransition('ARRIVED', 'BOARDING')).toBe(false);
    expect(() => legMachine.assertTransition('CANCELLED', 'DEPARTED')).toThrow(
      IllegalTransitionError,
    );
  });
});

describe('booking state machine', () => {
  it('lets a disrupted booking be rebooked or refunded', () => {
    expect(bookingMachine.next('DISRUPTED')).toEqual(['TICKETED', 'CANCELLED', 'REFUNDED']);
  });
});

describe('codes', () => {
  it('generates valid record locators', () => {
    for (let i = 0; i < 50; i++) {
      expect(RecordLocator.safeParse(generateRecordLocator()).success).toBe(true);
    }
  });

  it('validates Nigerian tail numbers', () => {
    expect(TailNumber.safeParse('5N-ABC').success).toBe(true);
    expect(TailNumber.safeParse('5nabc').success).toBe(false);
  });
});

describe('SimulationClock', () => {
  it('runs faster than real time and can jump', () => {
    let real = 0;
    const clock = new SimulationClock(new Date('2027-01-15T05:00:00Z'), 60, () => real);
    real = 60_000; // one real minute
    expect(clock.now().toISOString()).toBe('2027-01-15T06:00:00.000Z');

    clock.setSpeed(1);
    real += 60_000;
    expect(clock.now().toISOString()).toBe('2027-01-15T06:01:00.000Z');

    clock.jumpTo(new Date('2027-01-15T12:00:00Z'));
    expect(clock.now().toISOString()).toBe('2027-01-15T12:00:00.000Z');
  });
});
