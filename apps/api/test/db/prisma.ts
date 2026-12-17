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

/**
 * Deletes test flights and everything hanging off them: bookings on them (with passengers,
 * segments, tickets, payments, audit and outbox rows), seats, fare buckets and the legs.
 */
export async function cleanUpFlights(
  prisma: PrismaClient,
  flightNos: string[],
): Promise<void> {
  const legs = await prisma.flightLeg.findMany({
    where: { flightNo: { in: flightNos } },
    select: { id: true },
  });
  const legIds = legs.map((l) => l.id);
  const bookingIds = (
    await prisma.segment.findMany({
      where: { legId: { in: legIds } },
      select: { bookingId: true },
      distinct: ['bookingId'],
    })
  ).map((s) => s.bookingId);
  await prisma.$transaction([
    prisma.auditLog.deleteMany({
      where: { entity: 'Booking', entityId: { in: bookingIds } },
    }),
    prisma.outboxEvent.deleteMany({
      where: {
        OR: bookingIds.map((id) => ({
          payload: { path: ['bookingId'], equals: id },
        })),
      },
    }),
    prisma.seatInventory.deleteMany({ where: { legId: { in: legIds } } }),
    prisma.ticket.deleteMany({
      where: { segment: { bookingId: { in: bookingIds } } },
    }),
    prisma.segment.updateMany({
      where: { bookingId: { in: bookingIds } },
      data: { connectsToId: null },
    }),
    prisma.segment.deleteMany({ where: { bookingId: { in: bookingIds } } }),
    prisma.payment.deleteMany({ where: { bookingId: { in: bookingIds } } }),
    prisma.passenger.updateMany({
      where: { bookingId: { in: bookingIds } },
      data: { infantOfId: null },
    }),
    prisma.passenger.deleteMany({ where: { bookingId: { in: bookingIds } } }),
    prisma.booking.deleteMany({ where: { id: { in: bookingIds } } }),
    prisma.fareBucket.deleteMany({ where: { legId: { in: legIds } } }),
    prisma.flightLeg.deleteMany({ where: { id: { in: legIds } } }),
  ]);
}

/**
 * A test flight ENU→KAN (default 2027-01-15 09:00Z) flown by its own tail of the 60-seat TST3 test
 * type ("AB-CD" × 15 rows). Returns the leg id. Call cleanUpFlights first.
 */
export async function ensureTestCabin(
  prisma: PrismaClient,
  flightNo: string,
  tail: string,
  std = new Date('2027-01-15T09:00:00Z'),
): Promise<string> {
  await prisma.aircraftType.upsert({
    where: { code: 'TST3' },
    update: {},
    create: {
      code: 'TST3',
      name: 'Test cabin 60',
      seatsTotal: 60,
      minTurnaroundMin: 30,
      seatMap: {
        layout: 'AB-CD',
        rows: 15,
        exitRows: [],
        extraLegroomRows: [],
        blockedSeats: [],
      },
    },
  });
  await prisma.aircraft.upsert({
    where: { tail },
    update: {},
    create: { tail, typeCode: 'TST3' },
  });
  const route = await prisma.route.upsert({
    where: {
      originIata_destinationIata: { originIata: 'ENU', destinationIata: 'KAN' },
    },
    update: {},
    create: { originIata: 'ENU', destinationIata: 'KAN', blockMinutes: 60 },
  });
  const leg = await prisma.flightLeg.create({
    data: {
      flightNo,
      serviceDate: new Date(`${std.toISOString().slice(0, 10)}T00:00:00Z`),
      routeId: route.id,
      tail,
      std,
      sta: new Date(std.getTime() + 60 * 60_000),
    },
  });
  return leg.id;
}
