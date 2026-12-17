/**
 * Deterministic seed: the demo looks the same after every reset.
 * Phase 1 fills airports, aircraft types, fleet, routes and the recurring schedule for SkyOps Air,
 * which mirrors Air Peace (ICAO APK) routes from Lagos under its own fictional brand, then
 * generates 30 days of flight legs with Y/M/K/Q fare buckets and a believable load on each.
 *
 * TODO(Phase 1): seat inventory, demo users per role and a few hundred bookings (Faker with a fixed seed).
 * TODO(Phase 2): ~60 crew, pairings and rosters. TODO(Phase 4): the "bad day" scenario.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  DEMO_ACCOUNTS,
  DEMO_PASSWORD,
  SimulationClock,
  addDays,
  systemClock,
} from '@skyops/domain';
import { loadEnv } from '../src/config/env.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { hashPassword } from '../src/modules/platform/index.js';
import {
  openFareBuckets,
  openSeatInventory,
} from '../src/modules/reservations/index.js';
import {
  LEG_HORIZON_DAYS,
  findAircraftCabins,
  findFlightLegs,
  generateFlightLegs,
} from '../src/modules/schedule/index.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env['DATABASE_URL'] ?? '',
  }),
});

const airports = [
  {
    iata: 'LOS',
    icao: 'DNMM',
    name: 'Murtala Muhammed International',
    city: 'Lagos',
    country: 'NG',
    timeZone: 'Africa/Lagos',
    latitude: 6.5774,
    longitude: 3.3212,
  },
  {
    iata: 'ABV',
    icao: 'DNAA',
    name: 'Nnamdi Azikiwe International',
    city: 'Abuja',
    country: 'NG',
    timeZone: 'Africa/Lagos',
    latitude: 9.0068,
    longitude: 7.2632,
  },
  {
    iata: 'PHC',
    icao: 'DNPO',
    name: 'Port Harcourt International',
    city: 'Port Harcourt',
    country: 'NG',
    timeZone: 'Africa/Lagos',
    latitude: 5.0155,
    longitude: 6.9496,
  },
  {
    iata: 'KAN',
    icao: 'DNKN',
    name: 'Mallam Aminu Kano International',
    city: 'Kano',
    country: 'NG',
    timeZone: 'Africa/Lagos',
    latitude: 12.0476,
    longitude: 8.5246,
  },
  {
    iata: 'ENU',
    icao: 'DNEN',
    name: 'Akanu Ibiam International',
    city: 'Enugu',
    country: 'NG',
    timeZone: 'Africa/Lagos',
    latitude: 6.4743,
    longitude: 7.562,
  },
  {
    iata: 'ACC',
    icao: 'DGAA',
    name: 'Kotoka International',
    city: 'Accra',
    country: 'GH',
    timeZone: 'Africa/Accra',
    latitude: 5.6052,
    longitude: -0.1668,
  },
  {
    iata: 'DXB',
    icao: 'OMDB',
    name: 'Dubai International',
    city: 'Dubai',
    country: 'AE',
    timeZone: 'Asia/Dubai',
    latitude: 25.2528,
    longitude: 55.3644,
  },
];

const aircraftTypes = [
  {
    code: 'B735',
    name: 'Boeing 737-500',
    seatsTotal: 120,
    minTurnaroundMin: 35,
  },
  {
    code: 'B738',
    name: 'Boeing 737-800',
    seatsTotal: 168,
    minTurnaroundMin: 40,
  },
  {
    code: 'E195',
    name: 'Embraer 195-E2',
    seatsTotal: 124,
    minTurnaroundMin: 30,
  },
  {
    code: 'B772',
    name: 'Boeing 777-200ER',
    seatsTotal: 274,
    minTurnaroundMin: 90,
  },
];

/** Simple single-aisle cabin: 6 abreast, exit rows and extra-legroom rows marked. */
const narrowBodyMap = (rows: number) => ({
  layout: 'ABC-DEF',
  rows,
  exitRows: [14, 15],
  extraLegroomRows: [1, 14, 15],
  blockedSeats: [],
});

// Fictional registrations; the 5N- prefix is Nigeria's.
const fleet = [
  { tail: '5N-SKA', typeCode: 'B738' },
  { tail: '5N-SKB', typeCode: 'B738' },
  { tail: '5N-SKC', typeCode: 'B738' },
  { tail: '5N-SKD', typeCode: 'B735' },
  { tail: '5N-SKE', typeCode: 'B735' },
  { tail: '5N-SKF', typeCode: 'E195' },
  { tail: '5N-SKG', typeCode: 'E195' },
  { tail: '5N-SKH', typeCode: 'E195' },
  { tail: '5N-SKI', typeCode: 'B772' },
  { tail: '5N-SKJ', typeCode: 'B772' },
];

// Approximate block times in minutes; tune once the real schedule is mirrored.
const routes: Array<[string, string, number]> = [
  ['LOS', 'ABV', 75],
  ['LOS', 'PHC', 65],
  ['LOS', 'KAN', 105],
  ['LOS', 'ENU', 70],
  ['LOS', 'ACC', 70],
  ['LOS', 'DXB', 480],
  ['ABV', 'PHC', 70],
  ['ABV', 'KAN', 60],
];

const DAILY = [1, 2, 3, 4, 5, 6, 7];
const WEEKDAYS = [1, 2, 3, 4, 5];
const MON_SAT = [1, 2, 3, 4, 5, 6];

/**
 * Recurring schedule: [flight, from, to, local departure, ISO weekdays].
 * Outbound from Lagos uses even numbers, the return odd ones. Times are local at the origin.
 * LOS–DXB leaves late evening and arrives the next morning, so search shows "+1".
 */
const schedule: Array<[string, string, string, string, number[]]> = [
  ['SKO100', 'LOS', 'ABV', '07:00', DAILY],
  ['SKO101', 'ABV', 'LOS', '09:15', DAILY],
  ['SKO102', 'LOS', 'ABV', '11:30', DAILY],
  ['SKO103', 'ABV', 'LOS', '14:00', DAILY],
  ['SKO104', 'LOS', 'ABV', '17:00', DAILY],
  ['SKO105', 'ABV', 'LOS', '19:30', DAILY],
  ['SKO110', 'LOS', 'PHC', '07:30', DAILY],
  ['SKO111', 'PHC', 'LOS', '09:30', DAILY],
  ['SKO112', 'LOS', 'PHC', '16:00', DAILY],
  ['SKO113', 'PHC', 'LOS', '18:00', DAILY],
  ['SKO120', 'LOS', 'KAN', '08:00', DAILY],
  ['SKO121', 'KAN', 'LOS', '10:45', DAILY],
  ['SKO130', 'LOS', 'ENU', '09:00', DAILY],
  ['SKO131', 'ENU', 'LOS', '11:00', DAILY],
  ['SKO132', 'LOS', 'ENU', '15:30', DAILY],
  ['SKO133', 'ENU', 'LOS', '17:30', DAILY],
  ['SKO140', 'LOS', 'ACC', '08:30', DAILY],
  ['SKO141', 'ACC', 'LOS', '11:30', DAILY],
  ['SKO142', 'LOS', 'ACC', '18:00', WEEKDAYS],
  ['SKO143', 'ACC', 'LOS', '20:45', WEEKDAYS],
  ['SKO150', 'LOS', 'DXB', '23:15', [1, 3, 5, 7]],
  ['SKO151', 'DXB', 'LOS', '03:30', [1, 2, 4, 6]],
  ['SKO160', 'ABV', 'PHC', '10:00', DAILY],
  ['SKO161', 'PHC', 'ABV', '12:30', DAILY],
  ['SKO170', 'ABV', 'KAN', '08:15', MON_SAT],
  ['SKO171', 'KAN', 'ABV', '10:00', MON_SAT],
];

/** IATA northern winter 2026 and summer 2027 seasons, as one validity window. */
const SEASON = { from: '2026-10-25', to: '2027-10-30' };

/** Same clock rules as the API (ClockModule), so seeded legs start at the demo's "today". */
function seedClockNow(): Date {
  const env = loadEnv();
  return env.CLOCK_MODE === 'sim'
    ? new SimulationClock(new Date(env.SIM_START), env.SIM_SPEED).now()
    : systemClock.now();
}

/**
 * A believable, deterministic load: cheaper buckets fill first, and about 1 flight in 30 is
 * sold out. hashtext() of flight number, date and class makes it repeatable on every reset.
 */
async function loadFareBuckets(
  fromDate: string,
  toDate: string,
): Promise<number> {
  return prisma.$executeRaw`
    UPDATE res_fare_buckets AS b
    SET sold = CASE
      WHEN abs(hashtext(l."flightNo" || l."serviceDate"::text)) % 30 = 0 THEN b.capacity
      ELSE LEAST(b.capacity, floor(b.capacity
        * (abs(hashtext(l."flightNo" || l."serviceDate"::text || b.code)) % 100) / 100.0
        * CASE b.code WHEN 'Q' THEN 1.3 WHEN 'K' THEN 0.9 WHEN 'M' THEN 0.6 ELSE 0.3 END)::int)
    END
    FROM schedule_flight_legs AS l
    WHERE b."legId" = l.id AND l."serviceDate" BETWEEN ${fromDate}::date AND ${toDate}::date`;
}

/**
 * Marks as many seats SOLD as the leg's fare buckets have sold, scattered deterministically
 * (hashtext of flight, date and seat), so the seat map agrees with search. Seats sold by an
 * earlier seed run (SOLD with no segment) are reopened first, so a re-run stays consistent.
 */
async function loadSeats(fromDate: string, toDate: string): Promise<number> {
  await prisma.$executeRaw`
    UPDATE res_seat_inventory AS s
    SET status = 'OPEN'
    FROM schedule_flight_legs AS l
    WHERE s."legId" = l.id AND s.status = 'SOLD' AND s."segmentId" IS NULL
      AND l."serviceDate" BETWEEN ${fromDate}::date AND ${toDate}::date`;
  return prisma.$executeRaw`
    WITH sold AS (
      SELECT b."legId", sum(b.sold) AS n
      FROM res_fare_buckets AS b
      JOIN schedule_flight_legs AS l ON l.id = b."legId"
      WHERE l."serviceDate" BETWEEN ${fromDate}::date AND ${toDate}::date
      GROUP BY b."legId"
    ),
    ranked AS (
      SELECT s."legId", s."seatNo", row_number() OVER (
        PARTITION BY s."legId"
        ORDER BY hashtext(l."flightNo" || l."serviceDate"::text || s."seatNo")
      ) AS rn
      FROM res_seat_inventory AS s
      JOIN schedule_flight_legs AS l ON l.id = s."legId"
      WHERE s.status = 'OPEN'
        AND l."serviceDate" BETWEEN ${fromDate}::date AND ${toDate}::date
    )
    UPDATE res_seat_inventory AS s
    SET status = 'SOLD'
    FROM ranked AS r JOIN sold ON sold."legId" = r."legId"
    WHERE s."legId" = r."legId" AND s."seatNo" = r."seatNo" AND r.rn <= sold.n`;
}

async function main() {
  for (const a of airports) {
    await prisma.airport.upsert({
      where: { iata: a.iata },
      update: a,
      create: a,
    });
  }
  for (const t of aircraftTypes) {
    const data = { ...t, seatMap: narrowBodyMap(Math.ceil(t.seatsTotal / 6)) };
    await prisma.aircraftType.upsert({
      where: { code: t.code },
      update: data,
      create: data,
    });
  }
  for (const f of fleet) {
    await prisma.aircraft.upsert({
      where: { tail: f.tail },
      update: f,
      create: f,
    });
  }
  for (const [from, to, block] of routes) {
    for (const [o, d] of [
      [from, to],
      [to, from],
    ] as const) {
      await prisma.route.upsert({
        where: {
          originIata_destinationIata: { originIata: o, destinationIata: d },
        },
        update: { blockMinutes: block },
        create: { originIata: o, destinationIata: d, blockMinutes: block },
      });
    }
  }
  // Schedule entries have no natural key, so replace them wholesale. Legs don't reference them.
  const routeIds = new Map(
    (await prisma.route.findMany()).map((r) => [
      `${r.originIata}-${r.destinationIata}`,
      r.id,
    ]),
  );
  await prisma.scheduleEntry.deleteMany();
  await prisma.scheduleEntry.createMany({
    data: schedule.map(([flightNo, from, to, departureLocal, daysOfWeek]) => {
      const routeId = routeIds.get(`${from}-${to}`);
      if (!routeId) throw new Error(`No route ${from}-${to} for ${flightNo}`);
      return {
        flightNo,
        routeId,
        daysOfWeek,
        departureLocal,
        validFrom: new Date(`${SEASON.from}T00:00:00Z`),
        validTo: new Date(`${SEASON.to}T00:00:00Z`),
      };
    }),
  });

  const generated = await generateFlightLegs(prisma, seedClockNow());
  const lastDate = addDays(generated.firstDate, LEG_HORIZON_DAYS - 1);
  const legs = await findFlightLegs(prisma, {
    fromDate: generated.firstDate,
    toDate: lastDate,
  });
  const opened = await openFareBuckets(prisma, legs);
  const loaded = await loadFareBuckets(generated.firstDate, lastDate);
  const seats = await openSeatInventory(
    prisma,
    legs,
    await findAircraftCabins(
      prisma,
      legs.map((l) => l.aircraftType),
    ),
  );
  const seatsSold = await loadSeats(generated.firstDate, lastDate);

  // One shared demo login per role (password shown on the sign-in page).
  for (const account of DEMO_ACCOUNTS) {
    const data = {
      ...account,
      isDemo: true,
      passwordHash: await hashPassword(DEMO_PASSWORD),
    };
    await prisma.user.upsert({
      where: { email: account.email },
      update: data,
      create: data,
    });
  }

  console.log(
    `Seeded ${DEMO_ACCOUNTS.length} demo users, ${airports.length} airports, ${fleet.length} aircraft, ${routes.length * 2} routes, ` +
      `${schedule.length} schedule entries; legs ${generated.firstDate} to ${lastDate}: ` +
      `${generated.created} new (${legs.length} total), ${opened.created} new fare buckets, ${loaded} loaded, ` +
      `${seats.seats} new seats, ${seatsSold} seats sold.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
