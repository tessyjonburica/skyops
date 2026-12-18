import type {
  CrewContext,
  Duty,
  DutyResult,
  Finding,
  LegalityResult,
  RosterResult,
  RuleSet,
  Verdict,
} from './types.js';
import {
  addHours,
  daysBetweenDates,
  formatClock,
  formatDuration,
  formatWindow,
  localDateOf,
  localMinuteOfDay,
  minutesBetween,
  overlapMinutes,
} from './time.js';

const RANK: Record<Verdict, number> = { LEGAL: 0, WARNING: 1, ILLEGAL: 2 };

const worst = (findings: Finding[]): Verdict =>
  findings.reduce<Verdict>((acc, f) => (RANK[f.verdict] > RANK[acc] ? f.verdict : acc), 'LEGAL');

/** Upper-limit check: over the limit is illegal, within the margin is a warning. */
function upper(
  rule: Finding['rule'],
  actual: number,
  limit: number,
  margin: number,
  describe: (actual: string, limit: string) => string,
): Finding {
  const verdict: Verdict =
    actual > limit ? 'ILLEGAL' : limit - actual <= margin ? 'WARNING' : 'LEGAL';
  return {
    rule,
    verdict,
    actualMinutes: actual,
    limitMinutes: limit,
    message: describe(formatDuration(actual), formatDuration(limit)),
  };
}

/** Lower-limit check: under the minimum is illegal, just above it (within the margin) a warning. */
function lower(
  rule: Finding['rule'],
  actual: number,
  minimum: number,
  margin: number,
  describe: (actual: string, minimum: string) => string,
): Finding {
  return {
    rule,
    verdict: actual < minimum ? 'ILLEGAL' : actual - minimum <= margin ? 'WARNING' : 'LEGAL',
    actualMinutes: actual,
    limitMinutes: minimum,
    message: describe(formatDuration(actual), formatDuration(minimum)),
  };
}

const findBand = <T extends { fromMinute: number; toMinute: number }>(
  rows: T[],
  minute: number,
): T | undefined => rows.find((r) => minute >= r.fromMinute && minute <= r.toMinute);

/**
 * Checks whether a crew member may take on `proposed`, given their earlier duties.
 * Every finding explains itself in plain words so a scheduler can see exactly why.
 */
export function checkDuty(proposed: Duty, crew: CrewContext, rules: RuleSet): LegalityResult {
  const findings: Finding[] = [];
  const kind = proposed.kind ?? 'FLIGHT';
  const isCabin = rules.appliesTo === 'CABIN_CREW';
  const dutyWord = isCabin ? 'Duty' : 'FDP';
  const margin = rules.warningMarginMinutes;
  const fdpMinutes = minutesBetween(proposed.reportAt, proposed.releaseAt);

  if (fdpMinutes <= 0 || proposed.segments < 0 || proposed.flightMinutes < 0) {
    findings.push({
      rule: 'INVALID_DUTY',
      verdict: 'ILLEGAL',
      actualMinutes: fdpMinutes,
      limitMinutes: 0,
      message:
        'Duty release must be after report, and segments and flight time cannot be negative.',
    });
    return { verdict: 'ILLEGAL', findings, ruleSet: { id: rules.id, version: rules.version } };
  }

  const reportLocal = localMinuteOfDay(proposed.reportAt, crew.timeZone);
  const reportLabel = formatClock(reportLocal);
  const legs = Math.max(proposed.segments, 1);

  // 0. Who may fly it: aircraft-type qualifications and a valid licence or medical.
  if (crew.profile) findings.push(...profileFindings(proposed, crew, rules));

  // 0b. No two duties at once, and nothing on a rostered day off.
  for (const other of crew.history) {
    if (
      other !== proposed &&
      other.reportAt.getTime() < proposed.releaseAt.getTime() &&
      other.releaseAt.getTime() > proposed.reportAt.getTime()
    ) {
      findings.push({
        rule: 'OVERLAP',
        verdict: 'ILLEGAL',
        actualMinutes: overlapMinutes(
          other.reportAt,
          other.releaseAt,
          proposed.reportAt,
          proposed.releaseAt,
        ),
        limitMinutes: 0,
        message: `Overlaps ${other.label ?? 'another duty'} (${formatWindow(other.reportAt, other.releaseAt, crew.timeZone)}).`,
      });
    }
  }
  for (const b of crew.blocked ?? []) {
    if (
      b.startAt.getTime() < proposed.releaseAt.getTime() &&
      b.endAt.getTime() > proposed.reportAt.getTime()
    ) {
      findings.push({
        rule: 'DAY_OFF',
        verdict: 'ILLEGAL',
        actualMinutes: overlapMinutes(b.startAt, b.endAt, proposed.reportAt, proposed.releaseAt),
        limitMinutes: 0,
        message: `Falls on a rostered ${b.label} (${formatWindow(b.startAt, b.endAt, crew.timeZone)}).`,
      });
    }
  }

  // 1. Flight time in this duty, by local report time.
  if (rules.flightTimeTable && kind === 'FLIGHT') {
    const row = findBand(rules.flightTimeTable, reportLocal);
    if (row) {
      findings.push(
        upper(
          'FLIGHT_TIME',
          proposed.flightMinutes,
          row.maxHours * 60,
          margin,
          (a, l) => `Flight time would be ${a}; limit for a ${reportLabel} report is ${l}.`,
        ),
      );
    }
  }

  // 2. Flight duty period, by local start time and number of segments.
  const fdpRow = kind === 'STANDBY' ? undefined : findBand(rules.fdpTable, reportLocal);
  if (fdpRow) {
    const hours =
      fdpRow.maxHoursBySegments[Math.min(legs, fdpRow.maxHoursBySegments.length) - 1] ?? 0;
    const reduction = crew.acclimated === false ? rules.notAcclimatedReductionMinutes : 0;
    const limit = hours * 60 - reduction;
    findings.push(
      upper('FDP', fdpMinutes, limit, margin, (a, l) =>
        isCabin && rules.fdpTable.length === 1
          ? `Duty would be ${a}; limit is ${l}.`
          : `${dutyWord} would be ${a}; limit for a ${reportLabel} report with ${legs} ${legs === 1 ? 'leg' : 'legs'}${
              reduction ? ' (not acclimated)' : ''
            } is ${l}.`,
      ),
    );
  }

  const earlier = crew.history
    .filter((d) => d !== proposed && d.releaseAt.getTime() <= proposed.reportAt.getTime())
    .sort((a, b) => a.releaseAt.getTime() - b.releaseAt.getTime());

  // 3. Rest immediately before this duty.
  const previous = earlier.at(-1);
  if (previous) {
    const rest = minutesBetween(previous.releaseAt, proposed.reportAt);
    findings.push(
      lower(
        'REST',
        rest,
        rules.minRestMinutes,
        margin,
        (a, m) => `Rest before this duty would be ${a}; minimum is ${m}.`,
      ),
    );
  }

  // 4. Consecutive hours free of duty within the rolling window.
  if (rules.weeklyRest) {
    const { consecutiveHours, windowHours } = rules.weeklyRest;
    const windowStart = addHours(proposed.reportAt, -windowHours);
    const inWindow = earlier.filter((d) => d.releaseAt.getTime() > windowStart.getTime());
    let longestGap = 0;
    let cursor = windowStart;
    for (const d of inWindow) {
      const start = d.reportAt.getTime() > cursor.getTime() ? d.reportAt : cursor;
      longestGap = Math.max(longestGap, minutesBetween(cursor, start));
      if (d.releaseAt.getTime() > cursor.getTime()) cursor = d.releaseAt;
    }
    longestGap = Math.max(longestGap, minutesBetween(cursor, proposed.reportAt));
    findings.push(
      lower(
        'WEEKLY_REST',
        longestGap,
        consecutiveHours * 60,
        margin,
        (a, m) =>
          `Longest time off in the last ${windowHours}h would be ${a}; at least ${m} is required.`,
      ),
    );
  }

  // 5. Cumulative FDP over rolling windows ending at release of the proposed duty.
  //    Standby is duty for rest purposes but not a flight duty period.
  const earlierFdp = earlier.filter((d) => (d.kind ?? 'FLIGHT') !== 'STANDBY');
  for (const limit of kind === 'STANDBY' ? [] : rules.cumulativeFdp) {
    const windowEnd = proposed.releaseAt;
    const windowStart = addHours(windowEnd, -limit.windowHours);
    const total =
      fdpMinutes +
      earlierFdp.reduce(
        (sum, d) => sum + overlapMinutes(d.reportAt, d.releaseAt, windowStart, windowEnd),
        0,
      );
    findings.push(
      upper(
        'CUMULATIVE_FDP',
        total,
        limit.maxHours * 60,
        margin,
        (a, l) =>
          `${isCabin ? 'Duty' : 'FDP'} in the last ${limit.windowHours}h would total ${a}; limit is ${l}.`,
      ),
    );
  }

  // 6. Cumulative flight time, counting each earlier duty whose report falls in the window.
  for (const limit of kind === 'FLIGHT' ? rules.cumulativeFlightTime : []) {
    const windowStart = addHours(proposed.releaseAt, -limit.windowHours);
    const total =
      proposed.flightMinutes +
      earlier
        .filter((d) => d.reportAt.getTime() >= windowStart.getTime())
        .reduce((sum, d) => sum + d.flightMinutes, 0);
    findings.push(
      upper(
        'CUMULATIVE_FLIGHT_TIME',
        total,
        limit.maxHours * 60,
        margin,
        (a, l) =>
          `Flight time in the last ${windowLabel(limit.windowHours)} would total ${a}; limit is ${l}.`,
      ),
    );
  }

  return { verdict: worst(findings), findings, ruleSet: { id: rules.id, version: rules.version } };
}

/** Qualification for every type flown, and a licence or medical valid through the duty. */
function profileFindings(proposed: Duty, crew: CrewContext, rules: RuleSet): Finding[] {
  const profile = crew.profile;
  if (!profile) return [];
  const findings: Finding[] = [];
  const held = new Set(profile.qualifications.map((q) => q.toUpperCase()));
  const types =
    (proposed.kind ?? 'FLIGHT') === 'FLIGHT' ? [...new Set(proposed.aircraftTypes ?? [])] : [];
  for (const type of types) {
    const ok = held.has(type.toUpperCase());
    findings.push({
      rule: 'QUALIFICATION',
      verdict: ok ? 'LEGAL' : 'ILLEGAL',
      actualMinutes: 0,
      limitMinutes: 0,
      message: ok
        ? `Qualified on ${type}.`
        : `Not qualified on ${type}; holds ${profile.qualifications.join(', ') || 'no type ratings'}.`,
    });
  }

  const expiry = profile.licenceExpiry.toISOString().slice(0, 10);
  const lastDay = localDateOf(proposed.releaseAt, crew.timeZone);
  const daysLeft = daysBetweenDates(lastDay, expiry);
  const warnDays = rules.licenceWarningDays ?? 7;
  findings.push({
    rule: 'LICENCE',
    verdict: daysLeft < 0 ? 'ILLEGAL' : daysLeft <= warnDays ? 'WARNING' : 'LEGAL',
    actualMinutes: daysLeft * 24 * 60,
    limitMinutes: 0,
    message:
      daysLeft < 0
        ? `Licence or medical expired on ${expiry}, before this duty ends on ${lastDay}.`
        : `Licence or medical expires on ${expiry}, ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} after this duty.`,
  });
  return findings;
}

const windowLabel = (hours: number): string =>
  hours % 24 === 0 && hours >= 24 * 28 ? `${hours / 24} days` : `${hours}h`;

/**
 * Checks every duty of a roster in time order. Each duty is judged against everything before it
 * (rest, cumulative limits) and against every other duty (overlaps), so adding one pairing can
 * show which later duty it would make illegal.
 */
export function checkRoster(duties: Duty[], crew: CrewContext, rules: RuleSet): RosterResult {
  const ordered = [...duties].sort((a, b) => a.reportAt.getTime() - b.reportAt.getTime());
  const results: DutyResult[] = ordered.map((duty) => {
    const others = [...crew.history, ...ordered.filter((d) => d !== duty)];
    const r = checkDuty(duty, { ...crew, history: others }, rules);
    return { ...r, dutyId: duty.id, label: duty.label };
  });
  return {
    verdict: results.reduce<Verdict>(
      (acc, r) => (RANK[r.verdict] > RANK[acc] ? r.verdict : acc),
      'LEGAL',
    ),
    duties: results,
    ruleSet: { id: rules.id, version: rules.version },
  };
}

/** Convenience: only the findings that need attention, worst first. */
export const problems = (result: LegalityResult): Finding[] =>
  result.findings
    .filter((f) => f.verdict !== 'LEGAL')
    .sort((a, b) => RANK[b.verdict] - RANK[a.verdict]);
