import { localDate } from '@skyops/domain';
import type { LegSummary } from '../../schedule/index.js';

/*
 * Pairings: the sequences of legs a crew flies, starting and ending at base. Built from simple
 * templates over the SkyOps Air schedule rather than an optimiser (spec: explainable heuristics).
 */

export interface PairingTemplate {
  base: string;
  /** Flight numbers in order; each next leg is the first one that leaves after the previous arrives. */
  flights: string[];
}

export const PAIRING_TEMPLATES: PairingTemplate[] = [
  { base: 'LOS', flights: ['SKO100', 'SKO101', 'SKO102', 'SKO103'] },
  { base: 'LOS', flights: ['SKO104', 'SKO105'] },
  { base: 'LOS', flights: ['SKO110', 'SKO111'] },
  { base: 'LOS', flights: ['SKO112', 'SKO113'] },
  { base: 'LOS', flights: ['SKO120', 'SKO121'] },
  { base: 'LOS', flights: ['SKO130', 'SKO131', 'SKO132', 'SKO133'] },
  { base: 'LOS', flights: ['SKO140', 'SKO141'] },
  { base: 'LOS', flights: ['SKO142', 'SKO143'] },
  // Long-haul with a Dubai layover of at least a night.
  { base: 'LOS', flights: ['SKO150', 'SKO151'] },
  { base: 'ABV', flights: ['SKO160', 'SKO161'] },
  { base: 'ABV', flights: ['SKO170', 'SKO171'] },
];

/** Minimum time on the ground between legs of a pairing. */
const MIN_TURN_MINUTES = 40;
/** A layover at an outstation must give at least this long between arrival and departure. */
const MIN_LAYOVER_MINUTES = 12 * 60;
/** Legs further apart than this don't belong to one pairing. */
const MAX_PAIRING_DAYS = 4;
const REPORT_BEFORE_MIN = 60;
const RELEASE_AFTER_MIN = 30;

export interface PlannedPairing {
  code: string;
  base: string;
  legIds: string[];
  /** Scheduled report and release. */
  startAt: Date;
  endAt: Date;
}

const minutes = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;

/**
 * Plans every pairing whose first leg is in `legs`. Pairings missing a leg (a flight that
 * doesn't run that day, or beyond the generated horizon) are left out. Deterministic.
 */
export function planPairings(
  legs: LegSummary[],
  templates: PairingTemplate[] = PAIRING_TEMPLATES,
): PlannedPairing[] {
  const byFlight = new Map<string, LegSummary[]>();
  for (const l of [...legs].sort((a, b) => a.std.getTime() - b.std.getTime())) {
    if (l.status === 'CANCELLED') continue;
    const list = byFlight.get(l.flightNo) ?? [];
    list.push(l);
    byFlight.set(l.flightNo, list);
  }

  const planned: PlannedPairing[] = [];
  for (const t of templates) {
    for (const first of byFlight.get(t.flights[0] ?? '') ?? []) {
      if (first.origin !== t.base) continue;
      const chain = [first];
      for (const flightNo of t.flights.slice(1)) {
        const prev = chain.at(-1) as LegSummary;
        const next = (byFlight.get(flightNo) ?? []).find((l) => {
          const ground = minutes(prev.sta, l.std);
          return (
            l.origin === prev.destination &&
            ground >= MIN_TURN_MINUTES &&
            (ground < 8 * 60 || ground >= MIN_LAYOVER_MINUTES) &&
            minutes(first.std, l.std) <= MAX_PAIRING_DAYS * 24 * 60
          );
        });
        if (!next) break;
        chain.push(next);
      }
      const last = chain.at(-1) as LegSummary;
      if (chain.length !== t.flights.length || last.destination !== t.base)
        continue;
      planned.push({
        code: `${first.flightNo}-${localDate(first.std, first.originTimeZone).replaceAll('-', '')}`,
        base: t.base,
        legIds: chain.map((l) => l.id),
        startAt: new Date(first.std.getTime() - REPORT_BEFORE_MIN * 60_000),
        endAt: new Date(last.sta.getTime() + RELEASE_AFTER_MIN * 60_000),
      });
    }
  }
  return planned.sort(
    (a, b) =>
      a.startAt.getTime() - b.startAt.getTime() || a.code.localeCompare(b.code),
  );
}
