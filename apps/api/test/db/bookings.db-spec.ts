import { ConflictException, NotFoundException } from '@nestjs/common';
import { FixedClock, type CreateBookingRequest } from '@skyops/domain';
import type { PrismaService } from '../../src/database/prisma.service.js';
import {
  BookingsService,
  SeatInventoryService,
  SeatMapService,
  openFareBuckets,
} from '../../src/modules/reservations/index.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import { cleanUpFlights, ensureAirports, testPrisma } from './prisma.js';

/**
 * Booking (PNR) creation against a real database, including the Phase 1 exit criterion:
 * 50 parallel bookings for the last seat give exactly one sale.
 * Own aircraft type (TST3: "AB-CD" × 15 rows = 60 seats), tail and flight number.
 */
describe('bookings (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const start = new Date('2027-01-15T04:00:00Z');
  const clock = new FixedClock(start);
  const legs = new FlightLegsService(prisma, clock);
  const inventory = new SeatInventoryService(prisma, legs);
  const seats = new SeatMapService(prisma, clock, legs);
  const bookings = new BookingsService(prisma, clock, legs);
  const FLIGHT = 'SKO9921';
  let legId = '';

  const bucket = (code: string) =>
    prisma.fareBucket.findUniqueOrThrow({
      where: { legId_code: { legId, code } },
    });
  const seat = (seatNo: string) =>
    prisma.seatInventory.findUniqueOrThrow({
      where: { legId_seatNo: { legId, seatNo } },
    });

  async function holdFor(
    seatNos: string[],
    party = { adults: seatNos.length, children: 0, infants: 0 },
  ) {
    return seats.hold(legId, { party, seats: seatNos });
  }

  const family = (holdId: string): CreateBookingRequest => ({
    legIds: [legId],
    holdId,
    contact: { email: 'ada@example.com' },
    passengers: [
      { type: 'ADT', firstName: 'Ada', lastName: 'Obi' },
      { type: 'CHD', firstName: 'Tobi', lastName: 'Obi' },
      { type: 'INF', firstName: 'Zara', lastName: 'Obi', infantOf: 0 },
    ],
  });

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'ENU', icao: 'DNEN' },
      { iata: 'KAN', icao: 'DNKN' },
    ]);
    await cleanUpFlights(prisma, [FLIGHT]);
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
      where: { tail: '5N-TSB' },
      update: {},
      create: { tail: '5N-TSB', typeCode: 'TST3' },
    });
    const route = await prisma.route.upsert({
      where: {
        originIata_destinationIata: {
          originIata: 'ENU',
          destinationIata: 'KAN',
        },
      },
      update: {},
      create: { originIata: 'ENU', destinationIata: 'KAN', blockMinutes: 60 },
    });
    legId = (
      await prisma.flightLeg.create({
        data: {
          flightNo: FLIGHT,
          serviceDate: new Date('2027-01-15T00:00:00Z'),
          routeId: route.id,
          tail: '5N-TSB',
          std: new Date('2027-01-15T09:00:00Z'),
          sta: new Date('2027-01-15T10:00:00Z'),
        },
      })
    ).id;
    const [leg] = await legs.get([legId]);
    if (!leg) throw new Error('leg missing');
    await inventory.open([leg]);
    await openFareBuckets(prisma, [leg]);
  });

  afterAll(async () => {
    await cleanUpFlights(prisma, [FLIGHT]);
    await prisma.$disconnect();
  });

  beforeEach(() => clock.set(start));

  it('quotes the cheapest class for the party, infants at 10%', async () => {
    const q = await bookings.quote({
      legIds: [legId],
      party: { adults: 1, children: 1, infants: 1 },
    });
    const qPrice = (await bucket('Q')).priceMinor;
    expect(q.legs[0]?.rules.fareClass).toBe('Q');
    expect(q.totalMinor).toBe(2 * qPrice + Math.round(qPrice / 1000) * 100);
  });

  it('turns a hold into a HELD booking in one transaction', async () => {
    const before = (await bucket('Q')).sold;
    const hold = await holdFor(['1A', '1B'], {
      adults: 1,
      children: 1,
      infants: 1,
    });
    const booking = await bookings.create(family(hold.holdId), null);

    expect(booking.locator).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(booking).toMatchObject({ status: 'HELD', contactLastName: 'OBI' });
    expect(booking.expiresAt).toBe('2027-01-15T04:30:00.000Z');
    expect(booking.passengers.map((p) => p.type)).toEqual([
      'ADT',
      'CHD',
      'INF',
    ]);
    const infant = booking.passengers[2];
    expect(infant?.infantOfId).toBe(booking.passengers[0]?.id);
    expect(booking.segments.map((s) => s.seatNo)).toEqual(['1A', '1B', null]);
    expect((await bucket('Q')).sold).toBe(before + 2); // the infant takes no seat

    const sold = await seat('1A');
    expect(sold).toMatchObject({ status: 'SOLD', holdId: null });
    expect(sold.segmentId).toBe(booking.segments[0]?.id);

    const row = await prisma.booking.findUniqueOrThrow({
      where: { locator: booking.locator },
    });
    expect(await prisma.auditLog.count({ where: { entityId: row.id } })).toBe(
      1,
    );
    expect(
      await prisma.outboxEvent.count({
        where: {
          type: 'booking.created',
          payload: { path: ['bookingId'], equals: row.id },
        },
      }),
    ).toBe(1);

    // Public lookup: any case of a passenger's last name; anything else is the same 404.
    expect((await bookings.lookup(booking.locator, ' obi ')).locator).toBe(
      booking.locator,
    );
    await expect(
      bookings.lookup(booking.locator, 'Okafor'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(bookings.lookup('ZZZZZZ', 'Obi')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses an expired hold and a fare that went up, changing nothing', async () => {
    const hold = await holdFor(['2A', '2B'], {
      adults: 1,
      children: 1,
      infants: 1,
    });
    const qBefore = (await bucket('Q')).sold;
    await expect(
      bookings.create({ ...family(hold.holdId), quotedTotalMinor: 1 }, null),
    ).rejects.toMatchObject({ response: { title: 'Fare changed' } });
    expect((await bucket('Q')).sold).toBe(qBefore);
    expect((await seat('2A')).status).toBe('HELD');

    clock.set(new Date(start.getTime() + 10 * 60_000));
    await expect(
      bookings.create(family(hold.holdId), null),
    ).rejects.toMatchObject({
      response: { title: 'Seat hold expired' },
    });
  });

  it('expires an unpaid booking after 30 minutes and gives everything back', async () => {
    const hold = await holdFor(['3A']);
    const qBefore = (await bucket('Q')).sold;
    const booking = await bookings.create(
      {
        legIds: [legId],
        holdId: hold.holdId,
        contact: { email: 'ada@example.com' },
        passengers: [{ type: 'ADT', firstName: 'Ada', lastName: 'Eze' }],
      },
      null,
    );
    expect((await bucket('Q')).sold).toBe(qBefore + 1);

    clock.set(new Date(start.getTime() + 30 * 60_000));
    const expired = await bookings.lookup(booking.locator, 'Eze');
    expect(expired.status).toBe('EXPIRED');
    expect(expired.segments[0]?.status).toBe('CANCELLED');
    expect((await bucket('Q')).sold).toBe(qBefore);
    expect(await seat('3A')).toMatchObject({ status: 'OPEN', segmentId: null });
  });

  it('sells the last seat to exactly one of 50 parallel bookings', async () => {
    // One sellable seat left across all fare classes on the flight.
    for (const code of ['Y', 'M', 'K']) {
      const b = await bucket(code);
      await prisma.fareBucket.update({
        where: { id: b.id },
        data: { sold: b.capacity },
      });
    }
    const q = await bucket('Q');
    await prisma.fareBucket.update({
      where: { id: q.id },
      data: { sold: q.capacity - 1 },
    });

    // 50 different people each hold a different seat (holds are per seat; the fare is shared).
    const open = await prisma.seatInventory.findMany({
      where: { legId, status: 'OPEN' },
      orderBy: { seatNo: 'asc' },
      take: 50,
    });
    expect(open).toHaveLength(50);
    const holds = await Promise.all(open.map((s) => holdFor([s.seatNo])));

    const results = await Promise.allSettled(
      holds.map((h, i) =>
        bookings.create(
          {
            legIds: [legId],
            holdId: h.holdId,
            contact: { email: `racer${i}@example.com` },
            passengers: [
              {
                type: 'ADT',
                firstName: 'Racer',
                lastName: `Number${'abcdefghij'[i % 10]}`,
              },
            ],
          },
          null,
        ),
      ),
    );
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(49);
    for (const r of lost) {
      expect(r.reason).toBeInstanceOf(ConflictException);
      expect((r.reason as ConflictException).getResponse()).toMatchObject({
        title: 'Sold out',
      });
    }
    const after = await bucket('Q');
    expect(after.sold).toBe(after.capacity);
    expect(
      await prisma.seatInventory.count({
        where: { legId, status: 'SOLD', segmentId: { not: null } },
      }),
    ).toBe(2 + 1); // 1A, 1B from the family booking, and the single winner
  });
});
