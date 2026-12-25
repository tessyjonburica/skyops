import { FixedClock, TEST_CARDS } from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../../src/database/prisma.service.js';
import { resetDemo } from '../../src/demo/demo-seed.js';
import {
  BookingsService,
  SeatMapService,
} from '../../src/modules/reservations/index.js';
import { PaymentsService } from '../../src/modules/reservations/payments/payments.service.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import { testPrisma } from './prisma.js';

/**
 * The demo reset wipes every booking in the database, so it runs on its own (database test
 * files run one at a time) and seeds only two days to stay quick.
 */
describe('demo reset (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const clock = new FixedClock(new Date('2027-02-10T05:00:00Z'));
  const legs = new FlightLegsService(prisma, clock);
  const seats = new SeatMapService(prisma, clock, legs);
  const bookings = new BookingsService(prisma, clock, legs);
  const payments = new PaymentsService(prisma, clock, bookings);
  const DAYS = 2;

  /** What a visitor can see change: bookings, sold fares and seats, accounts, flight state. */
  async function snapshot() {
    const range = {
      serviceDate: {
        gte: new Date('2027-02-10T00:00:00Z'),
        lte: new Date('2027-02-11T00:00:00Z'),
      },
    };
    const sold = await prisma.fareBucket.aggregate({
      where: { leg: range },
      _sum: { sold: true },
    });
    return {
      bookings: await prisma.booking.count(),
      sold: sold._sum.sold ?? 0,
      seatsSold: await prisma.seatInventory.count({
        where: { status: 'SOLD', leg: range },
      }),
      seatsHeld: await prisma.seatInventory.count({
        where: { status: 'HELD' },
      }),
      users: await prisma.user.count({ where: { isDemo: false } }),
      demoUsers: await prisma.user.count({ where: { isDemo: true } }),
      delayed: await prisma.flightLeg.count({ where: { etd: { not: null } } }),
    };
  }

  afterAll(() => prisma.$disconnect());

  // Two full resets (seed, tail rotation, ops wipe) take ~5s on CI runners, over Vitest's default.
  const RESET_TEST_TIMEOUT_MS = 30_000;

  it(
    'returns the demo to the same seed after visitors book, register and ops change things',
    async () => {
      const first = await resetDemo(prisma, clock.now(), DAYS);
      expect(first).toMatchObject({
        firstDate: '2027-02-10',
        lastDate: '2027-02-11',
      });
      expect(first.legs).toBeGreaterThan(20);
      const seeded = await snapshot();
      expect(seeded).toMatchObject({
        bookings: 0,
        users: 0,
        demoUsers: 5,
        delayed: 0,
      });
      expect(seeded.sold).toBeGreaterThan(0);
      expect(seeded.seatsSold).toBe(seeded.sold);

      // A visitor books and pays, another holds a seat, someone registers, ops delays a flight.
      const [leg] = await legs.find({
        pairs: [{ origin: 'LOS', destination: 'ABV' }],
        fromDate: '2027-02-11',
        toDate: '2027-02-11',
      });
      if (!leg) throw new Error('no LOS-ABV leg seeded');
      const map = await seats.seatMap(leg.id);
      const open = map.rows
        .flatMap((r) => r.seats)
        .filter((s) => s?.status === 'OPEN')
        .map((s) => s!.seatNo);
      const hold = await seats.hold(leg.id, {
        party: { adults: 1, children: 0, infants: 0 },
        seats: [open[0]!],
      });
      const { locator } = await bookings.create(
        {
          legIds: [leg.id],
          holdId: hold.holdId,
          contact: { email: 'visitor@example.com' },
          passengers: [{ type: 'ADT', firstName: 'Ada', lastName: 'Obi' }],
        },
        null,
      );
      await payments.pay(
        locator,
        randomUUID(),
        {
          lastName: 'Obi',
          card: {
            number: TEST_CARDS.approve,
            expiry: '12/30',
            holder: 'Ada Obi',
          },
        },
        null,
      );
      await seats.hold(leg.id, {
        party: { adults: 1, children: 0, infants: 0 },
        seats: [open[1]!],
      });
      await prisma.user.create({
        data: {
          email: 'visitor@example.com',
          displayName: 'Visitor',
          role: 'PASSENGER',
          passwordHash: 'x',
        },
      });
      await prisma.flightLeg.update({
        where: { id: leg.id },
        data: {
          etd: new Date(leg.std.getTime() + 3_600_000),
          status: 'DELAYED',
        },
      });
      // A tail left over from an older fleet plan: a 737-500 on a 737-800 route.
      const [accra] = await legs.find({
        pairs: [{ origin: 'LOS', destination: 'ACC' }],
        fromDate: '2027-02-11',
        toDate: '2027-02-11',
      });
      await prisma.flightLeg.update({
        where: { id: accra!.id },
        data: { tail: '5N-SKC' },
      });
      const dirty = await snapshot();
      expect(dirty).toMatchObject({
        bookings: 1,
        sold: seeded.sold + 1,
        users: 1,
        seatsHeld: 1,
        delayed: 1,
      });

      const again = await resetDemo(prisma, clock.now(), DAYS);
      expect(again).toMatchObject({
        bookingsRemoved: 1,
        usersRemoved: 1,
        legs: first.legs,
        legsCreated: 0,
      });
      expect(await snapshot()).toEqual(seeded);
      const [replanned] = await legs.get([accra!.id]);
      expect(replanned!.aircraftType).toBe('B738');
      expect(
        await prisma.flightLeg.count({
          where: {
            tail: null,
            serviceDate: {
              gte: new Date('2027-02-10T00:00:00Z'),
              lte: new Date('2027-02-11T00:00:00Z'),
            },
          },
        }),
      ).toBe(0);
    },
    RESET_TEST_TIMEOUT_MS,
  );
});
