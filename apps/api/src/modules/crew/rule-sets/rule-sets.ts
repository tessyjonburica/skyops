import type { RuleSetView } from '@skyops/domain';
import {
  CABIN_CREW_BASIC,
  FAA_PART_117_SIMPLIFIED,
  type RuleSet,
} from '@skyops/legality';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '../../../generated/prisma/client.js';
import type { ActiveRules } from '../roster/roster-legality.js';

/*
 * Rule sets are data (ADR 0004): versioned JSON rows in crew_rule_sets, one active per crew type.
 * The JSON is validated on the way out of the database, like any other boundary.
 */

const Band = {
  fromMinute: z.number().int().min(0),
  toMinute: z.number().int().max(1439),
};
const Rolling = z.object({
  windowHours: z.number().positive(),
  maxHours: z.number().positive(),
});

export const RuleSetSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.number().int().positive(),
  source: z.string(),
  appliesTo: z.enum(['FLIGHT_CREW', 'CABIN_CREW']),
  flightTimeTable: z
    .array(z.object({ ...Band, maxHours: z.number().positive() }))
    .optional(),
  fdpTable: z
    .array(
      z.object({
        ...Band,
        maxHoursBySegments: z.array(z.number().positive()).min(1),
      }),
    )
    .min(1),
  notAcclimatedReductionMinutes: z.number().min(0),
  minRestMinutes: z.number().min(0),
  weeklyRest: z
    .object({
      consecutiveHours: z.number().positive(),
      windowHours: z.number().positive(),
    })
    .optional(),
  cumulativeFdp: z.array(Rolling),
  cumulativeFlightTime: z.array(Rolling),
  warningMarginMinutes: z.number().min(0),
  licenceWarningDays: z.number().int().min(0).optional(),
}) satisfies z.ZodType<RuleSet>;

/** The sets the demo ships with; the first of each crew type is active. */
export const BUILT_IN_RULE_SETS: RuleSet[] = [
  FAA_PART_117_SIMPLIFIED,
  CABIN_CREW_BASIC,
];

/** The active set per crew type; falls back to the built-in sets on an empty database. */
export async function loadActiveRules(
  prisma: Pick<PrismaClient, 'ruleSet'>,
): Promise<ActiveRules> {
  const rows = await prisma.ruleSet.findMany({
    where: { isActive: true },
    orderBy: { version: 'desc' },
  });
  const sets = rows.map((r) => RuleSetSchema.parse(r.rules));
  return {
    flightCrew:
      sets.find((s) => s.appliesTo === 'FLIGHT_CREW') ??
      FAA_PART_117_SIMPLIFIED,
    cabinCrew:
      sets.find((s) => s.appliesTo === 'CABIN_CREW') ?? CABIN_CREW_BASIC,
  };
}

export async function listRuleSets(
  prisma: Pick<PrismaClient, 'ruleSet'>,
): Promise<RuleSetView[]> {
  const rows = await prisma.ruleSet.findMany({
    orderBy: [{ key: 'asc' }, { version: 'desc' }],
  });
  if (rows.length === 0) {
    return BUILT_IN_RULE_SETS.map((r) => ({ ...view(r), isActive: true }));
  }
  return rows.map((r) => ({
    ...view(RuleSetSchema.parse(r.rules)),
    isActive: r.isActive,
  }));
}

const view = (r: RuleSet): Omit<RuleSetView, 'isActive'> => ({
  key: r.id,
  version: r.version,
  name: r.name,
  source: r.source,
  appliesTo: r.appliesTo,
});

/** Stores the built-in sets (idempotent); each becomes active if its type has none active. */
export async function seedRuleSets(prisma: PrismaClient): Promise<void> {
  for (const r of BUILT_IN_RULE_SETS) {
    const rules = JSON.parse(JSON.stringify(r)) as Prisma.InputJsonObject;
    const activeOfType = await prisma.ruleSet.findMany({
      where: { isActive: true },
    });
    const hasActive = activeOfType.some(
      (row) =>
        RuleSetSchema.safeParse(row.rules).data?.appliesTo === r.appliesTo,
    );
    await prisma.ruleSet.upsert({
      where: { key_version: { key: r.id, version: r.version } },
      update: { name: r.name, rules },
      create: {
        key: r.id,
        version: r.version,
        name: r.name,
        rules,
        isActive: !hasActive,
      },
    });
  }
}
