import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@skyops/domain';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { hashPassword } from '../auth/passwords.js';

/** One shared demo login per role, password shown on the sign-in page. Idempotent. */
export async function seedDemoUsers(prisma: PrismaClient): Promise<number> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  for (const account of DEMO_ACCOUNTS) {
    const data = { ...account, isDemo: true, passwordHash };
    await prisma.user.upsert({
      where: { email: account.email },
      update: data,
      create: data,
    });
  }
  return DEMO_ACCOUNTS.length;
}

/**
 * Clears what visitors left in platform: the audit log, outbox, notifications and any account
 * someone registered. Demo accounts stay (seedDemoUsers restores their passwords and names).
 * Call after reservations are wiped, since bookings point at users.
 */
export async function wipePlatform(
  prisma: PrismaClient,
): Promise<{ users: number }> {
  return prisma.$transaction(async (tx) => {
    await tx.notification.deleteMany();
    await tx.outboxEvent.deleteMany();
    await tx.auditLog.deleteMany();
    const { count } = await tx.user.deleteMany({ where: { isDemo: false } });
    return { users: count };
  });
}
