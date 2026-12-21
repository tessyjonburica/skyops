import type { GateIssue } from '@skyops/domain';

/*
 * Gate allocation at one airport. Pure, so every rule is unit-tested.
 *
 * Rules (from the spec):
 * - a gate fits an aircraft only if its size allows: wide-body gates take anything,
 *   narrow-body gates only single-aisle aircraft;
 * - at least 15 minutes between one flight leaving a gate and the next one arriving on it;
 * - a departure is on its gate from the inbound aircraft's arrival (when it turns around here
 *   within 3 hours) or else 60 minutes before departure, until it leaves.
 */

export const GATE_BUFFER_MIN = 15;
/** A departure with no close inbound boards from a gate this long before leaving. */
export const GATE_LEAD_MIN = 60;
/** Longer ground times than this park on a remote stand, not at the gate. */
export const MAX_GATE_TURN_MIN = 180;

const WIDE_BODY_TYPES = new Set([
  'B772',
  'B77W',
  'B788',
  'B789',
  'A332',
  'A333',
  'A359',
]);
export const isWideBody = (aircraftType: string) =>
  WIDE_BODY_TYPES.has(aircraftType);

export interface GateSpec {
  id: string;
  code: string;
  size: 'NARROW_BODY' | 'WIDE_BODY';
  isActive: boolean;
}

/** A departure needing a gate: its time on stand and current gate. */
export interface GateSlot {
  legId: string;
  flightNo: string;
  aircraftType: string;
  from: Date;
  to: Date;
  gateId: string | null;
  /** Legs that have left keep their gate and are never moved. */
  locked: boolean;
}

export interface DepartureLike {
  id: string;
  flightNo: string;
  aircraftType: string;
  tail: string | null;
  departure: Date;
  gateId: string | null;
  locked: boolean;
}

export interface ArrivalLike {
  tail: string | null;
  arrival: Date;
}

/** Works out each departure's time on its gate. `arrivals` are inbound legs to this airport. */
export function gateSlots(
  departures: DepartureLike[],
  arrivals: ArrivalLike[],
): GateSlot[] {
  return departures.map((d) => {
    const dep = d.departure.getTime();
    // The inbound is this tail's latest arrival before the departure.
    const inbound = d.tail
      ? arrivals
          .filter((a) => a.tail === d.tail && a.arrival.getTime() <= dep)
          .reduce<ArrivalLike | null>(
            (best, a) => (!best || a.arrival > best.arrival ? a : best),
            null,
          )
      : null;
    const ground = inbound
      ? (dep - inbound.arrival.getTime()) / 60_000
      : Infinity;
    const from =
      inbound && ground <= MAX_GATE_TURN_MIN
        ? inbound.arrival
        : new Date(dep - GATE_LEAD_MIN * 60_000);
    return {
      legId: d.id,
      flightNo: d.flightNo,
      aircraftType: d.aircraftType,
      from,
      to: d.departure,
      gateId: d.gateId,
      locked: d.locked,
    };
  });
}

export const fits = (gate: GateSpec, aircraftType: string) =>
  gate.size === 'WIDE_BODY' || !isWideBody(aircraftType);

/** Two slots clash when they are closer than the buffer. */
export const clash = (
  a: { from: Date; to: Date },
  b: { from: Date; to: Date },
) =>
  a.from.getTime() < b.to.getTime() + GATE_BUFFER_MIN * 60_000 &&
  b.from.getTime() < a.to.getTime() + GATE_BUFFER_MIN * 60_000;

/** Every problem with the current allocation: overlaps, wrong size, closed gates. */
export function gateIssues(gates: GateSpec[], slots: GateSlot[]): GateIssue[] {
  const byId = new Map(gates.map((g) => [g.id, g]));
  const issues: GateIssue[] = [];
  const assigned = slots
    .filter((s) => s.gateId)
    .sort((a, b) => a.from.getTime() - b.from.getTime());
  for (const s of assigned) {
    const gate = byId.get(s.gateId ?? '');
    if (!gate) continue;
    if (!gate.isActive) {
      issues.push({
        kind: 'INACTIVE',
        legId: s.legId,
        message: `${s.flightNo} is on gate ${gate.code}, which is closed.`,
      });
    }
    if (!fits(gate, s.aircraftType)) {
      issues.push({
        kind: 'SIZE',
        legId: s.legId,
        message: `${s.flightNo} (${s.aircraftType}) is too big for narrow-body gate ${gate.code}.`,
      });
    }
  }
  for (let i = 0; i < assigned.length; i++) {
    for (let j = i + 1; j < assigned.length; j++) {
      const a = assigned[i];
      const b = assigned[j];
      if (!a || !b || a.gateId !== b.gateId || !clash(a, b)) continue;
      const code = byId.get(a.gateId ?? '')?.code ?? '?';
      issues.push({
        kind: 'OVERLAP',
        legId: b.legId,
        otherLegId: a.legId,
        message: `${b.flightNo} and ${a.flightNo} overlap on gate ${code} (${GATE_BUFFER_MIN}-minute buffer).`,
      });
    }
  }
  return issues;
}

export interface GateAllocation {
  /** New gate per leg id (only where it changes). */
  changes: Map<string, string>;
  /** Legs no gate can take. */
  unassigned: string[];
}

/**
 * Allocates gates: legs that have left keep theirs; a leg keeps its current gate when that still
 * works; everything else goes, earliest first, to the smallest free gate that fits (so wide-body
 * gates stay free for wide-bodies), in gate-code order.
 */
export function allocateGates(
  gates: GateSpec[],
  slots: GateSlot[],
): GateAllocation {
  const open = gates
    .filter((g) => g.isActive)
    .sort(
      (a, b) =>
        (a.size === b.size ? 0 : a.size === 'NARROW_BODY' ? -1 : 1) ||
        a.code.localeCompare(b.code, 'en', { numeric: true }),
    );
  const busy = new Map<string, Array<{ from: Date; to: Date }>>(
    open.map((g) => [g.id, []]),
  );
  const free = (gateId: string, s: GateSlot) =>
    (busy.get(gateId) ?? []).every((b) => !clash(b, s));
  const take = (gateId: string, s: GateSlot) => busy.get(gateId)?.push(s);

  const ordered = [...slots].sort(
    (a, b) =>
      a.from.getTime() - b.from.getTime() || a.legId.localeCompare(b.legId),
  );
  for (const s of ordered)
    if (s.locked && s.gateId && busy.has(s.gateId)) take(s.gateId, s);

  const changes = new Map<string, string>();
  const unassigned: string[] = [];
  for (const s of ordered) {
    if (s.locked) continue;
    const current = open.find((g) => g.id === s.gateId);
    if (current && fits(current, s.aircraftType) && free(current.id, s)) {
      take(current.id, s);
      continue;
    }
    const gate = open.find((g) => fits(g, s.aircraftType) && free(g.id, s));
    if (!gate) {
      unassigned.push(s.legId);
      continue;
    }
    take(gate.id, s);
    changes.set(s.legId, gate.id);
  }
  return { changes, unassigned };
}
