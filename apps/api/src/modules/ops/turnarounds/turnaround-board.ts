import type {
  AircraftDayView,
  TurnaroundTask,
  TurnaroundView,
} from '@skyops/domain';
import type { OpsLegRow } from '../../schedule/index.js';
import { delayMinutes } from '../board/ops-day.js';
import {
  bestArrival,
  bestDeparture,
  taskWindows,
  turnsOf,
  type RotationLegTimes,
} from './turnaround-plan.js';

/** Actual task times recorded by the ops clock, keyed by `${legId}:${task}`. */
export type StoredActuals = Map<
  string,
  { actualStart: Date | null; actualEnd: Date | null }
>;

const MIN = 60_000;

/** Every turn of one aircraft, with planned (schedule) and estimated task windows. */
export function turnaroundViews(
  legs: OpsLegRow[],
  minTurnaroundMin: number,
  actuals: StoredActuals,
): TurnaroundView[] {
  return turnsOf(legs).map(({ airport, inbound, outbound }) => {
    const planned = taskWindows(
      inbound?.sta ?? null,
      outbound.std,
      minTurnaroundMin,
    );
    const estimated = taskWindows(
      inbound ? bestArrival(inbound) : null,
      bestDeparture(outbound),
      minTurnaroundMin,
    );
    const groundMin = inbound
      ? Math.round(
          (bestDeparture(outbound).getTime() - bestArrival(inbound).getTime()) /
            MIN,
        )
      : minTurnaroundMin;
    return {
      airport,
      inbound: inbound && {
        legId: inbound.id,
        flightNo: inbound.flightNo,
        arrival: bestArrival(inbound).toISOString(),
        scheduledArrival: inbound.sta.toISOString(),
      },
      outbound: {
        legId: outbound.id,
        flightNo: outbound.flightNo,
        departure: bestDeparture(outbound).toISOString(),
        scheduledDeparture: outbound.std.toISOString(),
        status: outbound.status,
      },
      minTurnaroundMin,
      groundMin,
      short: inbound !== null && groundMin < minTurnaroundMin,
      tasks: planned.map((p, i) => {
        const e = estimated[i] ?? p;
        const stored = actuals.get(`${outbound.id}:${p.task}`);
        const end = stored?.actualEnd ?? e.end;
        return {
          task: p.task,
          plannedStart: p.start.toISOString(),
          plannedEnd: p.end.toISOString(),
          estStart: e.start.toISOString(),
          estEnd: e.end.toISOString(),
          actualStart: stored?.actualStart?.toISOString() ?? null,
          actualEnd: stored?.actualEnd?.toISOString() ?? null,
          overrun: end.getTime() > p.end.getTime(),
        };
      }),
    };
  });
}

/** One Gantt row per aircraft: its legs and turns, in time order. */
export function aircraftDays(
  legs: OpsLegRow[],
  actuals: StoredActuals,
): AircraftDayView[] {
  const byTail = new Map<string, OpsLegRow[]>();
  for (const l of legs) {
    if (!l.tail) continue;
    byTail.set(l.tail, [...(byTail.get(l.tail) ?? []), l]);
  }
  return [...byTail.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tail, rows]) => {
      const sorted = [...rows].sort(
        (a, b) => a.std.getTime() - b.std.getTime(),
      );
      const first = sorted[0];
      return {
        tail,
        aircraftType: first?.aircraftType ?? '',
        legs: sorted.map((l) => ({
          legId: l.id,
          flightNo: l.flightNo,
          origin: l.origin,
          destination: l.destination,
          status: l.status,
          std: l.std.toISOString(),
          sta: l.sta.toISOString(),
          dep: bestDeparture(l).toISOString(),
          arr: bestArrival(l).toISOString(),
          delayMin: delayMinutes(l),
        })),
        turnarounds: turnaroundViews(
          sorted,
          first?.minTurnaroundMin ?? 45,
          actuals,
        ),
      };
    });
}

export interface DueTask {
  legId: string;
  task: TurnaroundTask;
  plannedStart: Date;
  plannedEnd: Date;
  /** Current estimate, which becomes the actual once business time passes it. */
  start: Date;
  end: Date;
  started: boolean;
  ended: boolean;
}

/** Task windows due an actual start or end at `now` (for the ops clock to record). */
export function dueActuals(
  legs: RotationLegTimes[],
  minTurnaroundMin: number,
  now: Date,
): DueTask[] {
  const out: DueTask[] = [];
  for (const { inbound, outbound } of turnsOf(legs)) {
    if (outbound.status === 'CANCELLED') continue;
    const planned = taskWindows(
      inbound?.sta ?? null,
      outbound.std,
      minTurnaroundMin,
    );
    const windows = taskWindows(
      inbound ? bestArrival(inbound) : null,
      bestDeparture(outbound),
      minTurnaroundMin,
    );
    for (const [i, w] of windows.entries()) {
      const p = planned[i] ?? w;
      out.push({
        legId: outbound.id,
        task: w.task,
        plannedStart: p.start,
        plannedEnd: p.end,
        start: w.start,
        end: w.end,
        started: w.start.getTime() <= now.getTime(),
        ended: w.end.getTime() <= now.getTime(),
      });
    }
  }
  return out;
}
