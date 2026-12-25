import { FixedClock } from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../../src/database/prisma.service.js';
import type { OutboxRelay } from '../../src/modules/platform/index.js';
import {
  BookingsService,
  RecoveryBookingsService,
  SeatInventoryService,
  SeatMapService,
  openFareBuckets,
} from '../../src/modules/reservations/index.js';
import {
  moveSegments,
  undoMove,
} from '../../src/modules/reservations/recovery/segment-moves.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import {
  cleanUpFlights,
  ensureAirports,
  ensureTestCabin,
  testPrisma,
} from './prisma.js';

/** Rebooking a party onto a nearly full flight: what a plan counts on must really be sellable. */
describe('moving a party onto a nearly full flight (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const now = new Date('2027-01-14T06:00:00Z');
  const clock = new FixedClock(now);
  const legs = new FlightLegsService(prisma, clock);
  const seats = new SeatMapService(prisma, clock, legs);
  const bookings = new BookingsService(prisma, clock, legs);
  const recovery = new RecoveryBookingsService(prisma, clock, {
    nudge: () => undefined,
    on: () => undefined,
  } as unknown as OutboxRelay);
  const FLIGHTS = ['SKO9961', 'SKO9962'];
  let fromLeg = '';
  let toLeg = '';

  const soldOn = async (legId: string) =>
    (await prisma.fareBucket.findMany({ where: { legId } })).reduce(
      (n, b) => n + b.sold,
      0,
    );
  const ownedSeats = (legId: string) =>
    prisma.seatInventory.count({
      where: { legId, status: 'SOLD', segmentId: { not: null } },
    });

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'ENU', icao: 'DNEN' },
      { iata: 'KAN', icao: 'DNKN' },
    ]);
    await cleanUpFlights(prisma, FLIGHTS);
    fromLeg = await ensureTestCabin(prisma, FLIGHTS[0]!, '5N-TSF');
    toLeg = await ensureTestCabin(
      prisma,
      FLIGHTS[1]!,
      '5N-TSF',
      new Date('2027-01-15T14:00:00Z'),
    );
    const both = await legs.get([fromLeg, toLeg]);
    await new SeatInventoryService(prisma, legs).open(both);
    await openFareBuckets(prisma, both);

    // Four seats left, two in each of two fares, and three of them under a hold that ran out.
    const buckets = await prisma.fareBucket.findMany({
      where: { legId: toLeg },
      orderBy: { priceMinor: 'asc' },
    });
    for (const [i, b] of buckets.entries()) {
      await prisma.fareBucket.update({
        where: { id: b.id },
        data: { sold: b.capacity - (i < 2 ? 2 : 0) },
      });
    }
    const free = ['1A', '1B', '1C', '1D'];
    await prisma.seatInventory.updateMany({
      where: { legId: toLeg, seatNo: { notIn: free } },
      data: { status: 'SOLD' },
    });
    await prisma.seatInventory.updateMany({
      where: { legId: toLeg, seatNo: { in: free.slice(1) } },
      data: {
        status: 'HELD',
        holdId: randomUUID(),
        heldUntil: new Date(now.getTime() - 60_000),
      },
    });
  });

  afterAll(async () => {
    await cleanUpFlights(prisma, FLIGHTS);
    await prisma.$disconnect();
  });

  it('seats four people across two fares, and puts them back', async () => {
    const hold = await seats.hold(fromLeg, {
      party: { adults: 4, children: 0, infants: 1 },
      seats: ['5A', '5B', '5C', '5D'],
    });
    const { locator } = await bookings.create(
      {
        legIds: [fromLeg],
        holdId: hold.holdId,
        contact: { email: 'ada@example.com' },
        passengers: [
          ...['Ada', 'Ben', 'Chi', 'Dan'].map((firstName) => ({
            type: 'ADT' as const,
            firstName,
            lastName: 'Obi',
          })),
          { type: 'INF', firstName: 'Zara', lastName: 'Obi', infantOf: 0 },
        ],
      },
      null,
    );
    const booking = await prisma.booking.findUniqueOrThrow({
      where: { locator },
      include: { segments: true },
    });
    const before = { from: await soldOn(fromLeg), to: await soldOn(toLeg) };

    expect((await recovery.seatsLeft([toLeg])).get(toLeg)).toBe(4);
    const move = await prisma.$transaction((tx) =>
      moveSegments(tx, {
        bookingId: booking.id,
        segmentIds: booking.segments.map((s) => s.id),
        toLegIds: [toLeg],
        now,
      }),
    );
    const moved = await prisma.segment.findMany({
      where: { id: { in: move.newSegmentIds } },
      include: { seat: true },
    });
    expect(moved).toHaveLength(5);
    expect(new Set(moved.map((s) => s.fareBucketId)).size).toBe(2);
    expect(
      moved.flatMap((s) => (s.seat ? [s.seat.seatNo] : [])).sort(),
    ).toEqual(['1A', '1B', '1C', '1D']);
    expect(await soldOn(toLeg)).toBe(before.to + 4);
    expect((await recovery.seatsLeft([toLeg])).get(toLeg)).toBe(0);

    await prisma.$transaction((tx) => undoMove(tx, move, now));
    expect(await soldOn(toLeg)).toBe(before.to);
    expect(await soldOn(fromLeg)).toBe(before.from);
    expect(await ownedSeats(fromLeg)).toBe(4);
    expect(await ownedSeats(toLeg)).toBe(0);
  });

  it('does not count seats someone is holding right now', async () => {
    await seats.hold(toLeg, {
      party: { adults: 1, children: 0, infants: 0 },
      seats: ['1A'],
    });
    expect((await recovery.seatsLeft([toLeg])).get(toLeg)).toBe(3);
  });
});
