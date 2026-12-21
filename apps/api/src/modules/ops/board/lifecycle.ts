import type { LegStatus } from '@skyops/domain';

/*
 * The ops clock moves flights along their lifecycle as business time passes, so the board is
 * alive at 10x or 60x and after a jump. Pure: given a leg and "now", the steps due.
 *
 * Boarding opens 40 minutes before departure; off-block at departure; airborne 10 minutes later;
 * landed 5 minutes before on-block; arrived at on-block. Times are the best estimates
 * (estimated, else scheduled), so a delayed flight moves later.
 */

export const BOARDING_OPENS_MIN = 40;
export const TAXI_OUT_MIN = 10;
export const TAXI_IN_MIN = 5;

const MIN = 60_000;

export interface LifecycleLeg {
  status: LegStatus;
  std: Date;
  sta: Date;
  etd: Date | null;
  eta: Date | null;
  atd: Date | null;
}

export interface LifecycleStep {
  to: LegStatus;
  /** When the step happened in business time (used for actual off- and on-block times). */
  at: Date;
}

const FORWARD: LegStatus[] = [
  'BOARDING',
  'DEPARTED',
  'AIRBORNE',
  'LANDED',
  'ARRIVED',
];

/** The steps due for a leg at `now`, in order (empty when nothing is due). */
export function dueSteps(leg: LifecycleLeg, now: Date): LifecycleStep[] {
  if (leg.status === 'CANCELLED' || leg.status === 'ARRIVED') return [];
  const dep = (leg.atd ?? leg.etd ?? leg.std).getTime();
  const block = leg.sta.getTime() - leg.std.getTime();
  const arr = leg.atd
    ? leg.atd.getTime() + block
    : (leg.eta ?? leg.sta).getTime();
  const times: Record<string, number> = {
    BOARDING: dep - BOARDING_OPENS_MIN * MIN,
    DEPARTED: dep,
    AIRBORNE: dep + TAXI_OUT_MIN * MIN,
    LANDED: arr - TAXI_IN_MIN * MIN,
    ARRIVED: arr,
  };
  const path: LegStatus[] =
    leg.status === 'DIVERTED'
      ? ['LANDED', 'ARRIVED']
      : FORWARD.slice(
          leg.status === 'SCHEDULED' || leg.status === 'DELAYED'
            ? 0
            : FORWARD.indexOf(leg.status) + 1,
        );
  const steps: LifecycleStep[] = [];
  for (const to of path) {
    const at = times[to];
    if (at === undefined || at > now.getTime()) break;
    steps.push({ to, at: new Date(at) });
  }
  return steps;
}
