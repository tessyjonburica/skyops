import type { LegStatus, TurnaroundTask } from '@skyops/domain';

/*
 * Turnarounds and knock-on delays along an aircraft's rotation. Pure, so every rule is tested.
 *
 * - Minimum turnaround per aircraft type, split into timed tasks (deboard, clean, cater, fuel,
 *   board) as shares of that minimum.
 * - A late inbound pushes the outbound's earliest departure to arrival + minimum turnaround, and
 *   the change ripples down that tail's later legs until slack absorbs it.
 */

const MIN = 60_000;

/** Task windows as shares of the minimum turnaround, from the start of the turn. */
export const TASK_SHARES: Record<
  Exclude<TurnaroundTask, 'BOARD'>,
  [number, number]
> = {
  DEBOARD: [0, 0.2],
  CLEAN: [0.2, 0.5],
  CATER: [0.2, 0.45],
  FUEL: [0.25, 0.55],
};
/** Boarding takes the last 45% of the minimum turnaround and ends at departure. */
export const BOARD_SHARE = 0.45;

export interface TaskWindow {
  task: TurnaroundTask;
  start: Date;
  end: Date;
}

/**
 * Task windows for a turn from `arrival` (null: the aircraft was already there, so no
 * deboarding) to `departure`. Boarding ends at departure, or later when the ground time is
 * shorter than the minimum, which then shows as an overrun.
 */
export function taskWindows(
  arrival: Date | null,
  departure: Date,
  minTurnaroundMin: number,
): TaskWindow[] {
  const T = minTurnaroundMin * MIN;
  const start = arrival ? arrival.getTime() : departure.getTime() - T;
  const windows: TaskWindow[] = [];
  for (const [task, [a, b]] of Object.entries(TASK_SHARES) as Array<
    [Exclude<TurnaroundTask, 'BOARD'>, [number, number]]
  >) {
    if (task === 'DEBOARD' && !arrival) continue;
    windows.push({
      task,
      start: new Date(start + a * T),
      end: new Date(start + b * T),
    });
  }
  const boardStart = Math.max(
    departure.getTime() - BOARD_SHARE * T,
    start + (1 - BOARD_SHARE) * T,
  );
  windows.push({
    task: 'BOARD',
    start: new Date(boardStart),
    end: new Date(boardStart + BOARD_SHARE * T),
  });
  return windows;
}

/** A leg in an aircraft's rotation, with the times the rotation needs. */
export interface RotationLegTimes {
  id: string;
  flightNo: string;
  origin: string;
  destination: string;
  status: LegStatus;
  std: Date;
  sta: Date;
  etd: Date | null;
  eta: Date | null;
  atd: Date | null;
  ata: Date | null;
}

export const bestDeparture = (l: RotationLegTimes) => l.atd ?? l.etd ?? l.std;
export const bestArrival = (l: RotationLegTimes) => l.ata ?? l.eta ?? l.sta;

const notYetLeft = (s: LegStatus) =>
  s === 'SCHEDULED' || s === 'DELAYED' || s === 'BOARDING';

export interface KnockOn {
  legId: string;
  flightNo: string;
  etd: Date;
  eta: Date;
  /** The late inbound that caused it. */
  inboundFlightNo: string;
  /** Departure delay against schedule, minutes. */
  minutes: number;
}

/**
 * Knock-on delays along one tail's rotation (legs in any order). Each leg that has not left
 * cannot depart before its inbound's best arrival plus the minimum turnaround. Estimates only
 * move later: recovering a delay is a controller's decision, not the system's.
 */
export function propagateDelays(
  legs: RotationLegTimes[],
  minTurnaroundMin: number,
): KnockOn[] {
  const ordered = legs
    .filter((l) => l.status !== 'CANCELLED')
    .sort((a, b) => a.std.getTime() - b.std.getTime());
  const knockOns: KnockOn[] = [];
  let prev: { leg: RotationLegTimes; arrival: Date } | null = null;
  for (const leg of ordered) {
    let dep = bestDeparture(leg);
    let arr = bestArrival(leg);
    if (prev && prev.leg.destination === leg.origin && notYetLeft(leg.status)) {
      const earliest = prev.arrival.getTime() + minTurnaroundMin * MIN;
      if (earliest > dep.getTime()) {
        const block = leg.sta.getTime() - leg.std.getTime();
        dep = new Date(earliest);
        arr = new Date(earliest + block);
        knockOns.push({
          legId: leg.id,
          flightNo: leg.flightNo,
          etd: dep,
          eta: arr,
          inboundFlightNo: prev.leg.flightNo,
          minutes: Math.round((earliest - leg.std.getTime()) / MIN),
        });
      }
    }
    prev = { leg, arrival: arr };
  }
  return knockOns;
}

/** One turn: the aircraft's inbound (if it arrived here) and its next departure. */
export interface Turn {
  airport: string;
  inbound: RotationLegTimes | null;
  outbound: RotationLegTimes;
}

/** The turns in a tail's rotation: one per departure, paired with the leg that brought it in. */
export function turnsOf(legs: RotationLegTimes[]): Turn[] {
  const ordered = legs
    .filter((l) => l.status !== 'CANCELLED')
    .sort((a, b) => a.std.getTime() - b.std.getTime());
  return ordered.map((outbound, i) => {
    const before = i > 0 ? ordered[i - 1] : undefined;
    const inbound =
      before &&
      before.destination === outbound.origin &&
      // A long sit (overnight) is not a turnaround.
      bestDeparture(outbound).getTime() - bestArrival(before).getTime() <=
        6 * 60 * MIN
        ? before
        : null;
    return { airport: outbound.origin, inbound, outbound };
  });
}
