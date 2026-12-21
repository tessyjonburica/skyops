import type { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Clears what the demo left in ops: positions, turnaround task actuals, disruptions and recovery
 * plans. Call after reservations are wiped (rebooking offers and compensations point at plans).
 */
export async function wipeOps(
  prisma: PrismaClient,
): Promise<{ disruptions: number }> {
  return prisma.$transaction(async (tx) => {
    await tx.position.deleteMany();
    await tx.turnaroundTask.deleteMany();
    await tx.recoveryPlan.deleteMany();
    const { count } = await tx.disruption.deleteMany();
    return { disruptions: count };
  });
}
