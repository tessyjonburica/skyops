import type { PrismaClient } from '../../generated/prisma/client.js';

/** Removes every recovery plan (demo reset). Call after reservations are wiped (offers point at plans). */
export async function wipeRecoveryPlans(prisma: PrismaClient): Promise<number> {
  const { count } = await prisma.recoveryPlan.deleteMany();
  return count;
}
