import type { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Clears what the demo left in ops: positions, turnaround task actuals and disruptions. Call after
 * the disruption engine's recovery plans are wiped (they point at disruptions).
 */
export async function wipeOps(
  prisma: PrismaClient,
): Promise<{ disruptions: number }> {
  return prisma.$transaction(async (tx) => {
    await tx.position.deleteMany();
    await tx.turnaroundTask.deleteMany();
    const { count } = await tx.disruption.deleteMany();
    return { disruptions: count };
  });
}
