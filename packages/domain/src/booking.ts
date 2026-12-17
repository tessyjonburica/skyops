import { z } from 'zod';
import { CurrencyCode, FlightNumber, IataAirport } from './codes.js';
import { Email } from './auth.js';
import { CalendarDate, FareClass, MAX_PASSENGERS } from './flight-search.js';
import { Party } from './seats.js';
import { BookingStatus, LegStatus } from './statuses.js';

/** How long a new booking waits for payment before it expires and frees its seats. */
export const BOOKING_PAYMENT_MINUTES = 30;

/** Lap infants pay this share of the adult fare (taxes aside, a common airline rule). */
export const INFANT_FARE_SHARE = 0.1;

export const PassengerType = z.enum(['ADT', 'CHD', 'INF']);
export type PassengerType = z.infer<typeof PassengerType>;

/**
 * Record locator alphabet: letters and digits without the look-alikes 0/O, 1/I/L, so a PNR read
 * over the phone is never ambiguous.
 */
export const LOCATOR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** `random(n)` returns a uniform integer in [0, n); the API passes crypto.randomInt. */
export function generateLocator(random: (max: number) => number): string {
  let out = '';
  for (let i = 0; i < 6; i++) out += LOCATOR_ALPHABET[random(LOCATOR_ALPHABET.length)];
  return out;
}

/** A locator typed by a person: trimmed, upper-cased, and only the locator alphabet. */
export const Locator = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(
    z.string().regex(/^[A-HJKMNP-Z2-9]{6}$/, '6-character booking reference, for example K7XQ2M'),
  );

const Name = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(60)
  .regex(/^[\p{L}][\p{L}' .-]*$/u, 'Letters, spaces, apostrophes and hyphens only');

export const PassengerInput = z.object({
  type: PassengerType,
  firstName: Name,
  lastName: Name,
  /** For an infant: index (in `passengers`) of the adult whose lap they sit on. */
  infantOf: z.number().int().min(0).optional(),
});
export type PassengerInput = z.infer<typeof PassengerInput>;

/** The party a passenger list makes up. */
export function partyOf(passengers: PassengerInput[]): Party {
  const count = (t: PassengerType) => passengers.filter((p) => p.type === t).length;
  return { adults: count('ADT'), children: count('CHD'), infants: count('INF') };
}

/** Both POST /bookings/quote and POST /bookings price these. */
export const BookingQuoteRequest = z.object({
  /** Legs in travel order (a connection has two). */
  legIds: z.array(z.uuid()).min(1).max(4),
  party: Party,
});
export type BookingQuoteRequest = z.infer<typeof BookingQuoteRequest>;

export const CreateBookingRequest = z
  .object({
    legIds: z.array(z.uuid()).min(1).max(4),
    /** The seat hold covering every seated passenger on every leg. */
    holdId: z.uuid(),
    contact: z.object({ email: Email }),
    passengers: z
      .array(PassengerInput)
      .min(1)
      .max(MAX_PASSENGERS * 2),
    /** Total the passenger was shown. If the fare has gone up since, booking stops with 409. */
    quotedTotalMinor: z.number().int().nonnegative().optional(),
  })
  .superRefine((r, ctx) => {
    const party = Party.safeParse(partyOf(r.passengers));
    if (!party.success) {
      for (const issue of party.error.issues) {
        ctx.addIssue({ code: 'custom', message: issue.message, path: ['passengers'] });
      }
    }
    const laps = new Set<number>();
    r.passengers.forEach((p, i) => {
      if (p.type !== 'INF') {
        if (p.infantOf !== undefined) {
          ctx.addIssue({
            code: 'custom',
            message: 'Only infants travel on a lap',
            path: ['passengers', i, 'infantOf'],
          });
        }
        return;
      }
      const adult = p.infantOf === undefined ? undefined : r.passengers[p.infantOf];
      if (!adult || adult.type !== 'ADT') {
        ctx.addIssue({
          code: 'custom',
          message: 'Say which adult this infant travels with',
          path: ['passengers', i, 'infantOf'],
        });
      } else if (laps.has(p.infantOf ?? -1)) {
        ctx.addIssue({
          code: 'custom',
          message: 'An adult can carry only one infant',
          path: ['passengers', i, 'infantOf'],
        });
      } else {
        laps.add(p.infantOf ?? -1);
      }
    });
  });
export type CreateBookingRequest = z.infer<typeof CreateBookingRequest>;

/** Fare rules attached to the fare class sold. */
export const FareRules = z.object({
  fareClass: FareClass,
  refundable: z.boolean(),
  changeFeeMinor: z.number().int().nonnegative(),
  baggageKg: z.number().int().nonnegative(),
});
export type FareRules = z.infer<typeof FareRules>;

export const QuoteLeg = z.object({
  legId: z.uuid(),
  flightNo: FlightNumber,
  origin: IataAirport,
  destination: IataAirport,
  departureUtc: z.iso.datetime(),
  rules: FareRules,
  adultFareMinor: z.number().int().nonnegative(),
  infantFareMinor: z.number().int().nonnegative(),
});
export type QuoteLeg = z.infer<typeof QuoteLeg>;

export const BookingQuote = z.object({
  legs: z.array(QuoteLeg),
  party: Party,
  totalMinor: z.number().int().nonnegative(),
  currency: CurrencyCode,
});
export type BookingQuote = z.infer<typeof BookingQuote>;

/** Infant fare from an adult fare: 10%, rounded to whole naira (100 kobo). */
export const infantFare = (adultMinor: number): number =>
  Math.round((adultMinor * INFANT_FARE_SHARE) / 100) * 100;

export const BookingPassenger = z.object({
  id: z.uuid(),
  type: PassengerType,
  firstName: z.string(),
  lastName: z.string(),
  infantOfId: z.uuid().nullable(),
});
export type BookingPassenger = z.infer<typeof BookingPassenger>;

export const SegmentStatus = z.enum([
  'CONFIRMED',
  'CHECKED_IN',
  'BOARDED',
  'FLOWN',
  'DISRUPTED',
  'CANCELLED',
]);
export type SegmentStatus = z.infer<typeof SegmentStatus>;

/** Where a flight's online check-in window stands right now (sim clock). */
export const CheckInState = z.enum(['NOT_OPEN', 'OPEN', 'CLOSED']);
export type CheckInState = z.infer<typeof CheckInState>;

export const BookingSegment = z.object({
  id: z.uuid(),
  passengerId: z.uuid(),
  legId: z.uuid(),
  flightNo: FlightNumber,
  origin: IataAirport,
  destination: IataAirport,
  serviceDate: CalendarDate,
  departureUtc: z.iso.datetime(),
  arrivalUtc: z.iso.datetime(),
  /** Local wall-clock times at each airport, "HH:MM". */
  departureLocal: z.string(),
  arrivalLocal: z.string(),
  legStatus: LegStatus,
  status: SegmentStatus,
  fareClass: FareClass,
  fareMinor: z.number().int().nonnegative(),
  seatNo: z.string().nullable(),
  ticketNumber: z.string().nullable(),
  checkIn: z.object({
    opensUtc: z.iso.datetime(),
    closesUtc: z.iso.datetime(),
    state: CheckInState,
  }),
});
export type BookingSegment = z.infer<typeof BookingSegment>;

/** A booking (PNR) as the passenger and agents see it. */
export const BookingView = z.object({
  locator: z.string(),
  status: BookingStatus,
  contactEmail: z.string(),
  contactLastName: z.string(),
  totalMinor: z.number().int().nonnegative(),
  currency: CurrencyCode,
  createdAt: z.iso.datetime(),
  /** Pay by this time while HELD; null once paid. */
  expiresAt: z.iso.datetime().nullable(),
  passengers: z.array(BookingPassenger),
  segments: z.array(BookingSegment),
  rules: z.array(FareRules.extend({ legId: z.uuid() })),
});
export type BookingView = z.infer<typeof BookingView>;

/** GET /bookings/:locator?lastName= */
export const BookingLookupQuery = z.object({
  lastName: z.string().trim().min(1, 'Enter the last name on the booking').max(60),
});
