import { z } from 'zod';
import { defineMachine } from './state-machine.js';

/** Flight leg lifecycle, from the spec's Operations module. */
export const LegStatus = z.enum([
  'SCHEDULED',
  'DELAYED',
  'BOARDING',
  'DEPARTED',
  'AIRBORNE',
  'DIVERTED',
  'LANDED',
  'ARRIVED',
  'CANCELLED',
]);
export type LegStatus = z.infer<typeof LegStatus>;

export const legMachine = defineMachine<LegStatus>('FlightLeg', {
  SCHEDULED: ['DELAYED', 'BOARDING', 'CANCELLED'],
  DELAYED: ['DELAYED', 'BOARDING', 'CANCELLED'],
  BOARDING: ['DEPARTED', 'DELAYED', 'CANCELLED'],
  DEPARTED: ['AIRBORNE'],
  AIRBORNE: ['LANDED', 'DIVERTED'],
  DIVERTED: ['LANDED'],
  LANDED: ['ARRIVED'],
  ARRIVED: [],
  CANCELLED: [],
});

/** Booking (PNR) lifecycle. */
export const BookingStatus = z.enum([
  'HELD',
  'CONFIRMED',
  'TICKETED',
  'CHECKED_IN',
  'DISRUPTED',
  'CANCELLED',
  'REFUNDED',
  'EXPIRED',
]);
export type BookingStatus = z.infer<typeof BookingStatus>;

export const bookingMachine = defineMachine<BookingStatus>('Booking', {
  HELD: ['CONFIRMED', 'EXPIRED', 'CANCELLED'],
  CONFIRMED: ['TICKETED', 'CANCELLED'],
  TICKETED: ['CHECKED_IN', 'DISRUPTED', 'CANCELLED'],
  CHECKED_IN: ['DISRUPTED', 'CANCELLED'],
  DISRUPTED: ['TICKETED', 'CANCELLED', 'REFUNDED'],
  CANCELLED: ['REFUNDED'],
  REFUNDED: [],
  EXPIRED: [],
});

/** Recovery plan lifecycle: the system proposes, a controller approves, and it can be undone. */
export const RecoveryPlanStatus = z.enum([
  'PROPOSED',
  'APPROVED',
  'APPLIED',
  'ROLLED_BACK',
  'STALE',
  'DISCARDED',
]);
export type RecoveryPlanStatus = z.infer<typeof RecoveryPlanStatus>;

export const recoveryPlanMachine = defineMachine<RecoveryPlanStatus>('RecoveryPlan', {
  PROPOSED: ['APPROVED', 'STALE', 'DISCARDED'],
  APPROVED: ['APPLIED', 'STALE'],
  APPLIED: ['ROLLED_BACK'],
  ROLLED_BACK: [],
  STALE: [],
  DISCARDED: [],
});

export const SeatStatus = z.enum(['OPEN', 'HELD', 'SOLD', 'BLOCKED']);
export type SeatStatus = z.infer<typeof SeatStatus>;

export const DisruptionType = z.enum(['DELAY', 'CANCEL', 'DIVERT']);
export type DisruptionType = z.infer<typeof DisruptionType>;

/** Ops sets a delay on a leg: minutes late against schedule, and why. */
export const LegDelayRequest = z.object({
  minutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
  cause: z.string().trim().min(3).max(120),
});
export type LegDelayRequest = z.infer<typeof LegDelayRequest>;
