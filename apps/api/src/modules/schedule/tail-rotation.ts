/**
 * Aircraft rotations: which tail flies which leg. Pure and deterministic, so the same schedule
 * always gets the same rotations.
 *
 * Rules (a faithful simplification of tail assignment, labelled as such):
 * - a leg only gets a tail of the type it is planned with, so seat maps and crew
 *   qualifications never change under a booking;
 * - the aircraft must be at the leg's origin and ready: its previous arrival plus the type's
 *   minimum turnaround is no later than the departure;
 * - among ready aircraft, the one that has waited longest goes first (keeps the fleet evenly used);
 * - legs that already have a tail keep it and move that aircraft along;
 * - when no aircraft is at the origin, one of the type that has sat idle elsewhere for at least
 *   FERRY_IDLE_HOURS is positioned there (an empty ferry flight, reported). This mostly happens on
 *   the first days of a fresh schedule, before the rotations have settled;
 * - a leg no aircraft can fly stays without a tail and is reported, never forced.
 */

/** An aircraft idle this long somewhere else can be ferried empty to where it is needed. */
export const FERRY_IDLE_HOURS = 12;

export interface RotationAircraft {
  tail: string;
  typeCode: string;
  /** Where the aircraft starts if it has flown nothing yet (its overnight base). */
  home: string;
}

export interface RotationLeg {
  id: string;
  origin: string;
  destination: string;
  /** Planned aircraft type of the leg. */
  aircraftType: string;
  /** Departure and arrival used for the rotation (estimates when known, else schedule). */
  departure: Date;
  arrival: Date;
  tail: string | null;
  /** Cancelled legs keep a tail for history but do not move the aircraft. */
  cancelled?: boolean;
}

export interface RotationResult {
  /** New tail per leg id (only legs that had none). */
  assigned: Map<string, string>;
  /** Legs no aircraft could fly. */
  unassigned: string[];
  /** Legs whose aircraft had to be ferried in empty first. */
  ferried: string[];
}

export function assignTails(
  fleet: RotationAircraft[],
  legs: RotationLeg[],
  minTurnaroundMin: ReadonlyMap<string, number>,
): RotationResult {
  const state = new Map(
    fleet.map((a) => [
      a.tail,
      { ...a, at: a.home, readyAt: Number.NEGATIVE_INFINITY },
    ]),
  );
  const assigned = new Map<string, string>();
  const unassigned: string[] = [];
  const ferried: string[] = [];
  const ordered = [...legs].sort(
    (a, b) =>
      a.departure.getTime() - b.departure.getTime() || a.id.localeCompare(b.id),
  );
  for (const leg of ordered) {
    if (leg.cancelled) continue;
    let tail = leg.tail;
    if (!tail) {
      const dep = leg.departure.getTime();
      const ofType = [...state.values()]
        .filter((a) => a.typeCode === leg.aircraftType)
        .sort((a, b) => a.readyAt - b.readyAt || a.tail.localeCompare(b.tail));
      let pick = ofType.find((a) => a.at === leg.origin && a.readyAt <= dep);
      if (!pick) {
        pick = ofType.find(
          (a) => a.readyAt <= dep - FERRY_IDLE_HOURS * 3_600_000,
        );
        if (pick) ferried.push(leg.id);
      }
      if (!pick) {
        unassigned.push(leg.id);
        continue;
      }
      tail = pick.tail;
      assigned.set(leg.id, tail);
    }
    const a = state.get(tail);
    if (!a) continue; // A tail outside the given fleet: leave it alone.
    a.at = leg.destination;
    a.readyAt =
      leg.arrival.getTime() + (minTurnaroundMin.get(a.typeCode) ?? 45) * 60_000;
  }
  return { assigned, unassigned, ferried };
}
