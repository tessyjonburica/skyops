import type { PrismaClient } from '../../../generated/prisma/client.js';
import type { LegSummary } from '../../schedule/index.js';
import { planBuckets } from './fare-plan.js';

/** A fare bucket as search sees it. */
export interface BucketAvailability {
  legId: string;
  code: string;
  priceMinor: number;
  currency: string;
  available: number;
  refundable: boolean;
  changeFeeMinor: number;
  baggageKg: number;
}

/**
 * Opens Y/M/K/Q buckets on legs that have none yet. Idempotent ((leg_id, code) is unique),
 * so it is safe to run after every leg generation.
 */
export async function openFareBuckets(
  prisma: PrismaClient,
  legs: LegSummary[],
): Promise<{ created: number }> {
  if (legs.length === 0) return { created: 0 };
  // Grouped in the database: Prisma's `distinct` would load every row to do it here.
  const existing = await prisma.fareBucket.groupBy({
    by: ['legId'],
    where: { legId: { in: legs.map((l) => l.id) } },
  });
  const done = new Set(existing.map((b) => b.legId));
  const data = legs
    .filter((l) => !done.has(l.id))
    .flatMap((l) =>
      planBuckets({
        originCountry: l.originCountry,
        destinationCountry: l.destinationCountry,
        blockMinutes: Math.round((l.sta.getTime() - l.std.getTime()) / 60_000),
        seats: l.seatsTotal,
      }).map((b) => ({ ...b, legId: l.id })),
    );
  if (data.length === 0) return { created: 0 };
  const { count } = await prisma.fareBucket.createMany({
    data,
    skipDuplicates: true,
  });
  return { created: count };
}

/** Every bucket on the given legs, with seats still for sale. */
export async function bucketAvailability(
  prisma: PrismaClient,
  legIds: string[],
): Promise<BucketAvailability[]> {
  if (legIds.length === 0) return [];
  const buckets = await prisma.fareBucket.findMany({
    where: { legId: { in: legIds } },
  });
  return buckets.map((b) => ({
    legId: b.legId,
    code: b.code,
    priceMinor: b.priceMinor,
    currency: b.currency,
    available: Math.max(0, b.capacity - b.sold),
    refundable: b.refundable,
    changeFeeMinor: b.changeFeeMinor,
    baggageKg: b.baggageKg,
  }));
}
