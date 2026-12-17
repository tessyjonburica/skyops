import type { RuleSet } from './types.js';

const h = (hhmm: string): number => {
  const [hh, mm] = hhmm.split(':').map(Number);
  return (hh ?? 0) * 60 + (mm ?? 0);
};

/**
 * Default flight-crew rule set, based on US 14 CFR Part 117 for unaugmented, lineholder operations
 * (Tables A and B, §117.23 cumulative limits, §117.25 rest).
 * Simplified: no augmented crews, no split duty, no reserve-specific limits, no extensions.
 * Source: https://www.ecfr.gov/current/title-14/chapter-I/subchapter-G/part-117
 */
export const FAA_PART_117_SIMPLIFIED: RuleSet = {
  id: 'faa-117-simplified',
  name: 'FAA Part 117 (simplified)',
  version: 1,
  source:
    '14 CFR Part 117 Tables A and B, §117.23 and §117.25; unaugmented lineholders only, no extensions.',
  appliesTo: 'FLIGHT_CREW',
  flightTimeTable: [
    { fromMinute: h('00:00'), toMinute: h('04:59'), maxHours: 8 },
    { fromMinute: h('05:00'), toMinute: h('19:59'), maxHours: 9 },
    { fromMinute: h('20:00'), toMinute: h('23:59'), maxHours: 8 },
  ],
  fdpTable: [
    { fromMinute: h('00:00'), toMinute: h('03:59'), maxHoursBySegments: [9, 9, 9, 9, 9, 9, 9] },
    { fromMinute: h('04:00'), toMinute: h('04:59'), maxHoursBySegments: [10, 10, 10, 10, 9, 9, 9] },
    {
      fromMinute: h('05:00'),
      toMinute: h('05:59'),
      maxHoursBySegments: [12, 12, 12, 12, 11.5, 11, 10.5],
    },
    {
      fromMinute: h('06:00'),
      toMinute: h('06:59'),
      maxHoursBySegments: [13, 13, 12, 12, 11.5, 11, 10.5],
    },
    {
      fromMinute: h('07:00'),
      toMinute: h('11:59'),
      maxHoursBySegments: [14, 14, 13, 13, 12.5, 12, 11.5],
    },
    {
      fromMinute: h('12:00'),
      toMinute: h('12:59'),
      maxHoursBySegments: [13, 13, 13, 13, 12.5, 12, 11.5],
    },
    {
      fromMinute: h('13:00'),
      toMinute: h('16:59'),
      maxHoursBySegments: [12, 12, 12, 12, 11.5, 11, 10.5],
    },
    {
      fromMinute: h('17:00'),
      toMinute: h('21:59'),
      maxHoursBySegments: [12, 12, 11, 11, 10, 9, 9],
    },
    { fromMinute: h('22:00'), toMinute: h('22:59'), maxHoursBySegments: [11, 11, 10, 10, 9, 9, 9] },
    { fromMinute: h('23:00'), toMinute: h('23:59'), maxHoursBySegments: [10, 10, 10, 9, 9, 9, 9] },
  ],
  notAcclimatedReductionMinutes: 30,
  minRestMinutes: 10 * 60,
  weeklyRest: { consecutiveHours: 30, windowHours: 168 },
  cumulativeFdp: [
    { windowHours: 168, maxHours: 60 },
    { windowHours: 672, maxHours: 190 },
  ],
  cumulativeFlightTime: [
    { windowHours: 672, maxHours: 100 },
    { windowHours: 365 * 24, maxHours: 1000 },
  ],
  warningMarginMinutes: 60,
};

/**
 * Placeholder cabin-crew rule set: a flat duty limit and minimum rest.
 * Not taken from a specific regulation; replace with a sourced set before relying on it.
 */
export const CABIN_CREW_BASIC: RuleSet = {
  id: 'cabin-basic',
  name: 'Cabin crew (placeholder)',
  version: 1,
  source: 'Placeholder values for the demo; not a specific regulation.',
  appliesTo: 'CABIN_CREW',
  fdpTable: [{ fromMinute: 0, toMinute: h('23:59'), maxHoursBySegments: [14] }],
  notAcclimatedReductionMinutes: 0,
  minRestMinutes: 10 * 60,
  cumulativeFdp: [{ windowHours: 168, maxHours: 60 }],
  cumulativeFlightTime: [],
  warningMarginMinutes: 60,
};

export const RULE_SETS: Record<string, RuleSet> = {
  [FAA_PART_117_SIMPLIFIED.id]: FAA_PART_117_SIMPLIFIED,
  [CABIN_CREW_BASIC.id]: CABIN_CREW_BASIC,
};
