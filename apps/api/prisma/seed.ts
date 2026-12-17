/**
 * Deterministic seed: the demo looks the same after every reset.
 * Phase 1 fills airports, aircraft types, fleet and routes for SkyOps Air,
 * which mirrors Air Peace (ICAO APK) routes from Lagos under its own fictional brand.
 *
 * TODO(Phase 1): schedule entries, 30 days of flight legs, fare buckets with fare rules,
 * seat inventory, demo users per role and a few hundred bookings (Faker with a fixed seed).
 * TODO(Phase 2): ~60 crew, pairings and rosters. TODO(Phase 4): the "bad day" scenario.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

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
  console.log(
    `Seeded ${airports.length} airports, ${fleet.length} aircraft, ${routes.length * 2} routes.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
