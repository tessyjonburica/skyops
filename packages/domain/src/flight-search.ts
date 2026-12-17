import { z } from 'zod';
import { CurrencyCode, FlightNumber, IataAirport } from './codes.js';
import { LegStatus } from './statuses.js';

/** Calendar date at the origin airport, "YYYY-MM-DD". */
export const CalendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date as YYYY-MM-DD')
  .refine((s) => {
    const t = Date.parse(`${s}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
  }, 'Not a real date');

const airportParam = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(IataAirport);

/** Fare classes, most expensive first. The cheapest open bucket is sold first. */
export const FareClass = z.enum(['Y', 'M', 'K', 'Q']);
export type FareClass = z.infer<typeof FareClass>;

export const MAX_PASSENGERS = 9;

/** GET /api/v1/flights/search query string. */
export const FlightSearchQuery = z
  .object({
    from: airportParam,
    to: airportParam,
    date: CalendarDate,
    returnDate: CalendarDate.optional(),
    pax: z.coerce.number().int().min(1).max(MAX_PASSENGERS).default(1),
  })
  .refine((q) => q.from !== q.to, {
    message: 'Origin and destination must differ',
    path: ['to'],
  })
  .refine((q) => q.returnDate === undefined || q.returnDate >= q.date, {
    message: 'Return date must be on or after the departure date',
    path: ['returnDate'],
  });
export type FlightSearchQuery = z.infer<typeof FlightSearchQuery>;

export const ItinerarySegment = z.object({
  legId: z.uuid(),
  flightNo: FlightNumber,
  origin: IataAirport,
  destination: IataAirport,
  /** UTC instants. */
  departureUtc: z.iso.datetime(),
  arrivalUtc: z.iso.datetime(),
  /** Local wall-clock times at each airport, "HH:MM". */
  departureLocal: z.string(),
  arrivalLocal: z.string(),
  /** Local calendar dates at each airport. */
  departureDate: CalendarDate,
  arrivalDate: CalendarDate,
  durationMinutes: z.number().int().positive(),
  status: LegStatus,
  fareClass: FareClass.nullable(),
});
export type ItinerarySegment = z.infer<typeof ItinerarySegment>;

export const ItineraryFare = z.object({
  currency: CurrencyCode,
  /** Price for one passenger, all segments, minor units. */
  perPassengerMinor: z.number().int().nonnegative(),
  /** Price for the whole party. */
  totalMinor: z.number().int().nonnegative(),
  /** Fare rules: an itinerary is only as flexible as its strictest segment. */
  refundable: z.boolean(),
  changeFeeMinor: z.number().int().nonnegative(),
  baggageKg: z.number().int().nonnegative(),
});
export type ItineraryFare = z.infer<typeof ItineraryFare>;

export const Itinerary = z.object({
  /** Stable id: the leg ids joined, so the same itinerary keeps its id across searches. */
  id: z.string(),
  segments: z.array(ItinerarySegment).min(1),
  stops: z.number().int().nonnegative(),
  /** First departure to last arrival. */
  durationMinutes: z.number().int().positive(),
  /** Days between the departure date and the arrival date, both local: 1 is shown as "+1". */
  arrivalDayOffset: z.number().int().nonnegative(),
  /** Cheapest fare with enough seats on every segment; null when sold out. */
  fare: ItineraryFare.nullable(),
  /** Seats left at that fare across the itinerary (the smallest segment), capped for display. */
  seatsLeft: z.number().int().nonnegative(),
  soldOut: z.boolean(),
});
export type Itinerary = z.infer<typeof Itinerary>;

export const DateStripDay = z.object({
  date: CalendarDate,
  /** Cheapest per-passenger fare that day, or null when nothing is bookable. */
  cheapestMinor: z.number().int().nonnegative().nullable(),
});
export type DateStripDay = z.infer<typeof DateStripDay>;

export const Journey = z.object({
  origin: IataAirport,
  destination: IataAirport,
  date: CalendarDate,
  itineraries: z.array(Itinerary),
  /** Three days either side of `date`, for the fare calendar. */
  dateStrip: z.array(DateStripDay),
});
export type Journey = z.infer<typeof Journey>;

export const FlightSearchResult = z.object({
  pax: z.number().int().positive(),
  currency: CurrencyCode,
  outbound: Journey,
  inbound: Journey.nullable(),
});
export type FlightSearchResult = z.infer<typeof FlightSearchResult>;
