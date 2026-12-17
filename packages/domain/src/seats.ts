import { z } from 'zod';
import { AircraftTypeCode, FlightNumber, IataAirport } from './codes.js';
import { CalendarDate, MAX_PASSENGERS } from './flight-search.js';
import { SeatStatus } from './statuses.js';

/** How long a seat stays held without a booking (spec: 10 minutes, on the injected clock). */
export const SEAT_HOLD_MINUTES = 10;

/** Seat number such as 12A: row then letter. */
export const SeatNumber = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(z.string().regex(/^[1-9]\d{0,2}[A-K]$/, 'Seat number, for example 12A'));

/**
 * Cabin layout stored on an aircraft type. `layout` lists seat letters with `-` for each aisle,
 * for example "ABC-DEF" (single aisle) or "ABC-DEFG-HJK".
 */
export const SeatMapLayout = z.object({
  layout: z.string().regex(/^[A-K]+(-[A-K]+)*$/, 'Seat letters with - for aisles'),
  rows: z.number().int().min(1).max(99),
  exitRows: z.array(z.number().int().positive()).default([]),
  extraLegroomRows: z.array(z.number().int().positive()).default([]),
  blockedSeats: z.array(z.string()).default([]),
});
export type SeatMapLayout = z.infer<typeof SeatMapLayout>;

/** Every seat number in the layout, front to back and left to right. */
export function layoutSeatNumbers(layout: SeatMapLayout): string[] {
  const letters = layout.layout.replaceAll('-', '').split('');
  const seats: string[] = [];
  for (let row = 1; row <= layout.rows; row++) {
    for (const letter of letters) seats.push(`${row}${letter}`);
  }
  return seats;
}

/**
 * Who is travelling. Infants (under 2) sit on an adult's lap: they take no seat, and each adult
 * can carry at most one.
 */
export const Party = z
  .object({
    adults: z.coerce.number().int().min(1).max(MAX_PASSENGERS),
    children: z.coerce.number().int().min(0).max(MAX_PASSENGERS).default(0),
    infants: z.coerce.number().int().min(0).max(MAX_PASSENGERS).default(0),
  })
  .refine((p) => p.infants <= p.adults, {
    message: 'Each infant needs an adult lap: at most one infant per adult',
    path: ['infants'],
  })
  .refine((p) => p.adults + p.children <= MAX_PASSENGERS, {
    message: `At most ${MAX_PASSENGERS} seated passengers per booking`,
    path: ['children'],
  });
export type Party = z.infer<typeof Party>;

/** Seats a party needs: adults and children; lap infants need none. */
export const seatsNeeded = (party: Party): number => party.adults + party.children;

/** POST /api/v1/legs/:id/seats/hold body. */
export const SeatHoldRequest = z
  .object({
    /** Reuse the hold id from an earlier leg or an earlier pick, so one hold covers the trip. */
    holdId: z.uuid().optional(),
    party: Party,
    seats: z.array(SeatNumber).min(1).max(MAX_PASSENGERS),
  })
  .refine((r) => new Set(r.seats).size === r.seats.length, {
    message: 'The same seat is listed twice',
    path: ['seats'],
  })
  .refine((r) => r.seats.length === seatsNeeded(r.party), {
    message: 'Pick one seat for each adult and child (infants sit on a lap)',
    path: ['seats'],
  });
export type SeatHoldRequest = z.infer<typeof SeatHoldRequest>;

export const SeatHold = z.object({
  holdId: z.uuid(),
  legId: z.uuid(),
  seats: z.array(z.string()),
  /** UTC instant when the seats go back on sale unless a booking takes them. */
  heldUntil: z.iso.datetime(),
});
export type SeatHold = z.infer<typeof SeatHold>;

/** A seat as the seat map shows it. An expired hold reads as OPEN. */
export const SeatMapSeat = z.object({
  seatNo: z.string(),
  status: SeatStatus,
  /** True when the seat is held by the hold id the caller passed. */
  mine: z.boolean(),
});
export type SeatMapSeat = z.infer<typeof SeatMapSeat>;

export const SeatMapRow = z.object({
  row: z.number().int().positive(),
  exit: z.boolean(),
  extraLegroom: z.boolean(),
  /** Seats in layout order; null where the layout has an aisle. */
  seats: z.array(SeatMapSeat.nullable()),
});
export type SeatMapRow = z.infer<typeof SeatMapRow>;

/** GET /api/v1/legs/:id/seatmap response. */
export const SeatMap = z.object({
  legId: z.uuid(),
  flightNo: FlightNumber,
  serviceDate: CalendarDate,
  origin: IataAirport,
  destination: IataAirport,
  departureUtc: z.iso.datetime(),
  aircraftType: AircraftTypeCode,
  /** Column headers, with "" for each aisle, for example ["A","B","C","","D","E","F"]. */
  columns: z.array(z.string()),
  rows: z.array(SeatMapRow),
  available: z.number().int().nonnegative(),
  /** The caller's hold on this leg, if the hold id they passed still holds seats here. */
  hold: SeatHold.nullable(),
});
export type SeatMap = z.infer<typeof SeatMap>;
