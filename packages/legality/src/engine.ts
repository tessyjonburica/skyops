import type { CrewContext, Duty, Finding, LegalityResult, RuleSet, Verdict } from './types.js';
import {
  addHours,
  formatClock,
  formatDuration,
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

/** Lower-limit check: under the minimum is illegal. */
function lower(
  rule: Finding['rule'],
  actual: number,
  minimum: number,
  describe: (actual: string, minimum: string) => string,
): Finding {
  return {
    rule,
    verdict: actual < minimum ? 'ILLEGAL' : 'LEGAL',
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

  // 1. Flight time in this duty, by local report time.
  if (rules.flightTimeTable) {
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
  const fdpRow = findBand(rules.fdpTable, reportLocal);
  if (fdpRow) {
    const hours =
      fdpRow.maxHoursBySegments[Math.min(legs, fdpRow.maxHoursBySegments.length) - 1] ?? 0;
    const reduction = crew.acclimated === false ? rules.notAcclimatedReductionMinutes : 0;
    const limit = hours * 60 - reduction;
    findings.push(
      upper(
        'FDP',
        fdpMinutes,
        limit,
        margin,
        (a, l) =>
          `FDP would be ${a}; limit for a ${reportLabel} report with ${legs} ${legs === 1 ? 'leg' : 'legs'}${
            reduction ? ' (not acclimated)' : ''
          } is ${l}.`,
      ),
    );
  }

  const earlier = crew.history
    .filter((d) => d.releaseAt.getTime() <= proposed.reportAt.getTime())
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
        (a, m) =>
          `Longest time off in the last ${windowHours}h would be ${a}; at least ${m} is required.`,
      ),
    );
  }

  // 5. Cumulative FDP over rolling windows ending at release of the proposed duty.
  for (const limit of rules.cumulativeFdp) {
    const windowEnd = proposed.releaseAt;
    const windowStart = addHours(windowEnd, -limit.windowHours);
    const total =
      fdpMinutes +
      earlier.reduce(
        (sum, d) => sum + overlapMinutes(d.reportAt, d.releaseAt, windowStart, windowEnd),
        0,
      );
    findings.push(
      upper(
        'CUMULATIVE_FDP',
        total,
        limit.maxHours * 60,
        margin,
        (a, l) => `Duty in the last ${limit.windowHours}h would total ${a}; limit is ${l}.`,
      ),
    );
  }

  // 6. Cumulative flight time, counting each earlier duty whose report falls in the window.
  for (const limit of rules.cumulativeFlightTime) {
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
        (a, l) => `Flight time in the last ${limit.windowHours}h would total ${a}; limit is ${l}.`,
      ),
    );
  }

  return { verdict: worst(findings), findings, ruleSet: { id: rules.id, version: rules.version } };
}

/** Convenience: only the findings that need attention, worst first. */
export const problems = (result: LegalityResult): Finding[] =>
  result.findings
    .filter((f) => f.verdict !== 'LEGAL')
    .sort((a, b) => RANK[b.verdict] - RANK[a.verdict]);
