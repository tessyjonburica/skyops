import { describe, expect, it } from 'vitest';
import {
  IdempotencyKey,
  PayRequest,
  TEST_CARDS,
  generateTicketNumber,
  luhnValid,
  simulateCharge,
} from './payment.js';

const card = (number: string, expiry = '12/30') =>
  PayRequest.parse({ lastName: 'Obi', card: { number, expiry, holder: 'Ada Obi' } }).card;
const today = { year: 2027, month: 1 };

describe('simulated payments', () => {
  it('checks the Luhn digit and strips spaces', () => {
    expect(luhnValid(TEST_CARDS.approve)).toBe(true);
    expect(card('4242 4242 4242 4242').number).toBe(TEST_CARDS.approve);
    expect(
      PayRequest.safeParse({
        lastName: 'Obi',
        card: { number: '4242424242424241', expiry: '12/30', holder: 'A' },
      }).success,
    ).toBe(false);
  });

  it('approves good cards and declines the magic and expired ones', () => {
    expect(simulateCharge(card(TEST_CARDS.approve), today)).toEqual({ approved: true });
    expect(simulateCharge(card(TEST_CARDS.decline), today)).toMatchObject({ approved: false });
    expect(simulateCharge(card(TEST_CARDS.insufficientFunds), today)).toMatchObject({
      approved: false,
      reason: 'Insufficient funds on the card.',
    });
    expect(simulateCharge(card(TEST_CARDS.approve, '12/26'), today)).toMatchObject({
      approved: false,
      reason: 'The card has expired.',
    });
    expect(simulateCharge(card(TEST_CARDS.approve, '01/27'), today)).toEqual({ approved: true });
  });

  it('validates idempotency keys and makes 13-digit tickets', () => {
    expect(IdempotencyKey.safeParse('short').success).toBe(false);
    expect(IdempotencyKey.safeParse('0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f').success).toBe(true);
    const ticket = generateTicketNumber(() => 7);
    expect(ticket).toBe('9997777777777');
  });
});
