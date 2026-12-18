import {
  addDays,
  crewComplement,
  localDate,
  STANDBY_WINDOW,
  zonedTimeToUtc,
  type CrewRank,
} from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.js';
import type { LegSummary } from '../schedule/index.js';
import { savePairings } from './pairings/pairings.js';
import { findCrew, findPairings } from './roster/crew-store.js';
import {
  evaluateRoster,
  storedFindings,
  type ActiveRules,
  type AssignmentRecord,
  type CrewRecord,
} from './roster/roster-legality.js';
import { loadActiveRules, seedRuleSets } from './rule-sets/rule-sets.js';

/*
 * Demo crew: about 70 people (72) at LOS and ABV, pairings for every generated day, and two weeks of
 * rosters built greedily with the legality engine (later days are left open for the scheduler).
 * Deterministic: same people, same rosters after every reset.
 */

/** Rosters are built for this many days from the first seeded day; the rest stays open. */
export const ROSTERED_DAYS = 14;
const NARROW = ['B735', 'B738'];

interface CrewPlan {
  base: string;
  rank: CrewRank;
  count: number;
  qualifications: (i: number) => string[];
}

const PLAN: CrewPlan[] = [
  {
    base: 'LOS',
    rank: 'CAPTAIN',
    count: 12,
    qualifications: (i) => (i % 4 === 3 ? [...NARROW, 'E195'] : NARROW),
  },
  { base: 'LOS', rank: 'CAPTAIN', count: 5, qualifications: () => ['B772'] },
  {
    base: 'LOS',
    rank: 'FIRST_OFFICER',
    count: 12,
    qualifications: () => NARROW,
  },
  {
    base: 'LOS',
    rank: 'FIRST_OFFICER',
    count: 5,
    qualifications: () => ['B772'],
  },
  {
    base: 'LOS',
    rank: 'PURSER',
    count: 12,
    qualifications: (i) => (i < 6 ? [...NARROW, 'B772'] : NARROW),
  },
  {
    base: 'LOS',
    rank: 'CABIN_CREW',
    count: 14,
    qualifications: (i) => (i < 10 ? [...NARROW, 'B772'] : NARROW),
  },
  { base: 'ABV', rank: 'CAPTAIN', count: 3, qualifications: () => NARROW },
  {
    base: 'ABV',
    rank: 'FIRST_OFFICER',
    count: 3,
    qualifications: () => NARROW,
  },
  { base: 'ABV', rank: 'PURSER', count: 3, qualifications: () => NARROW },
  { base: 'ABV', rank: 'CABIN_CREW', count: 3, qualifications: () => NARROW },
];

const FIRST = [
  'Adaeze',
  'Babajide',
  'Chiamaka',
  'Damilola',
  'Emeka',
  'Funmilayo',
  'Gbenga',
  'Halima',
  'Ifeanyi',
  'Jumoke',
  'Kelechi',
  'Lami',
  'Musa',
  'Ngozi',
  'Obinna',
  'Precious',
  'Rotimi',
  'Sadiya',
  'Tunde',
  'Uchechi',
  'Victor',
  'Yetunde',
  'Zainab',
  'Kwame',
  'Ama',
  'Kofi',
  'Efua',
  'Ibrahim',
  'Temitope',
  'Nnamdi',
  'Aisha',
];
const LAST = [
  'Okafor',
  'Adeyemi',
  'Bello',
  'Eze',
  'Ogunleye',
  'Mohammed',
  'Nwosu',
  'Abubakar',
  'Okonkwo',
  'Balogun',
  'Danjuma',
  'Afolabi',
  'Chukwu',
  'Usman',
  'Lawal',
  'Mensah',
  'Boateng',
  'Asante',
  'Ibekwe',
  'Olawale',
  'Yusuf',
  'Onyeka',
  'Akande',
  'Garba',
  'Okoro',
  'Fashola',
  'Obi',
  'Sule',
  'Ekwueme',
];

/** Crew index whose licence renewal was "not recorded": duties after day 9 become illegal. */
const LAPSED_LICENCE = { staffNo: 'SK1004', day: 9 };
/** And one whose licence runs out soon after the rostered fortnight: warnings near the end. */
const EXPIRING_LICENCE = { staffNo: 'SK1018', day: 16 };

export interface CrewSeedSummary {
  crew: number;
  pairings: number;
  assignments: number;
  warnings: number;
  illegal: number;
}

/** Removes every crew roster, swap, pairing and crew member (demo reset). */
export async function wipeCrew(prisma: PrismaClient): Promise<void> {
  await prisma.crewSwap.deleteMany();
  await prisma.rosterAssignment.deleteMany();
  await prisma.pairingLeg.deleteMany();
  await prisma.pairing.deleteMany();
  await prisma.crewMember.deleteMany();
}

/**
 * Seeds rule sets, crew, pairings for `legs`, and (if nobody is rostered yet) rosters for the
 * first ROSTERED_DAYS days from `firstDate`. Idempotent.
 */
export async function seedCrew(
  prisma: PrismaClient,
  legs: LegSummary[],
  firstDate: string,
  timeZones: Map<string, string>,
): Promise<CrewSeedSummary> {
  await seedRuleSets(prisma);
  const rules = await loadActiveRules(prisma);
  const hubTz = timeZones.get('LOS') ?? 'Africa/Lagos';
  const expiryOn = (day: number) =>
    new Date(`${addDays(firstDate, day)}T00:00:00Z`);

  let n = 0;
  for (const p of PLAN) {
    for (let i = 0; i < p.count; i++) {
      n += 1;
      const staffNo = `SK${1000 + n}`;
      const data = {
        firstName: FIRST[(n * 7) % FIRST.length] as string,
        lastName: LAST[(n * 11) % LAST.length] as string,
        rank: p.rank,
        baseIata: p.base,
        qualifications: p.qualifications(i),
        // Valid for the whole demo; a renewal is due somewhere in the next year.
        licenceExpiry: expiryOn(120 + ((n * 37) % 240)),
      };
      await prisma.crewMember.upsert({
        where: { staffNo },
        update: data,
        create: { staffNo, ...data },
      });
    }
  }

  await savePairings(prisma, legs);
  const crew = await findCrew(prisma);
  const alreadyRostered = await prisma.rosterAssignment.count();
  if (alreadyRostered === 0) {
    const pairingRows = await findPairings(prisma, {
      from: zonedTimeToUtc(firstDate, '00:00', hubTz),
      to: zonedTimeToUtc(addDays(firstDate, ROSTERED_DAYS), '00:00', hubTz),
    });
    const legMap = new Map(legs.map((l) => [l.id, l]));
    const plan = buildRosters({
      crew,
      pairings: pairingRows,
      legs: legMap,
      firstDate,
      timeZones,
      rules,
    });
    await prisma.rosterAssignment.createMany({
      data: plan.map((a) => ({
        id: a.id,
        crewId: a.crewId,
        pairingId: a.pairing?.id ?? null,
        dutyType: a.dutyType,
        startAt: a.startAt,
        endAt: a.endAt,
        acknowledgedAt: a.startAt,
      })),
    });
  }

  // The two licence stories, set after rostering (the roster was built when they were valid).
  await prisma.crewMember.updateMany({
    where: { staffNo: LAPSED_LICENCE.staffNo },
    data: { licenceExpiry: expiryOn(LAPSED_LICENCE.day) },
  });
  await prisma.crewMember.updateMany({
    where: { staffNo: EXPIRING_LICENCE.staffNo },
    data: { licenceExpiry: expiryOn(EXPIRING_LICENCE.day) },
  });

  const counts = await storeLegality(prisma, legs, timeZones, rules);
  return {
    crew: crew.length,
    pairings: await prisma.pairing.count(),
    assignments: await prisma.rosterAssignment.count(),
    ...counts,
  };
}

/** Works out and stores the verdict of every assignment (seed time; the API keeps it fresh). */
async function storeLegality(
  prisma: PrismaClient,
  legs: LegSummary[],
  timeZones: Map<string, string>,
  rules: ActiveRules,
): Promise<{ warnings: number; illegal: number }> {
  const crew = await findCrew(prisma);
  const rows = await prisma.rosterAssignment.findMany({
    include: {
      pairing: {
        select: {
          id: true,
          code: true,
          legs: { orderBy: { position: 'asc' } },
        },
      },
    },
  });
  const legMap = new Map(legs.map((l) => [l.id, l]));
  let warnings = 0;
  let illegal = 0;
  for (const c of crew) {
    const mine: AssignmentRecord[] = rows
      .filter((r) => r.crewId === c.id)
      .map((r) => ({
        id: r.id,
        crewId: r.crewId,
        dutyType: r.dutyType,
        startAt: r.startAt,
        endAt: r.endAt,
        acknowledgedAt: r.acknowledgedAt,
        pairing: r.pairing
          ? {
              id: r.pairing.id,
              code: r.pairing.code,
              legIds: r.pairing.legs.map((l) => l.legId),
            }
          : null,
      }));
    if (mine.length === 0) continue;
    const evaluation = evaluateRoster({
      crew: c,
      timeZone: timeZones.get(c.baseIata) ?? 'Africa/Lagos',
      rules,
      assignments: mine,
      legs: legMap,
    });
    for (const [id, v] of evaluation.duties) {
      if (v.verdict === 'WARNING') warnings += 1;
      if (v.verdict === 'ILLEGAL') illegal += 1;
      await prisma.rosterAssignment.update({
        where: { id },
        data: { legality: v.verdict, findings: storedFindings(v) },
      });
    }
  }
  return { warnings, illegal };
}

/**
 * Greedy rostering: days off on a staggered 5-on/2-off pattern, then each pairing in time order
 * gets the least-loaded qualified crew member for whom the engine says it is not illegal, then
 * one captain, first officer and cabin crew on standby at LOS each day. Pure and deterministic.
 */
export function buildRosters(input: {
  crew: CrewRecord[];
  pairings: Array<{
    id: string;
    code: string;
    baseIata: string;
    startAt: Date;
    endAt: Date;
    legs: Array<{ legId: string }>;
  }>;
  legs: Map<string, LegSummary>;
  firstDate: string;
  timeZones: Map<string, string>;
  rules: ActiveRules;
}): AssignmentRecord[] {
  const { crew, legs, firstDate, timeZones, rules } = input;
  const tzOf = (c: CrewRecord) => timeZones.get(c.baseIata) ?? 'Africa/Lagos';
  const roster = new Map<string, AssignmentRecord[]>(
    crew.map((c) => [c.id, []]),
  );
  const load = new Map<string, number>(crew.map((c) => [c.id, 0]));
  const evaluationCrew = (c: CrewRecord): CrewRecord => ({
    ...c,
    // Rostered as if every licence were valid; the demo's lapsed licence is applied afterwards.
    licenceExpiry: new Date(Date.parse(`${addDays(firstDate, 400)}T00:00:00Z`)),
  });

  const fits = (c: CrewRecord, extra: AssignmentRecord): boolean => {
    const mine = roster.get(c.id) ?? [];
    const before = evaluateRoster({
      crew: evaluationCrew(c),
      timeZone: tzOf(c),
      rules,
      assignments: mine,
      legs,
    });
    const after = evaluateRoster({
      crew: evaluationCrew(c),
      timeZone: tzOf(c),
      rules,
      assignments: [...mine, extra],
      legs,
    });
    if (after.duties.get(extra.id)?.verdict === 'ILLEGAL') return false;
    const illegal = (e: typeof before) =>
      [...e.duties.values()].filter((d) => d.verdict === 'ILLEGAL').length;
    return illegal(after) <= illegal(before);
  };

  // Days off: staggered so each day about 2 in 7 are off.
  crew.forEach((c, i) => {
    for (let day = 0; day < ROSTERED_DAYS; day++) {
      if ((day + i) % 7 < 5) continue;
      const date = addDays(firstDate, day);
      roster.get(c.id)?.push({
        id: randomUUID(),
        crewId: c.id,
        dutyType: 'OFF',
        startAt: zonedTimeToUtc(date, '00:00', tzOf(c)),
        endAt: zonedTimeToUtc(addDays(date, 1), '00:00', tzOf(c)),
        acknowledgedAt: null,
        pairing: null,
      });
    }
  });

  for (const p of input.pairings) {
    const legIds = p.legs.map((l) => l.legId);
    const types = [
      ...new Set(legIds.map((id) => legs.get(id)?.aircraftType ?? '')),
    ].filter(Boolean);
    const complement = crewComplement(types);
    const flightMinutes = legIds.reduce((s, id) => {
      const l = legs.get(id);
      return s + (l ? (l.sta.getTime() - l.std.getTime()) / 60_000 : 0);
    }, 0);
    for (const rank of Object.keys(complement) as CrewRank[]) {
      for (let seat = 0; seat < complement[rank]; seat++) {
        const candidates = crew
          .filter(
            (c) =>
              c.rank === rank &&
              c.baseIata === p.baseIata &&
              types.every((t) => c.qualifications.includes(t)) &&
              !(roster.get(c.id) ?? []).some((a) => a.pairing?.id === p.id),
          )
          .sort(
            (a, b) =>
              (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) ||
              a.staffNo.localeCompare(b.staffNo),
          );
        const extraFor = (c: CrewRecord): AssignmentRecord => ({
          id: randomUUID(),
          crewId: c.id,
          dutyType: 'FLIGHT',
          startAt: p.startAt,
          endAt: p.endAt,
          acknowledgedAt: null,
          pairing: { id: p.id, code: p.code, legIds },
        });
        for (const c of candidates) {
          const extra = extraFor(c);
          if (!fits(c, extra)) continue;
          roster.get(c.id)?.push(extra);
          load.set(c.id, (load.get(c.id) ?? 0) + flightMinutes);
          break;
        }
      }
    }
  }

  // Standby at the hub: one captain, first officer and cabin crew a day, from whoever is free.
  for (let day = 0; day < ROSTERED_DAYS; day++) {
    const date = addDays(firstDate, day);
    for (const rank of [
      'CAPTAIN',
      'FIRST_OFFICER',
      'CABIN_CREW',
    ] as CrewRank[]) {
      const candidates = crew
        .filter(
          (c) =>
            c.rank === rank &&
            c.baseIata === 'LOS' &&
            !c.qualifications.includes('B772'),
        )
        .filter(
          (c) =>
            !(roster.get(c.id) ?? []).some((a) => {
              const tz = tzOf(c);
              return (
                localDate(a.startAt, tz) === date ||
                localDate(new Date(a.endAt.getTime() - 1), tz) === date
              );
            }),
        )
        .sort(
          (a, b) =>
            (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) ||
            a.staffNo.localeCompare(b.staffNo),
        );
      for (const c of candidates) {
        const extra: AssignmentRecord = {
          id: randomUUID(),
          crewId: c.id,
          dutyType: 'STANDBY',
          startAt: zonedTimeToUtc(date, STANDBY_WINDOW.from, tzOf(c)),
          endAt: zonedTimeToUtc(date, STANDBY_WINDOW.to, tzOf(c)),
          acknowledgedAt: null,
          pairing: null,
        };
        if (!fits(c, extra)) continue;
        roster.get(c.id)?.push(extra);
        load.set(c.id, (load.get(c.id) ?? 0) + 60);
        break;
      }
    }
  }

  return [...roster.values()]
    .flat()
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
}
