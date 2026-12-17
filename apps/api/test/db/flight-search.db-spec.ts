import {
  FixedClock,
  FlightSearchResult,
  addDays,
  isoWeekday,
} from '@skyops/domain';
import { openFareBuckets } from '../../src/modules/reservations/index.js';
import { FlightSearchService } from '../../src/modules/reservations/search/flight-search.service.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import type { PrismaService } from '../../src/database/prisma.service.js';
import { ensureAircraftTypes, ensureAirports, testPrisma } from './prisma.js';

/**
 * Leg generation → fare buckets → search, against a real migrated database.
 * Uses its own route (ENU–KAN, not in the seed) and flight numbers so it cannot clash with seed data.
 */
describe('flight search end to end (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  // Friday 2027-01-15, 05:00 LT in Lagos.
  const clock = new FixedClock(new Date('2027-01-15T04:00:00Z'));
  const legs = new FlightLegsService(prisma, clock);
  const search = new FlightSearchService(prisma, clock, legs);
  const flights = ['SKO9901', 'SKO9902', 'SKO9903'];
  const routeIds: string[] = [];

  async function cleanUp() {
    await prisma.fareBucket.deleteMany({
      where: { leg: { flightNo: { in: flights } } },
    });
    await prisma.flightLeg.deleteMany({ where: { flightNo: { in: flights } } });
    await prisma.scheduleEntry.deleteMany({
      where: { flightNo: { in: flights } },
    });
  }

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'LOS', icao: 'DNMM' },
      { iata: 'ENU', icao: 'DNEN' },
      { iata: 'KAN', icao: 'DNKN' },
    ]);
    await ensureAircraftTypes(prisma);
    await cleanUp();
    const route = async (o: string, d: string, block: number) =>
      (
        await prisma.route.upsert({
          where: {
            originIata_destinationIata: { originIata: o, destinationIata: d },
          },
          update: {},
          create: { originIata: o, destinationIata: d, blockMinutes: block },
        })
      ).id;
    routeIds.push(
      await route('ENU', 'LOS', 70),
      await route('LOS', 'KAN', 105),
    );
    const season = {
      validFrom: new Date('2026-10-25'),
      validTo: new Date('2027-10-30'),
    };
    await prisma.scheduleEntry.createMany({
      data: [
        {
          flightNo: 'SKO9901',
          routeId: routeIds[0] ?? '',
          daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
          departureLocal: '07:00',
          ...season,
        },
        {
          flightNo: 'SKO9902',
          routeId: routeIds[1] ?? '',
          daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
          departureLocal: '09:30',
          ...season,
        },
        // Weekends only: absent on Friday 15th.
        {
          flightNo: 'SKO9903',
          routeId: routeIds[1] ?? '',
          daysOfWeek: [6, 7],
          departureLocal: '12:00',
          ...season,
        },
      ],
    });
  });

  afterAll(async () => {
    if (!process.env['KEEP']) await cleanUp();
    await prisma.$disconnect();
  });

  it('generates 30 days of legs once, and again creates nothing', async () => {
    const first = await legs.generate();
    expect(first.firstDate).toBe('2027-01-15');
    const ours = await prisma.flightLeg.count({
      where: { flightNo: { in: flights } },
    });
    // 30 days × 2 daily flights, plus the weekend-only flight on each Saturday and Sunday.
    const weekendDays = Array.from({ length: 30 }, (_, i) =>
      isoWeekday(addDays('2027-01-15', i)),
    ).filter((d) => d >= 6).length;
    expect(ours).toBe(30 * 2 + weekendDays);
    const again = await legs.generate();
    expect(
      await prisma.flightLeg.count({ where: { flightNo: { in: flights } } }),
    ).toBe(ours);
    expect(again.created).toBeLessThanOrEqual(first.created);
  });

  it('opens four fare buckets per new leg, idempotently', async () => {
    const ours = await legs.find({
      pairs: [
        { origin: 'ENU', destination: 'LOS' },
        { origin: 'LOS', destination: 'KAN' },
      ],
      fromDate: '2027-01-15',
      toDate: '2027-02-13',
    });
    const mine = ours.filter((l) => flights.includes(l.flightNo));
    const opened = await openFareBuckets(prisma, mine);
    expect(opened.created).toBe(mine.length * 4);
    expect((await openFareBuckets(prisma, mine)).created).toBe(0);
  });

  it('finds the ENU → KAN connection via LOS and returns a valid contract', async () => {
    const result = await search.search({
      from: 'ENU',
      to: 'KAN',
      date: '2027-01-15',
      pax: 2,
    });
    expect(FlightSearchResult.safeParse(result).success).toBe(true);
    const viaLos = result.outbound.itineraries.filter(
      (i) => i.segments.map((s) => s.flightNo).join() === 'SKO9901,SKO9902',
    );
    expect(viaLos).toHaveLength(1);
    expect(viaLos[0]).toMatchObject({ stops: 1, soldOut: false });
    expect(viaLos[0]?.segments[1]?.fareClass).toBe('Q');
    expect(result.outbound.dateStrip).toHaveLength(7);
    // Days before "today" are not sold.
    expect(
      result.outbound.dateStrip
        .slice(0, 3)
        .every((d) => d.cheapestMinor === null),
    ).toBe(true);
  });

  it('moves up a fare class when the cheaper bucket cannot seat the party', async () => {
    const leg = (
      await legs.find({
        pairs: [{ origin: 'LOS', destination: 'KAN' }],
        fromDate: '2027-01-15',
        toDate: '2027-01-15',
      })
    ).find((l) => l.flightNo === 'SKO9902');
    if (!leg) throw new Error('missing leg');
    const q = await prisma.fareBucket.findUniqueOrThrow({
      where: { legId_code: { legId: leg.id, code: 'Q' } },
    });
    await prisma.fareBucket.update({
      where: { id: q.id },
      data: { sold: q.capacity - 1 },
    });
    const result = await search.search({
      from: 'ENU',
      to: 'KAN',
      date: '2027-01-15',
      pax: 2,
    });
    const it = result.outbound.itineraries.find(
      (i) => i.segments[1]?.legId === leg.id,
    );
    expect(it?.segments[1]?.fareClass).toBe('K');
  });
});
