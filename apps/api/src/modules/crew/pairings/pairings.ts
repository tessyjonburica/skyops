import type { PrismaClient } from '../../../generated/prisma/client.js';
import type { LegSummary } from '../../schedule/index.js';
import { planPairings } from './pairing-plan.js';

/**
 * Stores the planned pairings for these legs. Idempotent: codes are unique, so a pairing that
 * already exists is left as it is (with its crew).
 */
export async function savePairings(
  prisma: PrismaClient,
  legs: LegSummary[],
): Promise<number> {
  const planned = planPairings(legs);
  if (planned.length === 0) return 0;
  const { count } = await prisma.pairing.createMany({
    data: planned.map(({ code, base, startAt, endAt }) => ({
      code,
      baseIata: base,
      startAt,
      endAt,
    })),
    skipDuplicates: true,
  });
  const ids = new Map(
    (
      await prisma.pairing.findMany({
        where: { code: { in: planned.map((p) => p.code) } },
        select: { id: true, code: true },
      })
    ).map((p) => [p.code, p.id]),
  );
  await prisma.pairingLeg.createMany({
    data: planned.flatMap((p) =>
      p.legIds.map((legId, position) => ({
        pairingId: ids.get(p.code) as string,
        position,
        legId,
      })),
    ),
    skipDuplicates: true,
  });
  return count;
}
