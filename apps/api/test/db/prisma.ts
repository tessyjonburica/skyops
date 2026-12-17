import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';

/** A Prisma client for database tests. Fails loudly instead of hitting a default database. */
export function testPrisma(): PrismaClient {
  const url = process.env['DATABASE_URL'];
  if (!url)
    throw new Error('DATABASE_URL must point at a migrated test database');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}
