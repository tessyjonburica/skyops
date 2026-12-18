/**
 * What kind of duty a block of work is. FLIGHT counts toward every limit; DEADHEAD (positioning
 * as a passenger) counts as duty but not flight time; STANDBY (reserve at the airport or at home)
 * needs rest before it but is not a flight duty period.
 */
export type DutyKind = 'FLIGHT' | 'DEADHEAD' | 'STANDBY';

/** A block of work: from report time to release time. */
export interface Duty {
  id?: string;
  /** Default FLIGHT. */
  kind?: DutyKind;
  /** Short label for messages, for example "SKO100–103" or "Standby". */
  label?: string;
  /** Aircraft types flown as operating crew; each needs a qualification. */
  aircraftTypes?: string[];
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
  /** Warn when the licence or medical runs out within this many days after a duty. Default 7. */
  licenceWarningDays?: number;
}

/** What the engine needs to know about the person, beyond their duties. */
export interface CrewProfile {
  /** Aircraft type codes they hold a valid qualification on, for example ["B738", "B735"]. */
  qualifications: string[];
  /** Last day (UTC date) the licence or medical is valid. */
  licenceExpiry: Date;
}

/** A blocked period, such as a rostered day off, that no duty may overlap. */
export interface BlockedPeriod {
  startAt: Date;
  endAt: Date;
  label: string;
}

export interface CrewContext {
  /** IANA time zone the crew member is acclimated to, usually their base. */
  timeZone: string;
  acclimated?: boolean;
  /** Earlier duties, any order. Only those before the proposed duty are used. */
  history: Duty[];
  /** Qualifications and licence. Omit to skip those checks. */
  profile?: CrewProfile;
  /** Days off and other periods no duty may overlap. */
  blocked?: BlockedPeriod[];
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
    | 'QUALIFICATION'
    | 'LICENCE'
    | 'OVERLAP'
    | 'DAY_OFF'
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

/** The verdict for one duty of a roster. */
export interface DutyResult extends LegalityResult {
  dutyId?: string;
  label?: string;
}

/** The verdict for a whole roster: the worst duty decides. */
export interface RosterResult {
  verdict: Verdict;
  duties: DutyResult[];
  ruleSet: { id: string; version: number };
}
