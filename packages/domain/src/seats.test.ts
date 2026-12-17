import { describe, expect, it } from 'vitest';
import { Party, SeatHoldRequest, SeatMapLayout, layoutSeatNumbers, seatsNeeded } from './seats.js';

const HOLD_ID = '0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f';

describe('Party', () => {
  it('defaults children and infants to 0', () => {
    expect(Party.parse({ adults: '2' })).toEqual({ adults: 2, children: 0, infants: 0 });
  });

  it('allows one lap infant per adult and no more', () => {
    expect(Party.safeParse({ adults: 2, infants: 2 }).success).toBe(true);
    const r = Party.safeParse({ adults: 1, infants: 2 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['infants']);
  });

  it('needs at least one adult', () => {
    expect(Party.safeParse({ adults: 0, children: 2 }).success).toBe(false);
  });

  it('caps seated passengers at 9', () => {
    expect(Party.safeParse({ adults: 5, children: 4 }).success).toBe(true);
    expect(Party.safeParse({ adults: 5, children: 5 }).success).toBe(false);
  });

  it('gives infants no seat', () => {
    expect(seatsNeeded(Party.parse({ adults: 2, children: 1, infants: 2 }))).toBe(3);
  });
});

describe('SeatHoldRequest', () => {
  const party = { adults: 1, children: 1, infants: 1 };

  it('uppercases seat numbers', () => {
    const r = SeatHoldRequest.parse({ holdId: HOLD_ID, party, seats: ['12a', '12B'] });
    expect(r.seats).toEqual(['12A', '12B']);
  });

  it('needs exactly one seat per adult and child', () => {
    expect(SeatHoldRequest.safeParse({ party, seats: ['12A'] }).success).toBe(false);
    expect(SeatHoldRequest.safeParse({ party, seats: ['12A', '12B', '12C'] }).success).toBe(false);
  });

  it('rejects the same seat twice and malformed seats', () => {
    expect(SeatHoldRequest.safeParse({ party, seats: ['12A', '12a'] }).success).toBe(false);
    expect(SeatHoldRequest.safeParse({ party, seats: ['0A', '12Z'] }).success).toBe(false);
  });
});

describe('layoutSeatNumbers', () => {
  it('lists seats row by row, skipping aisles', () => {
    const layout = SeatMapLayout.parse({ layout: 'AB-CD', rows: 2 });
    expect(layoutSeatNumbers(layout)).toEqual(['1A', '1B', '1C', '1D', '2A', '2B', '2C', '2D']);
  });
});
