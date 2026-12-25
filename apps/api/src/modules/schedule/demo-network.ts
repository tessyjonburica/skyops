import type { PrismaClient } from '../../generated/prisma/client.js';

/*
 * The SkyOps Air network for the demo: airports, aircraft types, fleet, routes and the
 * recurring schedule. SkyOps Air is fictional and mirrors Air Peace (ICAO APK) routes from Lagos
 * under its own brand. Used by the seed and by the demo reset.
 */

export const airports = [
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

export const aircraftTypes = [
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

// Fictional registrations; the 5N- prefix is Nigeria's. `home` is where each aircraft starts its
// rotations. Sized so the tail rotation (tail-rotation.ts) covers every leg with the planned gauge:
// six 737-500s for the domestic network (two overnight in Abuja), two 737-800s for Accra and two
// 777s for Dubai. The E195 stays a type crew can hold, with no aircraft in the fleet for now.
export const fleet = [
  { tail: '5N-SKA', typeCode: 'B738', home: 'LOS' },
  { tail: '5N-SKB', typeCode: 'B738', home: 'LOS' },
  { tail: '5N-SKC', typeCode: 'B735', home: 'LOS' },
  { tail: '5N-SKD', typeCode: 'B735', home: 'LOS' },
  { tail: '5N-SKE', typeCode: 'B735', home: 'LOS' },
  { tail: '5N-SKF', typeCode: 'B735', home: 'LOS' },
  { tail: '5N-SKG', typeCode: 'B735', home: 'ABV' },
  { tail: '5N-SKH', typeCode: 'B735', home: 'ABV' },
  { tail: '5N-SKI', typeCode: 'B772', home: 'LOS' },
  { tail: '5N-SKJ', typeCode: 'B772', home: 'DXB' },
];

/**
 * Departure gates. Wide-body gates take any aircraft; narrow-body gates only single-aisle ones.
 * Lagos has a domestic pier (D) and an international pier (I).
 */
const nb = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({
    code: `${prefix}${i + 1}`,
    size: 'NARROW_BODY' as const,
  }));
export const gates: Record<
  string,
  Array<{ code: string; size: 'NARROW_BODY' | 'WIDE_BODY' }>
> = {
  LOS: [
    ...nb('D', 6),
    { code: 'I1', size: 'WIDE_BODY' },
    { code: 'I2', size: 'WIDE_BODY' },
    { code: 'I3', size: 'NARROW_BODY' },
    { code: 'I4', size: 'NARROW_BODY' },
  ],
  ABV: nb('A', 4),
  PHC: nb('P', 3),
  KAN: nb('K', 2),
  ENU: nb('E', 2),
  ACC: [{ code: 'C1', size: 'WIDE_BODY' }, ...nb('C', 3).slice(1)],
  DXB: [
    { code: 'B21', size: 'WIDE_BODY' },
    { code: 'B22', size: 'WIDE_BODY' },
  ],
};

// Approximate block times in minutes; tune once the real schedule is mirrored.
export const routes: Array<[string, string, number]> = [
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
export const schedule: Array<[string, string, string, string, number[]]> = [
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
export const SEASON = { from: '2026-10-25', to: '2027-10-30' };

/**
 * Upserts the network and replaces the recurring schedule. Idempotent; legs are not touched
 * (schedule entries have no natural key, and legs don't reference them).
 */
export async function seedNetwork(prisma: PrismaClient): Promise<void> {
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
  for (const { home: _home, ...f } of fleet) {
    await prisma.aircraft.upsert({
      where: { tail: f.tail },
      update: f,
      create: f,
    });
  }
  for (const [airportIata, list] of Object.entries(gates)) {
    for (const g of list) {
      await prisma.gate.upsert({
        where: { airportIata_code: { airportIata, code: g.code } },
        update: { size: g.size, isActive: true },
        create: { airportIata, ...g },
      });
    }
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
}

/**
 * Puts every flight leg back to its planned state: scheduled, no estimates or actuals, no gate
 * and no aircraft (the seed assigns those again).
 * Legs themselves stay (bookings and ops history point at them).
 */
export async function resetFlightLegs(prisma: PrismaClient): Promise<number> {
  const { count } = await prisma.flightLeg.updateMany({
    data: {
      status: 'SCHEDULED',
      etd: null,
      eta: null,
      atd: null,
      ata: null,
      gateId: null,
      // Rotations are planned again from today's fleet: a tail kept from an older fleet plan can
      // leave later flights with no aircraft.
      tail: null,
      version: 0,
    },
  });
  return count;
}
