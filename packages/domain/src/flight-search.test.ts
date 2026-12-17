import { describe, expect, it } from 'vitest';
import { FlightSearchQuery } from './flight-search.js';

describe('FlightSearchQuery', () => {
  it('uppercases airport codes and defaults pax to 1', () => {
    const q = FlightSearchQuery.parse({ from: 'los', to: 'abv', date: '2027-01-15' });
    expect(q).toEqual({ from: 'LOS', to: 'ABV', date: '2027-01-15', pax: 1 });
  });

  it('coerces pax from the query string and caps it at 9', () => {
    expect(
      FlightSearchQuery.parse({ from: 'LOS', to: 'ABV', date: '2027-01-15', pax: '3' }).pax,
    ).toBe(3);
    expect(
      FlightSearchQuery.safeParse({ from: 'LOS', to: 'ABV', date: '2027-01-15', pax: '10' })
        .success,
    ).toBe(false);
  });

  it('rejects the same origin and destination', () => {
    expect(
      FlightSearchQuery.safeParse({ from: 'LOS', to: 'LOS', date: '2027-01-15' }).success,
    ).toBe(false);
  });

  it('rejects a return before the departure and impossible dates', () => {
    expect(
      FlightSearchQuery.safeParse({
        from: 'LOS',
        to: 'ABV',
        date: '2027-01-15',
        returnDate: '2027-01-14',
      }).success,
    ).toBe(false);
    expect(
      FlightSearchQuery.safeParse({ from: 'LOS', to: 'ABV', date: '2027-13-40' }).success,
    ).toBe(false);
  });
});
