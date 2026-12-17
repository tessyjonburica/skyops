import { z } from 'zod';
import { BookingView } from './booking.js';
import { CalendarDate, FareClass } from './flight-search.js';
import { ChangeQuote, RefundQuote } from './fare-rules.js';
import { FlightNumber } from './codes.js';
import { PayRequest } from './payment.js';

const LastName = z.string().trim().min(1, 'Enter the last name on the booking').max(60);

/** One line of a booking's status history (from the audit log). */
export const BookingHistoryEntry = z.object({
  action: z.string(),
  at: z.iso.datetime(),
});
export type BookingHistoryEntry = z.infer<typeof BookingHistoryEntry>;

/** POST /bookings/:locator/cancel/quote and /cancel */
export const CancelRequest = z.object({
  lastName: LastName,
  /** The refund the passenger agreed to; a different amount now is a 409. */
  expectedRefundMinor: z.number().int().nonnegative().optional(),
});
export type CancelRequest = z.infer<typeof CancelRequest>;

export const CancelResult = z.object({ booking: BookingView, refund: RefundQuote });
export type CancelResult = z.infer<typeof CancelResult>;

/** GET /bookings/:locator/change-options?lastName=&legId= */
export const ChangeOptionsQuery = z.object({ lastName: LastName, legId: z.uuid() });
export type ChangeOptionsQuery = z.infer<typeof ChangeOptionsQuery>;

/** Another flight on the same route the passengers can move to, with what it costs. */
export const ChangeOption = z.object({
  legId: z.uuid(),
  flightNo: FlightNumber,
  serviceDate: CalendarDate,
  departureUtc: z.iso.datetime(),
  departureLocal: z.string(),
  arrivalLocal: z.string(),
  fareClass: FareClass,
  quote: ChangeQuote,
});
export type ChangeOption = z.infer<typeof ChangeOption>;

/** POST /bookings/:locator/change */
export const ChangeRequest = z.object({
  lastName: LastName,
  fromLegId: z.uuid(),
  toLegId: z.uuid(),
  /** The amount due the passenger agreed to; a different amount now is a 409. */
  expectedDueMinor: z.number().int().nonnegative(),
  /** Needed when something is due. */
  card: PayRequest.shape.card.optional(),
});
export type ChangeRequest = z.infer<typeof ChangeRequest>;

export const ChangeResult = z.object({ booking: BookingView, quote: ChangeQuote });
export type ChangeResult = z.infer<typeof ChangeResult>;
