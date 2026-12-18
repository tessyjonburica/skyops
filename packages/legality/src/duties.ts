import type { Duty } from './types.js';
import { minutesBetween } from './time.js';

/** The times of one flight leg, as the schedule and ops know them (all UTC). */
export interface LegTimes {
  id?: string;
  flightNo: string;
  aircraftType: string;
  /** Scheduled departure and arrival. */
  std: Date;
  sta: Date;
  /** Estimated times, set by ops when a flight is late. */
  etd?: Date | null;
  eta?: Date | null;
  /** Actual off-block and on-block times. */
  atd?: Date | null;
  ata?: Date | null;
  /** Flown as a passenger (positioning), not as operating crew. */
  deadhead?: boolean;
}

export interface DutyBuildOptions {
  /** Crew report this long before the first scheduled departure. Default 60. */
  reportBeforeMinutes?: number;
  /** And are released this long after the last arrival. Default 30. */
  releaseAfterMinutes?: number;
  /** A ground stop at least this long ends one duty and starts the next (a layover). Default 8h. */
  layoverMinutes?: number;
}

/** When the leg really leaves: actual, else estimated, else scheduled. */
export const departureOf = (leg: LegTimes): Date => leg.atd ?? leg.etd ?? leg.std;

/** When the leg really arrives: actual, else estimated (or scheduled pushed by a late departure). */
export function arrivalOf(leg: LegTimes): Date {
  if (leg.ata) return leg.ata;
  if (leg.eta) return leg.eta;
  // A late departure with no new arrival estimate still arrives late by the same amount.
  const lateBy = departureOf(leg).getTime() - leg.std.getTime();
  return lateBy > 0 ? new Date(leg.sta.getTime() + lateBy) : leg.sta;
}

/**
 * Turns the legs of a pairing into duty periods. Report time follows the schedule (crew have
 * already reported when a delay is announced), while release follows the real or estimated
 * arrival, so a delay extends the duty in real time and can turn a legal crew illegal.
 */
export function dutiesFromLegs(legs: LegTimes[], options: DutyBuildOptions = {}): Duty[] {
  const reportBefore = options.reportBeforeMinutes ?? 60;
  const releaseAfter = options.releaseAfterMinutes ?? 30;
  const layover = options.layoverMinutes ?? 8 * 60;
  const ordered = [...legs].sort((a, b) => a.std.getTime() - b.std.getTime());

  const groups: LegTimes[][] = [];
  for (const leg of ordered) {
    const current = groups.at(-1);
    const previous = current?.at(-1);
    if (current && previous && minutesBetween(arrivalOf(previous), departureOf(leg)) < layover) {
      current.push(leg);
    } else {
      groups.push([leg]);
    }
  }

  return groups.map((group) => {
    const first = group[0] as LegTimes;
    const last = group.at(-1) as LegTimes;
    const operating = group.filter((l) => !l.deadhead);
    const flightNos = group.map((l) => l.flightNo);
    return {
      kind: operating.length === 0 ? 'DEADHEAD' : 'FLIGHT',
      label: flightNos.length === 1 ? flightNos[0] : `${flightNos[0]}–${flightNos.at(-1)}`,
      aircraftTypes: [...new Set(operating.map((l) => l.aircraftType))],
      reportAt: new Date(first.std.getTime() - reportBefore * 60_000),
      releaseAt: new Date(arrivalOf(last).getTime() + releaseAfter * 60_000),
      flightMinutes: Math.round(
        operating.reduce((sum, l) => sum + minutesBetween(departureOf(l), arrivalOf(l)), 0),
      ),
      segments: operating.length,
    } satisfies Duty;
  });
}
