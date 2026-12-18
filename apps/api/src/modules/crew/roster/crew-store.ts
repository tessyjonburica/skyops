import type { CrewRank } from '@skyops/domain';
import type { Prisma, PrismaClient } from '../../../generated/prisma/client.js';
import type { AssignmentRecord, CrewRecord } from './roster-legality.js';

/** Crew module reads: only crew_* tables. Leg times come from the schedule module's service. */

type Db =
  | Pick<PrismaClient, 'crewMember' | 'rosterAssignment' | 'pairing'>
  | Prisma.TransactionClient;

const crewSelect = {
  id: true,
  staffNo: true,
  firstName: true,
  lastName: true,
  rank: true,
  baseIata: true,
  qualifications: true,
  licenceExpiry: true,
} satisfies Prisma.CrewMemberSelect;

const RANK_ORDER: Record<CrewRank, number> = {
  CAPTAIN: 0,
  FIRST_OFFICER: 1,
  PURSER: 2,
  CABIN_CREW: 3,
};

/** Crew in roster order: rank, then staff number. */
export async function findCrew(
  db: Db,
  where: { ids?: string[]; rank?: CrewRank; base?: string } = {},
): Promise<CrewRecord[]> {
  const rows = await db.crewMember.findMany({
    where: {
      ...(where.ids && { id: { in: where.ids } }),
      ...(where.rank && { rank: where.rank }),
      ...(where.base && { baseIata: where.base }),
    },
    select: crewSelect,
  });
  return rows.sort(
    (a, b) =>
      RANK_ORDER[a.rank] - RANK_ORDER[b.rank] ||
      a.staffNo.localeCompare(b.staffNo),
  );
}

const assignmentInclude = {
  pairing: {
    select: {
      id: true,
      code: true,
      legs: { select: { legId: true }, orderBy: { position: 'asc' } },
    },
  },
} satisfies Prisma.RosterAssignmentInclude;

type AssignmentRow = Prisma.RosterAssignmentGetPayload<{
  include: typeof assignmentInclude;
}>;

export const toAssignment = (a: AssignmentRow): AssignmentRecord => ({
  id: a.id,
  crewId: a.crewId,
  dutyType: a.dutyType,
  startAt: a.startAt,
  endAt: a.endAt,
  acknowledgedAt: a.acknowledgedAt,
  pairing: a.pairing
    ? {
        id: a.pairing.id,
        code: a.pairing.code,
        legIds: a.pairing.legs.map((l) => l.legId),
      }
    : null,
});

/** Assignments of these crew members that overlap [from, to), oldest first. */
export async function findAssignments(
  db: Db,
  where: { crewIds?: string[]; from: Date; to: Date },
): Promise<AssignmentRecord[]> {
  const rows = await db.rosterAssignment.findMany({
    where: {
      ...(where.crewIds && { crewId: { in: where.crewIds } }),
      startAt: { lt: where.to },
      endAt: { gt: where.from },
    },
    include: assignmentInclude,
    orderBy: { startAt: 'asc' },
  });
  return rows.map(toAssignment);
}

export async function findAssignment(
  db: Db,
  id: string,
): Promise<AssignmentRecord | null> {
  const row = await db.rosterAssignment.findUnique({
    where: { id },
    include: assignmentInclude,
  });
  return row ? toAssignment(row) : null;
}

/** Crew ids rostered on any pairing that flies one of these legs. */
export async function crewOnLegs(db: Db, legIds: string[]): Promise<string[]> {
  const rows = await db.rosterAssignment.findMany({
    where: { pairing: { legs: { some: { legId: { in: legIds } } } } },
    select: { crewId: true },
    distinct: ['crewId'],
  });
  return rows.map((r) => r.crewId);
}

const pairingInclude = {
  legs: { select: { legId: true }, orderBy: { position: 'asc' } },
  assignments: {
    select: {
      id: true,
      dutyType: true,
      crew: {
        select: { id: true, firstName: true, lastName: true, rank: true },
      },
    },
  },
} satisfies Prisma.PairingInclude;

export type PairingRow = Prisma.PairingGetPayload<{
  include: typeof pairingInclude;
}>;

/** Pairings starting in [from, to), by start time. */
export function findPairings(
  db: Db,
  where: { from: Date; to: Date } | { ids: string[] },
): Promise<PairingRow[]> {
  return db.pairing.findMany({
    where:
      'ids' in where
        ? { id: { in: where.ids } }
        : { startAt: { gte: where.from, lt: where.to } },
    include: pairingInclude,
    orderBy: [{ startAt: 'asc' }, { code: 'asc' }],
  });
}
