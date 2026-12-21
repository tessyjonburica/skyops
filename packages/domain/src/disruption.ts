import { z } from 'zod';
import type { LegalityVerdict } from './crew.js';
import type { CrewRank } from './roles.js';
import { DisruptionType, RecoveryPlanStatus } from './statuses.js';

/*
 * Disruption engine (Phase 4): recovery plans and the passengers' rebooking offers. Shapes
 * shared by the API and the web app. The plan is data: a list of lines, each with what it
 * changes, why, and the alternatives a controller (or a passenger) can pick instead.
 */

/** Rebooking: offers must arrive within this long of the original arrival, or it is refund or voucher. */
export const REBOOKING_THRESHOLD_HOURS = 24;
/** A passenger has until this long before the new flight leaves to answer an offer. */
export const OFFER_ANSWER_BEFORE_DEPARTURE_MIN = 120;
/** When no flight is offered, the refund-or-voucher choice stays open this long. */
export const COMPENSATION_OFFER_HOURS = 24;
/** A voucher is worth more than a refund, to make it worth taking. */
export const VOUCHER_UPLIFT_PCT = 20;
/** A controller's lock on a plan they opened lapses after this long without activity. */
export const PLAN_LOCK_MINUTES = 15;
/** Up to this many alternatives are kept per line (the spec's "pick from up to 3 options"). */
export const MAX_ALTERNATIVES = 3;

/** Special service requests that move a passenger up the rebooking order. */
export const PRIORITY_SSRS = ['WCHR', 'WCHS', 'WCHC', 'UMNR', 'BLND', 'DEAF', 'MAAS'] as const;

/** Voucher value for a refund of `paidMinor` (integer minor units). */
export const voucherFor = (paidMinor: number): number =>
  Math.round((paidMinor * (100 + VOUCHER_UPLIFT_PCT)) / 100);

// ─── Plan lines ─────────────────────────────────────────────────────

/** One flight of a rebooking journey. */
export interface JourneyFlight {
  legId: string;
  flightNo: string;
  origin: string;
  destination: string;
  std: string;
  sta: string;
}

/** A way to get a passenger from A to B: one flight, or two via the hub. */
export interface RebookJourney {
  legIds: string[];
  flights: JourneyFlight[];
  /** Final arrival (best estimate). */
  arrival: string;
  /** Connection airport, when it goes via the hub. */
  via: string | null;
}

/** Where a replacement crew member comes from, in the spec's search order. */
export const CrewSource = z.enum(['STANDBY', 'DAY_OFF']);
export type CrewSource = z.infer<typeof CrewSource>;

export interface CrewPerson {
  crewId: string;
  name: string;
  staffNo: string;
  rank: CrewRank;
}

export interface CrewOption extends CrewPerson {
  source: CrewSource;
  /** The standby or day off they are called in from (removed on apply, restored on rollback). */
  freedAssignmentId: string;
  verdict: Exclude<LegalityVerdict, 'ILLEGAL'>;
  /** Engine findings worth reading (warnings). */
  findings: Array<{ rule: string; message: string }>;
}

/** Options a controller has when a line cannot be solved automatically. */
export const UNRESOLVED_CREW_OPTIONS = [
  'Delay the flight further until a rested crew member is available',
  'Cancel the flight',
  'Call a reserve from another base and position them as passengers (deadhead)',
] as const;

export interface CrewLine {
  id: string;
  kind: 'CREW';
  /** UNRESOLVED: nobody legal was found. */
  status: 'PROPOSED' | 'UNRESOLVED';
  assignmentId: string;
  pairingId: string;
  pairingCode: string;
  flightNos: string[];
  from: CrewPerson & { verdict: LegalityVerdict; reason: string };
  /** Ranked; the first is proposed. Empty when unresolved. */
  options: CrewOption[];
  unresolvedOptions: string[];
}

export interface PaxPassenger {
  passengerId: string;
  name: string;
  type: 'ADT' | 'CHD' | 'INF';
}

export interface PaxLine {
  id: string;
  kind: 'PAX';
  /** UNRESOLVED: nothing arrives within the threshold, so refund or voucher. */
  status: 'PROPOSED' | 'UNRESOLVED';
  bookingId: string;
  locator: string;
  /** 1 = rebooked first. */
  priority: number;
  /** Why they are where they are in the order, for example "Tight connection", "WCHR", "Gold". */
  reasons: string[];
  passengers: PaxPassenger[];
  /** The segments this line replaces (one per passenger per flight). */
  segmentIds: string[];
  /** The disrupted flight that put them on this list. */
  disruptedLegId: string;
  /** What they were booked on (one flight, or the flights from the break onwards). */
  from: RebookJourney;
  /** Ranked; the first is proposed, the rest are alternatives. Empty when unresolved. */
  options: RebookJourney[];
  /** True when the booking's party had to be split across flights. */
  split: boolean;
  /** What a refund would pay back, and the voucher alternative (minor units). */
  refundMinor: number;
  voucherMinor: number;
  currency: string;
}

export interface GateLine {
  id: string;
  kind: 'GATE';
  status: 'PROPOSED';
  legId: string;
  flightNo: string;
  airport: string;
  /** Gate codes; null for none. */
  fromGate: string | null;
  toGate: string | null;
  toGateId: string | null;
  reason: string;
}

export type PlanLine = CrewLine | PaxLine | GateLine;

/** The data a plan was built from, re-read on apply to tell whether it is stale. */
export interface PlanInputs {
  legIds: string[];
  bookingIds: string[];
  assignmentIds: string[];
}

/** What a plan stores in its `actions` column. */
export interface PlanActions {
  lines: PlanLine[];
  inputs: PlanInputs;
  /** How long each check took (they run in parallel), for the plan header. */
  timings: { crewMs: number; paxMs: number; gateMs: number; totalMs: number };
}

// ─── Views and requests ─────────────────────────────────────────────

export interface DisruptionView {
  id: string;
  legId: string;
  flightNo: string;
  route: string;
  type: DisruptionType;
  minutes: number | null;
  divertTo: string | null;
  cause: string;
  source: 'MANUAL' | 'DETECTED';
  createdAt: string;
}

export interface RecoveryPlanSummary {
  id: string;
  status: RecoveryPlanStatus;
  createdAt: string;
  appliedAt: string | null;
  disruptions: DisruptionView[];
  counts: {
    crew: number;
    passengers: number;
    gates: number;
    unresolved: number;
  };
}

export interface RecoveryPlanView extends RecoveryPlanSummary {
  basedOnVersion: number;
  lines: PlanLine[];
  timings: PlanActions['timings'];
  /** Who has the plan open. Only they can apply it. */
  lockedBy: { id: string; name: string } | null;
  lockedByMe: boolean;
  approvedBy: { id: string; name: string } | null;
  rolledBackAt: string | null;
  /** Why rollback is not possible any more, or null when it is. */
  rollbackBlockedReason: string | null;
}

/** POST /recovery-plans/:id/approve: the plan version seen, lines left out, alternatives picked. */
export const ApprovePlanRequest = z.object({
  basedOnVersion: z.number().int(),
  /** Line ids to leave out. */
  exclude: z.array(z.string().min(1)).max(500).default([]),
  /** Line id → index of the option to use instead of the first. */
  choices: z.record(z.string(), z.number().int().min(0).max(MAX_ALTERNATIVES)).default({}),
});
export type ApprovePlanRequest = z.infer<typeof ApprovePlanRequest>;

export const PlanListQuery = z.object({
  status: RecoveryPlanStatus.optional(),
});
export type PlanListQuery = z.infer<typeof PlanListQuery>;

// ─── Passenger offers ───────────────────────────────────────────────

export const OfferChoice = z.enum(['ACCEPT_PROPOSED', 'ALTERNATIVE', 'REFUND', 'VOUCHER']);
export type OfferChoice = z.infer<typeof OfferChoice>;

export interface RebookingOfferView {
  id: string;
  locator: string;
  reason: string;
  /** The flight(s) they were on. */
  from: RebookJourney;
  /** Where the airline moved them, or null when no flight arrives in time. */
  proposed: RebookJourney | null;
  alternatives: RebookJourney[];
  refundMinor: number;
  voucherMinor: number;
  currency: string;
  deadline: string;
  /** No answer by the deadline: the proposed flight is kept (or a refund, when there is none). */
  defaultChoice: 'ACCEPT_PROPOSED' | 'REFUND';
  choice: OfferChoice | null;
  chosen: RebookJourney | null;
  respondedAt: string | null;
  passengers: PaxPassenger[];
}

/** POST /bookings/:locator/offers/:id: the passenger's answer. */
export const OfferResponse = z
  .object({
    lastName: z.string().trim().min(1).max(60).optional(),
    choice: OfferChoice,
    /** For ALTERNATIVE: index into the offer's alternatives. */
    alternative: z
      .number()
      .int()
      .min(0)
      .max(MAX_ALTERNATIVES - 1)
      .optional(),
  })
  .refine((v) => v.choice !== 'ALTERNATIVE' || v.alternative !== undefined, {
    error: 'Pick one of the other flights',
    path: ['alternative'],
  });
export type OfferResponse = z.infer<typeof OfferResponse>;

/** POST /disruptions/bad-day: the seeded demo scenario. */
export interface BadDayResult {
  planId: string | null;
  disruptionIds: string[];
  cancelled: { legId: string; flightNo: string };
  delayed: { legId: string; flightNo: string; minutes: number };
  bookingsCreated: number;
}
