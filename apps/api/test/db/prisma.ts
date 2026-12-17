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

/** The planned-gauge aircraft types (B735, B738, B772) with a simple cabin, for empty databases. */
export async function ensureAircraftTypes(prisma: PrismaClient): Promise<void> {
  const types = [
    { code: 'B735', name: 'Boeing 737-500', seatsTotal: 120, rows: 20 },
    { code: 'B738', name: 'Boeing 737-800', seatsTotal: 168, rows: 28 },
    { code: 'B772', name: 'Boeing 777-200ER', seatsTotal: 274, rows: 46 },
  ];
  for (const { rows, ...t } of types) {
    await prisma.aircraftType.upsert({
      where: { code: t.code },
      update: {},
      create: {
        ...t,
        minTurnaroundMin: 40,
        seatMap: {
          layout: 'ABC-DEF',
          rows,
          exitRows: [],
          extraLegroomRows: [],
          blockedSeats: [],
        },
      },
    });
  }
}
