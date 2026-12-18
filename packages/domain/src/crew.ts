import { z } from 'zod';
import { IataAirport } from './codes.js';
import { CalendarDate } from './flight-search.js';
import { CrewRank } from './roles.js';

/*
 * Crew scheduling contracts: crew, pairings, rosters, legality and swaps.
 * The legality engine itself is @skyops/legality; these are the API's request and response shapes.
 */

export const LegalityVerdict = z.enum(['LEGAL', 'WARNING', 'ILLEGAL']);
export type LegalityVerdict = z.infer<typeof LegalityVerdict>;

export const RosterDutyType = z.enum(['FLIGHT', 'STANDBY', 'DEADHEAD', 'OFF']);
export type RosterDutyType = z.infer<typeof RosterDutyType>;

export const SwapStatus = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export type SwapStatus = z.infer<typeof SwapStatus>;

/** Ranks in the order a roster lists them. */
export const CREW_RANKS: readonly CrewRank[] = ['CAPTAIN', 'FIRST_OFFICER', 'PURSER', 'CABIN_CREW'];

export const RANK_LABEL: Record<CrewRank, string> = {
  CAPTAIN: 'Captain',
  FIRST_OFFICER: 'First Officer',
  PURSER: 'Purser',
  CABIN_CREW: 'Cabin Crew',
};

/** How many of each rank a flight needs, by aircraft type (simplified: one cabin crew per ~50 seats on wide-bodies). */
export function crewComplement(aircraftTypes: string[]): Record<CrewRank, number> {
  const wide = aircraftTypes.some((t) => t === 'B772' || t === 'B77W' || t === 'A332');
  return { CAPTAIN: 1, FIRST_OFFICER: 1, PURSER: 1, CABIN_CREW: wide ? 3 : 1 };
}

/** Standby at the hub runs 06:00–18:00 local; a day off covers the whole local day. */
export const STANDBY_WINDOW = { from: '06:00', to: '18:00' } as const;

// ─── Requests ───────────────────────────────────────────────────────────

export const RosterRangeQuery = z
  .object({
    from: CalendarDate,
    to: CalendarDate,
    rank: CrewRank.optional(),
  })
  .refine((q) => q.from <= q.to, { message: '"from" must be on or before "to"' })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) <= 31 * 86_400_000, {
    message: 'A roster view covers at most 31 days',
  });
export type RosterRangeQuery = z.infer<typeof RosterRangeQuery>;

export const CrewListQuery = z.object({
  rank: CrewRank.optional(),
  base: IataAirport.optional(),
});
export type CrewListQuery = z.infer<typeof CrewListQuery>;

export const PairingsQuery = z.object({
  from: CalendarDate,
  to: CalendarDate,
  /** Only pairings with at least one open position. */
  open: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type PairingsQuery = z.infer<typeof PairingsQuery>;

/**
 * What to put on a crew member's roster: a pairing (`pairingId`), or standby or a day off
 * (`dutyType` + local `date` at their base).
 */
const ProposedFields = {
  pairingId: z.uuid().optional(),
  dutyType: z.enum(['STANDBY', 'OFF']).optional(),
  date: CalendarDate.optional(),
};

const oneDuty = (v: { pairingId?: string; dutyType?: string; date?: string }) =>
  v.pairingId ? !v.dutyType && !v.date : Boolean(v.dutyType && v.date);

export const AssignRequest = z
  .object({ crewId: z.uuid(), ...ProposedFields })
  .refine(oneDuty, { message: 'Send either pairingId, or dutyType and date' });
export type AssignRequest = z.infer<typeof AssignRequest>;

/** A what-if delay on a leg, in minutes, for dry runs. */
export const WhatIfDelay = z.object({
  legId: z.uuid(),
  minutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
});
export type WhatIfDelay = z.infer<typeof WhatIfDelay>;

/** Dry run: the roster with this change (optional) and these what-if delays (optional). */
export const RosterCheckRequest = z
  .object({
    crewId: z.uuid(),
    ...ProposedFields,
    delays: z.array(WhatIfDelay).max(20).default([]),
  })
  .refine((v) => (!v.pairingId && !v.dutyType && !v.date) || oneDuty(v), {
    message: 'Send either pairingId, or dutyType and date, or neither',
  });
export type RosterCheckRequest = z.infer<typeof RosterCheckRequest>;

export const SwapRequest = z.object({
  assignmentId: z.uuid(),
  toCrewId: z.uuid(),
  reason: z.string().trim().min(3).max(200),
});
export type SwapRequest = z.infer<typeof SwapRequest>;

export const SwapListQuery = z.object({ status: SwapStatus.optional() });

export const SwapDecision = z.object({ note: z.string().trim().max(200).optional() });

// ─── Responses ──────────────────────────────────────────────────────────

/** One rule outcome, with the numbers and a plain-English reason. */
export interface LegalityFinding {
  rule: string;
  verdict: LegalityVerdict;
  actualMinutes: number;
  limitMinutes: number;
  message: string;
}

export interface RuleSetView {
  key: string;
  version: number;
  name: string;
  source: string;
  appliesTo: 'FLIGHT_CREW' | 'CABIN_CREW';
  isActive: boolean;
}

export interface CrewMemberView {
  id: string;
  staffNo: string;
  name: string;
  rank: CrewRank;
  base: string;
  qualifications: string[];
  /** Last valid day of the licence or medical. */
  licenceExpiry: string;
  /** The rule set their duties are checked against. */
  ruleSet: string;
}

export interface DutyLegView {
  legId: string;
  flightNo: string;
  origin: string;
  destination: string;
  originTimeZone: string;
  destinationTimeZone: string;
  aircraftType: string;
  std: string;
  sta: string;
  etd: string | null;
  eta: string | null;
  status: string;
  /** Minutes late against schedule (estimated or actual), 0 if on time. */
  delayMinutes: number;
}

/** One line on a roster: a pairing, standby or day off, with its live legality. */
export interface RosterDutyView {
  assignmentId: string;
  type: RosterDutyType;
  pairingId: string | null;
  pairingCode: string | null;
  label: string;
  /** Assignment window (UTC). For a pairing: report of the first duty to release of the last. */
  startAt: string;
  endAt: string;
  legs: DutyLegView[];
  /** Flight minutes across the pairing, using actual/estimated times. */
  flightMinutes: number;
  verdict: LegalityVerdict;
  /** Problems only (WARNING and ILLEGAL), worst first. Empty when LEGAL. */
  findings: LegalityFinding[];
  /** Crew have acknowledged this roster change. */
  acknowledged: boolean;
}

export interface CrewRosterView {
  crew: CrewMemberView;
  verdict: LegalityVerdict;
  duties: RosterDutyView[];
  /** Flight minutes in the 28 days before `to`, for the cumulative limit. */
  flightMinutes28d: number;
}

export interface RosterGridView {
  from: string;
  to: string;
  timeZone: string;
  crew: CrewRosterView[];
  summary: { legal: number; warning: number; illegal: number; openPositions: number };
}

export interface PairingView {
  id: string;
  code: string;
  base: string;
  startAt: string;
  endAt: string;
  /** Local date the pairing starts at base. */
  date: string;
  aircraftTypes: string[];
  legs: DutyLegView[];
  complement: Record<CrewRank, number>;
  assigned: Array<{ crewId: string; name: string; rank: CrewRank; assignmentId: string }>;
  open: Record<CrewRank, number>;
}

export interface AssignmentResult {
  duty: RosterDutyView;
  /** Other duties on the roster whose verdict changed because of this one. */
  affected: RosterDutyView[];
}

export interface RosterCheckResult {
  crewId: string;
  verdict: LegalityVerdict;
  /** The proposed duty, if any, as it would appear on the roster. */
  proposed: RosterDutyView | null;
  /** Every duty in the checked window with its verdict under the change. */
  duties: RosterDutyView[];
  /** Duties whose verdict differs from today's roster. */
  changed: Array<{
    assignmentId: string;
    label: string;
    from: LegalityVerdict;
    to: LegalityVerdict;
  }>;
}

export interface SwapView {
  id: string;
  status: SwapStatus;
  reason: string;
  assignmentId: string;
  pairingCode: string | null;
  label: string;
  startAt: string;
  endAt: string;
  from: { id: string; name: string; rank: CrewRank };
  to: { id: string; name: string; rank: CrewRank };
  /** Legality for the receiving crew member (re-checked live on every read). */
  verdict: LegalityVerdict;
  findings: LegalityFinding[];
  createdAt: string;
  decidedAt: string | null;
}
