import { describe, expect, it } from 'vitest';
import { bookingMachine } from './statuses.js';
import {
  CreateBookingRequest,
  LOCATOR_ALPHABET,
  Locator,
  generateLocator,
  infantFare,
  partyOf,
} from './booking.js';

const LEG = '0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f';
const HOLD = '1c8e4d2f-6b40-4a3e-8c1b-5e0a1b2c3d4e';
const adult = (firstName = 'Ada') => ({ type: 'ADT' as const, firstName, lastName: 'Obi' });

const request = (passengers: unknown[]) => ({
  legIds: [LEG],
  holdId: HOLD,
  contact: { email: 'Ada@Example.com' },
  passengers,
});

describe('record locator', () => {
  it('uses 6 characters from an alphabet without look-alikes', () => {
    expect(LOCATOR_ALPHABET).not.toMatch(/[01OIL]/);
    let i = 0;
    const locator = generateLocator(() => i++ % LOCATOR_ALPHABET.length);
    expect(locator).toBe('ABCDEF');
    expect(Locator.parse(' k7xq2m ')).toBe('K7XQ2M');
    expect(Locator.safeParse('K7XQ1M').success).toBe(false);
    expect(Locator.safeParse('K7XQ2MX').success).toBe(false);
  });
});

describe('CreateBookingRequest', () => {
  it('accepts adults, a child and a lap infant', () => {
    const r = CreateBookingRequest.parse(
      request([
        adult(),
        adult('Chidi'),
        { type: 'CHD', firstName: 'Tobi', lastName: 'Obi' },
        { type: 'INF', firstName: 'Zara', lastName: 'Obi', infantOf: 0 },
      ]),
    );
    expect(r.contact.email).toBe('ada@example.com');
    expect(partyOf(r.passengers)).toEqual({ adults: 2, children: 1, infants: 1 });
  });

  it('needs an adult lap for each infant, one infant per adult', () => {
    const noLap = CreateBookingRequest.safeParse(
      request([adult(), { type: 'INF', firstName: 'Zara', lastName: 'Obi' }]),
    );
    expect(noLap.success).toBe(false);
    const twoOnOne = CreateBookingRequest.safeParse(
      request([
        adult(),
        adult('Chidi'),
        { type: 'INF', firstName: 'Zara', lastName: 'Obi', infantOf: 0 },
        { type: 'INF', firstName: 'Kemi', lastName: 'Obi', infantOf: 0 },
      ]),
    );
    expect(twoOnOne.success).toBe(false);
    const onChild = CreateBookingRequest.safeParse(
      request([
        adult(),
        { type: 'CHD', firstName: 'Tobi', lastName: 'Obi' },
        { type: 'INF', firstName: 'Zara', lastName: 'Obi', infantOf: 1 },
      ]),
    );
    expect(onChild.success).toBe(false);
  });

  it('needs at least one adult and real names', () => {
    expect(
      CreateBookingRequest.safeParse(request([{ type: 'CHD', firstName: 'T', lastName: 'O' }]))
        .success,
    ).toBe(false);
    expect(
      CreateBookingRequest.safeParse(request([{ ...adult(), lastName: '<script>' }])).success,
    ).toBe(false);
  });
});

describe('fares and lifecycle', () => {
  it('charges a lap infant 10% of the adult fare, in whole naira', () => {
    expect(infantFare(10_400_000)).toBe(1_040_000);
    expect(infantFare(12_345)).toBe(1_200);
  });

  it('only lets a HELD booking be confirmed or expire', () => {
    expect(bookingMachine.canTransition('HELD', 'CONFIRMED')).toBe(true);
    expect(bookingMachine.canTransition('HELD', 'EXPIRED')).toBe(true);
    expect(bookingMachine.canTransition('EXPIRED', 'CONFIRMED')).toBe(false);
    expect(() => bookingMachine.assertTransition('CANCELLED', 'TICKETED')).toThrow(
      'Booking: cannot go from CANCELLED to TICKETED',
    );
  });
});
