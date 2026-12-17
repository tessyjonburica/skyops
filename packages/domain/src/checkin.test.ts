import { describe, expect, it } from 'vitest';
import {
  boardingGroup,
  boardingPassPayload,
  checkInState,
  checkInWindow,
  julianDay,
} from './checkin.js';

const std = new Date('2027-01-15T09:00:00Z');
const at = (iso: string) => new Date(iso);

describe('check-in window', () => {
  const window = checkInWindow(std);

  it('opens 24 h and closes 1 h before departure', () => {
    expect(window.opensAt.toISOString()).toBe('2027-01-14T09:00:00.000Z');
    expect(window.closesAt.toISOString()).toBe('2027-01-15T08:00:00.000Z');
  });

  it.each([
    ['2027-01-14T08:59:59Z', 'NOT_OPEN'],
    ['2027-01-14T09:00:00Z', 'OPEN'],
    ['2027-01-15T07:59:59Z', 'OPEN'],
    ['2027-01-15T08:00:00Z', 'CLOSED'],
    ['2027-01-15T10:00:00Z', 'CLOSED'],
  ] as const)('at %s it is %s', (now, state) => {
    expect(checkInState(at(now), window)).toBe(state);
  });

  it('a delay keeps it open longer, but an early estimate never closes it early', () => {
    const delayed = checkInWindow(std, at('2027-01-15T11:00:00Z'));
    expect(delayed.opensAt).toEqual(window.opensAt);
    expect(delayed.closesAt.toISOString()).toBe('2027-01-15T10:00:00.000Z');
    const early = checkInWindow(std, at('2027-01-15T08:30:00Z'));
    expect(early.closesAt).toEqual(window.closesAt);
  });
});

describe('boarding pass', () => {
  it('groups by fare class, flexible first', () => {
    expect(['Y', 'M', 'K', 'Q'].map((c) => boardingGroup(c as 'Y'))).toEqual([1, 2, 3, 4]);
  });

  it('counts Julian days', () => {
    expect(julianDay('2027-01-01')).toBe(1);
    expect(julianDay('2027-12-31')).toBe(365);
    expect(julianDay('2028-12-31')).toBe(366);
  });

  it('lays out a 60-character BCBP-style payload', () => {
    const payload = boardingPassPayload({
      lastName: 'Obi',
      firstName: 'Adaéze',
      locator: 'K48UFQ',
      origin: 'LOS',
      destination: 'ABV',
      flightNo: 'SKO100',
      serviceDate: '2027-01-15',
      seatNo: '2D',
      sequence: 7,
    });
    expect(payload).toBe('M1OBI/ADAEZE          EK48UFQ LOSABVSKO0100 015Y002D0007 100');
    expect(payload).toHaveLength(60);
  });

  it('cuts long names to 20 characters and prints INF for a lap infant', () => {
    const payload = boardingPassPayload({
      lastName: 'Oluwaseun-Adebayo',
      firstName: 'Temitope',
      locator: 'K48UFQ',
      origin: 'LOS',
      destination: 'ABV',
      flightNo: 'SKO100',
      serviceDate: '2027-01-15',
      seatNo: null,
      sequence: 12,
    });
    expect(payload.slice(2, 22)).toBe('OLUWASEUNADEBAYO/TEM');
    expect(payload.slice(48, 52)).toBe('INF ');
    expect(payload).toHaveLength(60);
  });
});
