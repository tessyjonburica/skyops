import type { PrismaClient } from '../../../generated/prisma/client.js';

/** Display names of these users (for "locked by" and "approved by" on recovery plans). */
export async function displayNames(
  prisma: Pick<PrismaClient, 'user'>,
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, displayName: true },
  });
  return new Map(rows.map((r) => [r.id, r.displayName]));
}

/** The id of the user with this email, or null. */
export async function userIdByEmail(
  prisma: Pick<PrismaClient, 'user'>,
  email: string,
): Promise<string | null> {
  const row = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  return row?.id ?? null;
}
