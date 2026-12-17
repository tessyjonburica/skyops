/** A block of work: from report time to release time. */
export interface Duty {
  id?: string;
  reportAt: Date;
  releaseAt: Date;
  /** Minutes actually flown (block time) during this duty. 0 for reserve or deadhead. */
  flightMinutes: number;
  /** Number of flight segments (legs) flown as operating crew. */
  segments: number;
}

/** A local-time band, in minutes after midnight: [fromMinute, toMinute]. */
export interface TimeBand {
  fromMinute: number;
  toMinute: number;
}

export interface FlightTimeLimitRow extends TimeBand {
  maxHours: number;
}

export interface FdpLimitRow extends TimeBand {
  /** Max FDP hours for 1, 2, 3 … segments; the last value applies to all higher counts. */
  maxHoursBySegments: number[];
}

export interface RollingLimit {
  windowHours: number;
  maxHours: number;
}

/** A versioned, data-driven set of limits. Stored as JSON in the database in the app. */
export interface RuleSet {
  id: string;
  name: string;
  version: number;
  /** Short note on where the numbers come from and what was simplified. */
  source: string;
  appliesTo: 'FLIGHT_CREW' | 'CABIN_CREW';
  /** Max flight time in one duty, by local report time. Omit to skip the check. */
  flightTimeTable?: FlightTimeLimitRow[];
  /** Max flight duty period, by local start time and segments. */
  fdpTable: FdpLimitRow[];
  /** Minutes taken off the FDP limit when the crew member is not acclimated. */
  notAcclimatedReductionMinutes: number;
  /** Minimum rest immediately before a duty. */
  minRestMinutes: number;
  /** At least this many consecutive hours free of duty in the window. Omit to skip. */
  weeklyRest?: { consecutiveHours: number; windowHours: number };
  cumulativeFdp: RollingLimit[];
  cumulativeFlightTime: RollingLimit[];
  /** A result within this many minutes of a limit is reported as a warning. */
  warningMarginMinutes: number;
}

export interface CrewContext {
  /** IANA time zone the crew member is acclimated to, usually their base. */
  timeZone: string;
  acclimated?: boolean;
  /** Earlier duties, any order. Only those before the proposed duty are used. */
  history: Duty[];
}

export type Verdict = 'LEGAL' | 'WARNING' | 'ILLEGAL';

export interface Finding {
  rule:
    | 'FLIGHT_TIME'
    | 'FDP'
    | 'REST'
    | 'WEEKLY_REST'
    | 'CUMULATIVE_FDP'
    | 'CUMULATIVE_FLIGHT_TIME'
    | 'INVALID_DUTY';
  verdict: Verdict;
  /** Actual value in minutes (or hours where noted in the message). */
  actualMinutes: number;
  limitMinutes: number;
  message: string;
}

export interface LegalityResult {
  verdict: Verdict;
  findings: Finding[];
  ruleSet: { id: string; version: number };
}
