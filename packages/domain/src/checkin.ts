import { z } from 'zod';
import { AIRLINE, FlightNumber, IataAirport } from './codes.js';
import { BookingView, PassengerType, type CheckInState } from './booking.js';
import { CalendarDate, FareClass } from './flight-search.js';

/** Online check-in opens this long before scheduled departure. */
export const CHECKIN_OPENS_HOURS = 24;
/** And closes this long before departure (estimated, if the flight is delayed). */
export const CHECKIN_CLOSES_MINUTES = 60;
/** Boarding starts this long before departure. */
export const BOARDING_STARTS_MINUTES = 40;

export interface CheckInWindow {
  opensAt: Date;
  closesAt: Date;
}

/**
 * The check-in window of a leg. It opens 24 h before the scheduled departure and closes 1 h
 * before the departure the passenger will actually make: the estimate when the flight is delayed.
 */
export function checkInWindow(std: Date, etd: Date | null = null): CheckInWindow {
  const departs = etd && etd > std ? etd : std;
  return {
    opensAt: new Date(std.getTime() - CHECKIN_OPENS_HOURS * 3_600_000),
    closesAt: new Date(departs.getTime() - CHECKIN_CLOSES_MINUTES * 60_000),
  };
}

/** Where `now` falls in the window. Opening is inclusive, closing exclusive. */
export function checkInState(now: Date, window: CheckInWindow): CheckInState {
  if (now < window.opensAt) return 'NOT_OPEN';
  if (now >= window.closesAt) return 'CLOSED';
  return 'OPEN';
}

/** Boarding groups by fare class: flexible fares board first. */
const GROUP_BY_FARE: Record<FareClass, number> = { Y: 1, M: 2, K: 3, Q: 4 };

export function boardingGroup(fareClass: FareClass): number {
  return GROUP_BY_FARE[fareClass];
}

/** Day of the year (001–366) of a calendar date, as boarding passes print it. */
export function julianDay(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000 + 1;
}

export interface BoardingPassFields {
  lastName: string;
  firstName: string;
  locator: string;
  origin: string;
  destination: string;
  flightNo: string;
  serviceDate: string;
  /** null for an infant on lap. */
  seatNo: string | null;
  sequence: number;
}

const ascii = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z ]/g, '');

const field = (value: string, width: number, pad: 'left' | 'right' = 'right') =>
  (pad === 'right' ? value.padEnd(width) : value.padStart(width, '0')).slice(0, width);

/**
 * The barcode text, laid out like the mandatory part of an IATA BCBP (Resolution 792) string:
 * 60 fixed-width characters that a gate reader can parse. Name, PNR, route, carrier, flight,
 * Julian date, cabin, seat, check-in sequence and passenger status.
 */
export function boardingPassPayload(p: BoardingPassFields): string {
  const name = `${ascii(p.lastName)}/${ascii(p.firstName)}`;
  const flightDigits = p.flightNo.replace(/^[A-Z]+/, '');
  const seat = p.seatNo ? field(p.seatNo.slice(0, -1), 3, 'left') + p.seatNo.slice(-1) : 'INF ';
  return [
    'M1',
    field(name, 20),
    'E',
    field(p.locator, 7),
    p.origin,
    p.destination,
    field(AIRLINE.icao, 3),
    field(field(flightDigits, 4, 'left'), 5),
    field(String(julianDay(p.serviceDate)), 3, 'left'),
    'Y',
    seat,
    field(field(String(p.sequence), 4, 'left'), 5),
    '1',
    '00',
  ].join('');
}

/** One passenger's boarding pass for one flight. */
export const BoardingPass = z.object({
  segmentId: z.uuid(),
  passengerName: z.string(),
  passengerType: PassengerType,
  locator: z.string(),
  ticketNumber: z.string().nullable(),
  flightNo: FlightNumber,
  origin: IataAirport,
  destination: IataAirport,
  originCity: z.string(),
  destinationCity: z.string(),
  serviceDate: CalendarDate,
  departureUtc: z.iso.datetime(),
  departureLocal: z.string(),
  boardingLocal: z.string(),
  boardingUtc: z.iso.datetime(),
  /** Gate code, or null while not yet assigned ("TBA"). */
  gate: z.string().nullable(),
  /** Seat, or null for an infant on lap. */
  seatNo: z.string().nullable(),
  fareClass: FareClass,
  group: z.number().int().min(1).max(4),
  sequence: z.number().int().positive(),
  /** Text to encode in the QR code. */
  qrPayload: z.string(),
});
export type BoardingPass = z.infer<typeof BoardingPass>;

/** POST /bookings/:locator/checkin */
export const CheckInRequest = z.object({
  lastName: z.string().trim().min(1, 'Enter the last name on the booking').max(60),
  /** Check in for this flight only; by default every flight whose window is open. */
  legId: z.uuid().optional(),
});
export type CheckInRequest = z.infer<typeof CheckInRequest>;

export const CheckInResult = z.object({
  booking: BookingView,
  passes: z.array(BoardingPass),
  /** True when nothing new was checked in because it had already been done. */
  alreadyCheckedIn: z.boolean(),
});
export type CheckInResult = z.infer<typeof CheckInResult>;
