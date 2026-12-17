import { z } from 'zod';
import { CurrencyCode } from './codes.js';

/**
 * Simulated card payments. Nothing is charged and card numbers are never stored: the API keeps
 * the last 4 digits only. These published-style test numbers drive the outcome.
 */
export const TEST_CARDS = {
  approve: '4242424242424242',
  decline: '4000000000000002',
  insufficientFunds: '4000000000009995',
} as const;

/** Header that makes POST /pay safe to retry. A UUID per checkout attempt is ideal. */
export const IdempotencyKey = z
  .string()
  .trim()
  .min(8, 'Idempotency-Key must be 8 to 100 characters')
  .max(100, 'Idempotency-Key must be 8 to 100 characters')
  .regex(/^[A-Za-z0-9_.:-]+$/, 'Idempotency-Key: letters, digits and _ . : - only');

/** Luhn checksum, so typos are caught before the (simulated) provider sees them. */
export function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return digits.length > 0 && sum % 10 === 0;
}

export const PayRequest = z.object({
  lastName: z.string().trim().min(1).max(60),
  card: z.object({
    number: z
      .string()
      .transform((s) => s.replace(/[\s-]/g, ''))
      .pipe(
        z
          .string()
          .regex(/^\d{12,19}$/, 'Card number: 12 to 19 digits')
          .refine(luhnValid, 'That card number has a typo'),
      ),
    /** MM/YY */
    expiry: z
      .string()
      .trim()
      .regex(/^(0[1-9]|1[0-2])\/\d{2}$/, 'Expiry as MM/YY'),
    holder: z.string().trim().min(1).max(80),
  }),
});
export type PayRequest = z.infer<typeof PayRequest>;

export type ChargeOutcome = { approved: true } | { approved: false; reason: string };

/** The simulated provider: two magic numbers decline, an expired card declines, the rest pass. */
export function simulateCharge(
  card: PayRequest['card'],
  today: { year: number; month: number },
): ChargeOutcome {
  const [mm, yy] = card.expiry.split('/').map(Number);
  const expired =
    2000 + (yy ?? 0) < today.year || (2000 + (yy ?? 0) === today.year && (mm ?? 0) < today.month);
  if (expired) return { approved: false, reason: 'The card has expired.' };
  if (card.number === TEST_CARDS.decline)
    return { approved: false, reason: 'The card was declined.' };
  if (card.number === TEST_CARDS.insufficientFunds) {
    return { approved: false, reason: 'Insufficient funds on the card.' };
  }
  return { approved: true };
}

export const PaymentStatus = z.enum(['PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED']);
export type PaymentStatus = z.infer<typeof PaymentStatus>;

export const PaymentResult = z.object({
  id: z.uuid(),
  status: PaymentStatus,
  amountMinor: z.number().int().nonnegative(),
  currency: CurrencyCode,
  cardLast4: z.string().nullable(),
  failureReason: z.string().nullable(),
  /** True when this response replays an earlier request with the same Idempotency-Key. */
  replayed: z.boolean(),
});
export type PaymentResult = z.infer<typeof PaymentResult>;

/** 13-digit e-ticket: SkyOps' fictional 3-digit airline code 999, then 10 digits. */
export const AIRLINE_TICKET_PREFIX = '999';
export function generateTicketNumber(random: (max: number) => number): string {
  let out = AIRLINE_TICKET_PREFIX;
  for (let i = 0; i < 10; i++) out += String(random(10));
  return out;
}
