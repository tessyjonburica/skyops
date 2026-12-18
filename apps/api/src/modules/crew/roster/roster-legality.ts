import {
  isFlightCrew,
  type CrewMemberView,
  type CrewRank,
  type DutyLegView,
  type LegalityFinding,
  type LegalityVerdict,
  type RosterDutyType,
  type RosterDutyView,
  type WhatIfDelay,
} from '@skyops/domain';
import {
  arrivalOf,
  checkRoster,
  departureOf,
  dutiesFromLegs,
  problems,
  type BlockedPeriod,
  type Duty,
  type LegTimes,
  type RuleSet,
} from '@skyops/legality';
import type { LegSummary } from '../../schedule/index.js';

/*
 * Pure roster evaluation: crew member + assignments + leg times → a verdict and plain reasons
 * per assignment. No database here, so the API, the seed and the delay re-check share it.
 */

export interface CrewRecord {
  id: string;
  staffNo: string;
  firstName: string;
  lastName: string;
  rank: CrewRank;
  baseIata: string;
  qualifications: string[];
  licenceExpiry: Date;
}

export interface AssignmentRecord {
  id: string;
  crewId: string;
  dutyType: RosterDutyType;
  startAt: Date;
  endAt: Date;
  acknowledgedAt: Date | null;
  pairing: { id: string; code: string; legIds: string[] } | null;
}

export interface ActiveRules {
  flightCrew: RuleSet;
  cabinCrew: RuleSet;
}

const RANK: Record<LegalityVerdict, number> = {
  LEGAL: 0,
  WARNING: 1,
  ILLEGAL: 2,
};

export const worstOf = (verdicts: LegalityVerdict[]): LegalityVerdict =>
  verdicts.reduce<LegalityVerdict>(
    (a, v) => (RANK[v] > RANK[a] ? v : a),
    'LEGAL',
  );

export const rulesFor = (rank: CrewRank, rules: ActiveRules): RuleSet =>
  isFlightCrew(rank) ? rules.flightCrew : rules.cabinCrew;

export const crewName = (c: Pick<CrewRecord, 'firstName' | 'lastName'>) =>
  `${c.firstName} ${c.lastName}`;

export function crewView(c: CrewRecord, rules: ActiveRules): CrewMemberView {
  return {
    id: c.id,
    staffNo: c.staffNo,
    name: crewName(c),
    rank: c.rank,
    base: c.baseIata,
    qualifications: c.qualifications,
    licenceExpiry: c.licenceExpiry.toISOString().slice(0, 10),
    ruleSet: rulesFor(c.rank, rules).name,
  };
}

/** Leg times with any what-if delays applied (delay counted from schedule). */
export function applyDelays(
  legs: Map<string, LegSummary>,
  delays: WhatIfDelay[],
): Map<string, LegSummary> {
  if (delays.length === 0) return legs;
  const next = new Map(legs);
  for (const d of delays) {
    const leg = legs.get(d.legId);
    if (!leg) continue;
    next.set(d.legId, {
      ...leg,
      etd: new Date(leg.std.getTime() + d.minutes * 60_000),
      eta: new Date(leg.sta.getTime() + d.minutes * 60_000),
    });
  }
  return next;
}

const toLegTimes = (l: LegSummary, deadhead: boolean): LegTimes => ({
  id: l.id,
  flightNo: l.flightNo,
  aircraftType: l.aircraftType,
  std: l.std,
  sta: l.sta,
  etd: l.etd,
  eta: l.eta,
  atd: l.atd,
  ata: l.ata,
  deadhead,
});

export function legView(l: LegSummary): DutyLegView {
  const lt = toLegTimes(l, false);
  const delay = Math.max(
    0,
    Math.round((departureOf(lt).getTime() - l.std.getTime()) / 60_000),
  );
  return {
    legId: l.id,
    flightNo: l.flightNo,
    origin: l.origin,
    destination: l.destination,
    originTimeZone: l.originTimeZone,
    destinationTimeZone: l.destinationTimeZone,
    aircraftType: l.aircraftType,
    std: l.std.toISOString(),
    sta: l.sta.toISOString(),
    etd: l.etd?.toISOString() ?? null,
    eta: (l.eta ?? (delay > 0 ? arrivalOf(lt) : null))?.toISOString() ?? null,
    status: l.status,
    delayMinutes: delay,
  };
}

/** The legs of an assignment's pairing, in order; a leg missing from `legs` is skipped. */
const pairingLegs = (a: AssignmentRecord, legs: Map<string, LegSummary>) =>
  (a.pairing?.legIds ?? [])
    .map((id) => legs.get(id))
    .filter((l): l is LegSummary => l !== undefined);

/** The engine duties of one assignment (a pairing can hold several, split at layovers). */
export function dutiesOf(
  a: AssignmentRecord,
  legs: Map<string, LegSummary>,
): Duty[] {
  if (a.dutyType === 'OFF') return [];
  if (a.dutyType === 'STANDBY' || !a.pairing) {
    return [
      {
        id: `${a.id}#0`,
        kind: 'STANDBY',
        label: 'Standby',
        reportAt: a.startAt,
        releaseAt: a.endAt,
        flightMinutes: 0,
        segments: 0,
      },
    ];
  }
  const deadhead = a.dutyType === 'DEADHEAD';
  return dutiesFromLegs(
    pairingLegs(a, legs).map((l) => toLegTimes(l, deadhead)),
  ).map((d, i) => ({
    ...d,
    id: `${a.id}#${i}`,
    label: `${a.pairing?.code ?? ''} ${d.label ?? ''}`.trim(),
  }));
}

export interface RosterEvaluation {
  verdict: LegalityVerdict;
  duties: Map<string, RosterDutyView>;
}

/**
 * Checks every assignment of one crew member against the rule set for their rank.
 * `assignments` should include the 28 days before the period of interest, so cumulative limits
 * see the history.
 */
export function evaluateRoster(input: {
  crew: CrewRecord;
  timeZone: string;
  rules: ActiveRules;
  assignments: AssignmentRecord[];
  legs: Map<string, LegSummary>;
}): RosterEvaluation {
  const { crew, timeZone, assignments, legs } = input;
  const rules = rulesFor(crew.rank, input.rules);

  const duties: Duty[] = [];
  const blocked: BlockedPeriod[] = [];
  for (const a of assignments) {
    if (a.dutyType === 'OFF') {
      blocked.push({ startAt: a.startAt, endAt: a.endAt, label: 'day off' });
    } else {
      duties.push(...dutiesOf(a, legs));
    }
  }

  const result = checkRoster(
    duties,
    {
      timeZone,
      history: [],
      blocked,
      profile: {
        qualifications: crew.qualifications,
        licenceExpiry: crew.licenceExpiry,
      },
    },
    rules,
  );

  const byAssignment = new Map<
    string,
    {
      verdicts: LegalityVerdict[];
      findings: LegalityFinding[];
      labels: string[];
    }
  >();
  const assignmentOf = (dutyId: string | undefined) =>
    (dutyId ?? '').split('#')[0] ?? '';
  const dutyCount = new Map<string, number>();
  for (const d of duties) {
    const id = assignmentOf(d.id);
    dutyCount.set(id, (dutyCount.get(id) ?? 0) + 1);
  }
  for (const r of result.duties) {
    const id = assignmentOf(r.dutyId);
    const entry = byAssignment.get(id) ?? {
      verdicts: [],
      findings: [],
      labels: [],
    };
    entry.verdicts.push(r.verdict);
    entry.labels.push(r.label ?? '');
    // A pairing with a layover has several duties: say which one a problem belongs to.
    const prefix =
      (dutyCount.get(id) ?? 0) > 1 && r.label
        ? `${r.label.split(' ').at(-1)}: `
        : '';
    entry.findings.push(
      ...problems(r).map((f) => ({ ...f, message: `${prefix}${f.message}` })),
    );
    byAssignment.set(id, entry);
  }

  const views = new Map<string, RosterDutyView>();
  for (const a of assignments) {
    const own = byAssignment.get(a.id);
    const mine = duties.filter((d) => d.id?.startsWith(`${a.id}#`));
    const pLegs = pairingLegs(a, legs);
    const findings = dedupe(own?.findings ?? []).sort(
      (x, y) => RANK[y.verdict] - RANK[x.verdict],
    );
    views.set(a.id, {
      assignmentId: a.id,
      type: a.dutyType,
      pairingId: a.pairing?.id ?? null,
      pairingCode: a.pairing?.code ?? null,
      label: label(a, pLegs),
      startAt: (mine[0]?.reportAt ?? a.startAt).toISOString(),
      endAt: (mine.at(-1)?.releaseAt ?? a.endAt).toISOString(),
      legs: pLegs.map(legView),
      flightMinutes: mine.reduce((s, d) => s + d.flightMinutes, 0),
      verdict: worstOf(own?.verdicts ?? []),
      findings,
      acknowledged: a.acknowledgedAt !== null,
    });
  }
  return { verdict: result.verdict, duties: views };
}

function label(a: AssignmentRecord, legs: LegSummary[]): string {
  if (a.dutyType === 'OFF') return 'Day off';
  if (a.dutyType === 'STANDBY') return 'Standby';
  if (legs.length === 0) return a.pairing?.code ?? 'Pairing';
  const stations = [legs[0]?.origin, ...legs.map((l) => l.destination)];
  return `${a.dutyType === 'DEADHEAD' ? 'DH ' : ''}${stations.join('–')}`;
}

/** The same rule and message can come from two duties of one pairing: keep one. */
function dedupe(findings: LegalityFinding[]): LegalityFinding[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const key = `${f.rule}|${f.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Problems as stored on the assignment row (JSON), worst first. */
export const storedFindings = (v: RosterDutyView) =>
  v.findings.map(({ rule, verdict, actualMinutes, limitMinutes, message }) => ({
    rule,
    verdict,
    actualMinutes,
    limitMinutes,
    message,
  }));
