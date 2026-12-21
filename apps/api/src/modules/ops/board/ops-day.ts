import {
  ON_TIME_TOLERANCE_MIN,
  type GateIssue,
  type LegalityVerdict,
  type OpsAlert,
  type OpsKpis,
  type OpsLegView,
} from '@skyops/domain';
import type { OpsLegRow } from '../../schedule/index.js';

/*
 * The day of operations as the board shows it: one view per flight, the KPI strip and the alert
 * rail. Pure, so the numbers are tested.
 */

const MIN = 60_000;

/** Departure delay in minutes: actual, else estimated, against schedule; never negative. */
export function delayMinutes(
  l: Pick<OpsLegRow, 'std' | 'etd' | 'atd'>,
): number {
  const dep = l.atd ?? l.etd;
  if (!dep) return 0;
  return Math.max(0, Math.round((dep.getTime() - l.std.getTime()) / MIN));
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

export function legView(
  l: OpsLegRow,
  booked: number,
  crew: { worst: LegalityVerdict; crew: number } | undefined,
): OpsLegView {
  return {
    id: l.id,
    flightNo: l.flightNo,
    serviceDate: l.serviceDate,
    origin: l.origin,
    destination: l.destination,
    originTimeZone: l.originTimeZone,
    destinationTimeZone: l.destinationTimeZone,
    status: l.status,
    std: l.std.toISOString(),
    sta: l.sta.toISOString(),
    etd: iso(l.etd),
    eta: iso(l.eta),
    atd: iso(l.atd),
    ata: iso(l.ata),
    delayMin: delayMinutes(l),
    tail: l.tail,
    aircraftType: l.aircraftType,
    gate: l.gate,
    seatsTotal: l.seatsTotal,
    booked,
    crewLegality: crew?.worst ?? null,
    crewCount: crew?.crew ?? 0,
    version: l.version,
  };
}

const isDelayed = (l: OpsLegView) =>
  l.status !== 'CANCELLED' && l.delayMin > ON_TIME_TOLERANCE_MIN;
const hasLeft = (l: OpsLegView) => l.atd !== null;

/** Headline numbers for a day's flights. */
export function kpis(date: string, legs: OpsLegView[]): OpsKpis {
  const departed = legs.filter(hasLeft);
  const onTime = departed.filter((l) => l.delayMin <= ON_TIME_TOLERANCE_MIN);
  const delayed = legs.filter(isDelayed);
  const cancelled = legs.filter((l) => l.status === 'CANCELLED');
  const diverted = legs.filter((l) => l.status === 'DIVERTED');
  const operating = legs.filter((l) => l.status !== 'CANCELLED');
  const seats = operating.reduce((n, l) => n + l.seatsTotal, 0);
  const sold = operating.reduce((n, l) => n + l.booked, 0);
  const affected = new Set([...delayed, ...cancelled, ...diverted]);
  return {
    date,
    flights: legs.length,
    onTimePct: departed.length
      ? Math.round((onTime.length / departed.length) * 1000) / 10
      : null,
    departed: departed.length,
    delayed: delayed.length,
    cancelled: cancelled.length,
    diverted: diverted.length,
    avgDelayMin: delayed.length
      ? Math.round(delayed.reduce((n, l) => n + l.delayMin, 0) / delayed.length)
      : 0,
    loadFactorPct: seats ? Math.round((sold / seats) * 1000) / 10 : null,
    passengersAffected: [...affected].reduce((n, l) => n + l.booked, 0),
  };
}

export interface AlertInputs {
  legs: OpsLegView[];
  gateIssues: GateIssue[];
  /** Departures with no gate that board within the next few hours. */
  noGate: string[];
  /** Turns shorter than the minimum: outbound leg id → ground and minimum minutes. */
  shortTurns: Array<{ legId: string; groundMin: number; minMin: number }>;
}

const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 } as const;

/** The alert rail: what needs a controller's attention, worst first. */
export function alerts(input: AlertInputs): OpsAlert[] {
  const byId = new Map(input.legs.map((l) => [l.id, l]));
  const out: OpsAlert[] = [];
  const add = (a: Omit<OpsAlert, 'id' | 'flightNo'>) => {
    const leg = byId.get(a.legId);
    if (!leg) return;
    out.push({ ...a, id: `${a.kind}:${a.legId}`, flightNo: leg.flightNo });
  };
  for (const l of input.legs) {
    const route = `${l.origin}→${l.destination}`;
    if (l.status === 'CANCELLED') {
      add({
        kind: 'CANCELLED',
        severity: 'critical',
        legId: l.id,
        title: `${l.flightNo} cancelled`,
        detail: `${route}, ${l.booked} passengers to look after.`,
      });
    } else if (l.status === 'DIVERTED') {
      add({
        kind: 'DIVERTED',
        severity: 'critical',
        legId: l.id,
        title: `${l.flightNo} diverted`,
        detail: `${route}, ${l.booked} passengers on board.`,
      });
    } else if (isDelayed(l) && !l.ata) {
      add({
        kind: 'DELAY',
        severity: l.delayMin >= 60 ? 'critical' : 'warning',
        legId: l.id,
        title: `${l.flightNo} +${l.delayMin} min`,
        detail: `${route} on ${l.tail ?? 'no aircraft'}, ${l.booked} passengers.`,
      });
    }
    if (
      l.crewLegality === 'ILLEGAL' &&
      !hasLeft(l) &&
      l.status !== 'CANCELLED'
    ) {
      add({
        kind: 'CREW_ILLEGAL',
        severity: 'critical',
        legId: l.id,
        title: `${l.flightNo} crew illegal`,
        detail: `A crew member on ${route} would break a duty or rest limit. See the crew roster.`,
      });
    }
    if (!l.tail && !hasLeft(l) && l.status !== 'CANCELLED') {
      add({
        kind: 'NO_AIRCRAFT',
        severity: 'warning',
        legId: l.id,
        title: `${l.flightNo} has no aircraft`,
        detail: `No ${l.aircraftType} is free at ${l.origin} in time.`,
      });
    }
  }
  for (const i of input.gateIssues) {
    add({
      kind: 'GATE_CONFLICT',
      severity: 'warning',
      legId: i.legId,
      title: `Gate conflict`,
      detail: i.message,
    });
  }
  for (const legId of input.noGate) {
    const l = byId.get(legId);
    add({
      kind: 'NO_GATE',
      severity: 'info',
      legId,
      title: `${l?.flightNo ?? 'Flight'} needs a gate`,
      detail: `No departure gate at ${l?.origin ?? 'origin'} yet. Run auto-assign or pick one.`,
    });
  }
  for (const s of input.shortTurns) {
    add({
      kind: 'TURNAROUND_SHORT',
      severity: 'warning',
      legId: s.legId,
      title: `Short turnaround`,
      detail: `${s.groundMin} min on the ground; the ${byId.get(s.legId)?.aircraftType ?? ''} needs ${s.minMin}.`,
    });
  }
  // One alert per kind and flight (gate overlaps can repeat).
  const unique = [...new Map(out.map((a) => [a.id, a])).values()];
  return unique.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.flightNo.localeCompare(b.flightNo),
  );
}
