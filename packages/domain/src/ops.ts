import { z } from 'zod';
import { LegalityVerdict } from './crew.js';
import { LegStatus } from './statuses.js';

/*
 * Operations control centre (Phase 3): the day-of-operations board, KPIs, alerts, gates,
 * turnarounds and the live position feed. Shapes shared by the API and the web app.
 */

const isoDate = z.iso.date({ error: 'Use a date like 2027-01-15' });
const iata = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, { error: 'Use a 3-letter airport code' });

/** GET /ops/legs?date&status&airport */
export const OpsLegsQuery = z.object({
  /** Service date (local at origin). */
  date: isoDate,
  status: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').filter(Boolean) : undefined))
    .pipe(z.array(LegStatus).optional()),
  /** Only legs departing from or arriving at this airport. */
  airport: iata.optional(),
});
export type OpsLegsQuery = z.infer<typeof OpsLegsQuery>;

/** GET /ops/kpis, /ops/alerts, /ops/turnarounds: one service date, optionally one airport. */
export const OpsDayQuery = z.object({ date: isoDate, airport: iata.optional() });
export type OpsDayQuery = z.infer<typeof OpsDayQuery>;

/** Statuses a controller can set by hand (delay has its own action; arrival times come from ops). */
export const ManualLegStatus = z.enum([
  'BOARDING',
  'DEPARTED',
  'AIRBORNE',
  'LANDED',
  'ARRIVED',
  'CANCELLED',
  'DIVERTED',
]);
export type ManualLegStatus = z.infer<typeof ManualLegStatus>;

/** PATCH /ops/legs/:id/status */
export const LegStatusChange = z
  .object({
    status: ManualLegStatus,
    /** Why (required to cancel or divert). */
    cause: z.string().trim().min(3).max(120).optional(),
    /** Alternate airport, for DIVERTED. */
    divertTo: iata.optional(),
    /** The leg's version the controller saw (optimistic locking). */
    version: z.number().int().min(0).optional(),
  })
  .refine((v) => v.status !== 'DIVERTED' || v.divertTo !== undefined, {
    error: 'Choose the alternate airport',
    path: ['divertTo'],
  })
  .refine((v) => !['CANCELLED', 'DIVERTED'].includes(v.status) || v.cause !== undefined, {
    error: 'Give a reason',
    path: ['cause'],
  });
export type LegStatusChange = z.infer<typeof LegStatusChange>;

/** PATCH /ops/legs/:id/gate: a gate code at the departure airport, or null to clear it. */
export const LegGateChange = z.object({
  gate: z.string().trim().toUpperCase().min(1).max(6).nullable(),
  version: z.number().int().min(0).optional(),
});
export type LegGateChange = z.infer<typeof LegGateChange>;

/** POST /ops/gates/auto-assign?date&airport */
export const GateAutoAssignQuery = z.object({ date: isoDate, airport: iata.optional() });
export type GateAutoAssignQuery = z.infer<typeof GateAutoAssignQuery>;

/** Minutes late that count as a delay for KPIs (industry D15). */
export const ON_TIME_TOLERANCE_MIN = 15;

/** A flight on the ops board. Times are ISO instants (UTC); the UI shows local and UTC. */
export interface OpsLegView {
  id: string;
  flightNo: string;
  serviceDate: string;
  origin: string;
  destination: string;
  originTimeZone: string;
  destinationTimeZone: string;
  status: LegStatus;
  std: string;
  sta: string;
  etd: string | null;
  eta: string | null;
  atd: string | null;
  ata: string | null;
  /** Departure delay in minutes (best estimate), 0 when on time. */
  delayMin: number;
  tail: string | null;
  aircraftType: string;
  gate: string | null;
  seatsTotal: number;
  /** Seats sold (booked passengers with a seat). */
  booked: number;
  /** Worst crew legality on this leg, or null when no crew is rostered. */
  crewLegality: LegalityVerdict | null;
  /** Crew rostered on the leg. */
  crewCount: number;
  version: number;
}

export interface OpsKpis {
  date: string;
  flights: number;
  /** Share of departed flights that left within 15 minutes of schedule, or null before any left. */
  onTimePct: number | null;
  departed: number;
  delayed: number;
  cancelled: number;
  diverted: number;
  /** Average departure delay of delayed flights, minutes. */
  avgDelayMin: number;
  /** Seats sold ÷ seats offered on flights that operate, or null with no seats. */
  loadFactorPct: number | null;
  /** Booked passengers on delayed, cancelled or diverted flights. */
  passengersAffected: number;
}

export const AlertKind = z.enum([
  'DELAY',
  'CANCELLED',
  'DIVERTED',
  'GATE_CONFLICT',
  'NO_GATE',
  'CREW_ILLEGAL',
  'TURNAROUND_SHORT',
  'NO_AIRCRAFT',
]);
export type AlertKind = z.infer<typeof AlertKind>;

export interface OpsAlert {
  /** Stable for the same problem, so the UI can keep its place. */
  id: string;
  kind: AlertKind;
  severity: 'critical' | 'warning' | 'info';
  legId: string;
  flightNo: string;
  title: string;
  detail: string;
}

/** Why a gate allocation is a problem. */
export const GateIssueKind = z.enum(['OVERLAP', 'SIZE', 'INACTIVE']);
export type GateIssueKind = z.infer<typeof GateIssueKind>;

export interface GateIssue {
  kind: GateIssueKind;
  legId: string;
  /** The other flight, for an overlap. */
  otherLegId?: string;
  message: string;
}

/** A flight's time on a gate. */
export interface GateSlotView {
  legId: string;
  flightNo: string;
  destination: string;
  tail: string | null;
  aircraftType: string;
  status: LegStatus;
  /** On stand from (inbound arrival, or 60 min before departure) to departure. */
  from: string;
  to: string;
}

export interface GateView {
  code: string;
  size: 'NARROW_BODY' | 'WIDE_BODY';
  isActive: boolean;
  slots: GateSlotView[];
}

export interface GatePlanView {
  airport: string;
  date: string;
  timeZone: string;
  gates: GateView[];
  /** Departures with no gate yet. */
  unassigned: GateSlotView[];
  issues: GateIssue[];
}

export interface GateAutoAssignResult {
  airport: string;
  date: string;
  changed: number;
  /** Flights no gate could take. */
  unassigned: string[];
}

export const TurnaroundTask = z.enum(['DEBOARD', 'CLEAN', 'CATER', 'FUEL', 'BOARD']);
export type TurnaroundTask = z.infer<typeof TurnaroundTask>;

export interface TurnaroundTaskView {
  task: TurnaroundTask;
  plannedStart: string;
  plannedEnd: string;
  /** Current estimate (from the inbound's real or estimated arrival). */
  estStart: string;
  estEnd: string;
  actualStart: string | null;
  actualEnd: string | null;
  /** Ends after its planned end. */
  overrun: boolean;
}

/** One aircraft turn at an airport: inbound arrival to outbound departure. */
export interface TurnaroundView {
  airport: string;
  inbound: { legId: string; flightNo: string; arrival: string; scheduledArrival: string } | null;
  outbound: {
    legId: string;
    flightNo: string;
    departure: string;
    scheduledDeparture: string;
    status: LegStatus;
  };
  minTurnaroundMin: number;
  /** Ground time available between estimated arrival and estimated departure. */
  groundMin: number;
  /** Ground time is below the type's minimum. */
  short: boolean;
  tasks: TurnaroundTaskView[];
}

/** One row of the turnaround Gantt: an aircraft and its day. */
export interface AircraftDayView {
  tail: string;
  aircraftType: string;
  legs: Array<{
    legId: string;
    flightNo: string;
    origin: string;
    destination: string;
    status: LegStatus;
    std: string;
    sta: string;
    /** Best current times: actual, else estimated, else scheduled. */
    dep: string;
    arr: string;
    delayMin: number;
  }>;
  turnarounds: TurnaroundView[];
}

export interface TurnaroundBoardView {
  date: string;
  from: string;
  to: string;
  aircraft: AircraftDayView[];
}

/** Live feed: OpenSky when watched and available, otherwise recorded replay. */
export const FeedMode = z.enum(['live', 'replay']);
export type FeedMode = z.infer<typeof FeedMode>;

/** POST /ops/feed */
export const FeedChange = z.object({ mode: FeedMode });
export type FeedChange = z.infer<typeof FeedChange>;

export interface FeedStatus {
  /** What the controller chose. */
  mode: FeedMode;
  /** What is actually feeding the map (live falls back to replay on errors or no credits). */
  source: 'opensky' | 'replay' | 'idle';
  /** Whether OpenSky credentials are configured (anonymous access otherwise). */
  authenticated: boolean;
  watchers: number;
  lastPollAt: string | null;
  lastError: string | null;
  /** Credits OpenSky says remain today, from its rate-limit header. */
  creditsRemaining: number | null;
  /** Credits used since the API started. */
  creditsUsed: number;
  /** When polling resumes after a 429. */
  backoffUntil: string | null;
  /** Real aircraft in the box at the last poll. */
  aircraft: number;
  /** The replay file is the bundled synthetic sample, not a recording (the UI says so). */
  replaySynthetic: boolean;
}

/** One aircraft on the map. */
export interface PositionView {
  icao24: string;
  callsign: string | null;
  lat: number;
  lon: number;
  altitudeM: number | null;
  speedMs: number | null;
  heading: number | null;
  onGround: boolean;
  observedAt: string;
  /** Where it came from: OpenSky now, recorded replay, or SkyOps's own simulated flights. */
  source: 'opensky' | 'replay' | 'simulated';
  /** The SkyOps leg it is matched to, if any. */
  legId: string | null;
  flightNo: string | null;
}

/** Socket.IO `positions.updated` payload. */
export interface PositionsUpdate {
  at: string;
  feed: FeedStatus;
  positions: PositionView[];
}
