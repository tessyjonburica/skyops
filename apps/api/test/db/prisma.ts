import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';

/** A Prisma client for database tests. Fails loudly instead of hitting a default database. */
export function testPrisma(): PrismaClient {
  const url = process.env['DATABASE_URL'];
  if (!url)
    throw new Error('DATABASE_URL must point at a migrated test database');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

/** Creates the airports a test needs, so database tests work on an empty, unseeded database. */
export async function ensureAirports(
  prisma: PrismaClient,
  airports: Array<{
    iata: string;
    icao: string;
    country?: string;
    timeZone?: string;
  }>,
): Promise<void> {
  for (const a of airports) {
    await prisma.airport.upsert({
      where: { iata: a.iata },
      update: {},
      create: {
        iata: a.iata,
        icao: a.icao,
        name: a.iata,
        city: a.iata,
        country: a.country ?? 'NG',
        timeZone: a.timeZone ?? 'Africa/Lagos',
        latitude: 0,
        longitude: 0,
      },
    });
  }
}
