import { z } from 'zod';

/** Data rules from the spec: codes are always uppercase, money is integer minor units. */

export const IataAirport = z
  .string()
  .regex(/^[A-Z]{3}$/, 'IATA airport code: 3 uppercase letters, for example LOS');
export const IcaoAirport = z
  .string()
  .regex(/^[A-Z]{4}$/, 'ICAO airport code: 4 uppercase letters, for example DNMM');
export const AircraftTypeCode = z
  .string()
  .regex(/^[A-Z0-9]{3,4}$/, 'Aircraft type code, for example B738');
export const TailNumber = z
  .string()
  .regex(/^[A-Z0-9]{1,2}-[A-Z0-9]{3,5}$/, 'Registration, for example 5N-ABC');
export const FlightNumber = z
  .string()
  .regex(/^[A-Z0-9]{2,3}\d{1,4}$/, 'Flight number, for example SKO123');
export const RecordLocator = z
  .string()
  .regex(/^[A-Z2-9]{6}$/, '6-character booking reference, for example K7XQ2M');
export const CurrencyCode = z.enum(['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'AED']);
export type CurrencyCode = z.infer<typeof CurrencyCode>;

/** Money as integer minor units (kobo, cents) so arithmetic is exact. */
export const Money = z.object({
  amountMinor: z.number().int(),
  currency: CurrencyCode,
});
export type Money = z.infer<typeof Money>;

/** The fictional airline SkyOps mirrors Air Peace (ICAO APK) routes under its own brand. */
export const AIRLINE = {
  name: 'SkyOps Air',
  icao: 'SKO',
  mirroredCallsignPrefix: 'APK',
  hub: 'LOS',
} as const;

const LOCATOR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Random PNR locator without look-alike characters (no I, O, 0, 1). */
export function generateRecordLocator(random: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += LOCATOR_ALPHABET.charAt(Math.floor(random() * LOCATOR_ALPHABET.length));
  }
  return out;
}
