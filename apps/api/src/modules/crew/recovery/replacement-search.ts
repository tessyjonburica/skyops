import type { CrewSource } from '@skyops/domain';
import type {
  AssignmentRecord,
  CrewRecord,
} from '../roster/roster-legality.js';

/*
 * Who could take over a pairing whose crew member a disruption made illegal. Pure: the spec's
 * search order, before legality is checked.
 *
 * 1. Same base and rank, on standby when the pairing reports (called out from standby).
 * 2. Same base and rank, with a day off that overlaps the pairing (called in from a day off).
 *
 * Crew already positioned at an outstation and deadheading a reserve in from another base need
 * positioning flights the legality engine does not model yet, so the plan offers them to the
 * controller as options on an Unresolved line instead of choosing them itself.
 */

export interface ReplacementCandidate {
  crew: CrewRecord;
  source: CrewSource;
  /** The standby or day off they give up. */
  freed: AssignmentRecord;
}

const SOURCE_ORDER: Record<CrewSource, number> = { STANDBY: 0, DAY_OFF: 1 };

export function replacementCandidates(input: {
  /** The pairing assignment that needs a new crew member. */
  target: AssignmentRecord;
  /** Rank and base of the crew member being replaced. */
  rank: CrewRecord['rank'];
  base: string;
  crew: CrewRecord[];
  /** Assignments of every crew member in `crew` around the pairing. */
  assignments: AssignmentRecord[];
}): ReplacementCandidate[] {
  const { target, crew, assignments } = input;
  const pairingId = target.pairing?.id;
  const out: ReplacementCandidate[] = [];
  for (const c of crew) {
    if (c.id === target.crewId) continue;
    if (c.rank !== input.rank || c.baseIata !== input.base) continue;
    const mine = assignments.filter((a) => a.crewId === c.id);
    if (pairingId && mine.some((a) => a.pairing?.id === pairingId)) continue;
    // Anyone already flying during the pairing is busy.
    const flying = mine.some(
      (a) =>
        a.dutyType === 'FLIGHT' &&
        a.startAt < target.endAt &&
        a.endAt > target.startAt,
    );
    if (flying) continue;
    const standby = mine.find(
      (a) =>
        a.dutyType === 'STANDBY' &&
        a.startAt <= target.startAt &&
        a.endAt > target.startAt,
    );
    if (standby) {
      out.push({ crew: c, source: 'STANDBY', freed: standby });
      continue;
    }
    const off = mine.find(
      (a) =>
        a.dutyType === 'OFF' &&
        a.startAt < target.endAt &&
        a.endAt > target.startAt,
    );
    if (off) out.push({ crew: c, source: 'DAY_OFF', freed: off });
  }
  return out.sort(
    (a, b) =>
      SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] ||
      a.crew.staffNo.localeCompare(b.crew.staffNo),
  );
}
