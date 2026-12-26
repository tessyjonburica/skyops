import { HttpException } from '@nestjs/common';
import { FixedClock, TEST_CARDS, type PayRequest } from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../../src/database/prisma.service.js';
import {
  BookingsService,
  SeatInventoryService,
  SeatMapService,
  openFareBuckets,
} from '../../src/modules/reservations/index.js';
import { PaymentsService } from '../../src/modules/reservations/payments/payments.service.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import {
  cleanUpFlights,
  ensureAirports,
  ensureTestCabin,
  testPrisma,
} from './prisma.js';

/** Simulated payment with idempotency keys, then ticketing, against a real database. */
describe('payments (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const start = new Date('2027-01-15T04:00:00Z');
  const clock = new FixedClock(start);
  const legs = new FlightLegsService(prisma, clock);
  const seats = new SeatMapService(prisma, clock, legs);
  const bookings = new BookingsService(prisma, clock, legs);
  const payments = new PaymentsService(prisma, clock, bookings);
  const FLIGHT = 'SKO9931';
  let legId = '';
  let nextRow = 1;

  const card = (number: string = TEST_CARDS.approve): PayRequest => ({
    lastName: 'Obi',
    card: { number, expiry: '12/30', holder: 'Ada Obi' },
  });

  /** A fresh HELD booking for one adult and a lap infant. */
  async function book(): Promise<string> {
    const seatNo = `${nextRow++}A`;
    const hold = await seats.hold(legId, {
      party: { adults: 1, children: 0, infants: 1 },
      seats: [seatNo],
    });
    const b = await bookings.create(
      {
        legIds: [legId],
        holdId: hold.holdId,
        contact: { email: 'ada@example.com' },
        passengers: [
          { type: 'ADT', firstName: 'Ada', lastName: 'Obi' },
          { type: 'INF', firstName: 'Zara', lastName: 'Obi', infantOf: 0 },
        ],
      },
      null,
    );
    return b.locator;
  }

  const paymentsFor = (locator: string) =>
    prisma.payment.findMany({ where: { booking: { locator } } });
  const ticketsFor = (locator: string) =>
    prisma.ticket.findMany({ where: { segment: { booking: { locator } } } });

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'ENU', icao: 'DNEN' },
      { iata: 'KAN', icao: 'DNKN' },
    ]);
    await cleanUpFlights(prisma, [FLIGHT]);
    legId = await ensureTestCabin(prisma, FLIGHT, '5N-TSC');
    const [leg] = await legs.get([legId]);
    if (!leg) throw new Error('leg missing');
    await new SeatInventoryService(prisma, legs).open([leg]);
    await openFareBuckets(prisma, [leg]);
  });

  afterAll(async () => {
    await cleanUpFlights(prisma, [FLIGHT]);
    await prisma.$disconnect();
  });

  beforeEach(() => clock.set(start));

  it('tickets the booking: 13-digit e-ticket per passenger and segment', async () => {
    const locator = await book();
    const res = await payments.pay(locator, randomUUID(), card(), null);
    expect(res.payment).toMatchObject({
      status: 'SUCCEEDED',
      cardLast4: '4242',
      replayed: false,
    });
    expect(res.booking.status).toBe('TICKETED');
    expect(res.booking.expiresAt).toBeNull();
    const numbers = res.booking.segments.map((s) => s.ticketNumber);
    expect(numbers).toHaveLength(2);
    for (const n of numbers) expect(n).toMatch(/^999\d{10}$/);
    const row = await prisma.booking.findUniqueOrThrow({ where: { locator } });
    const actions = await prisma.auditLog.findMany({
      where: { entityId: row.id },
      orderBy: { id: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual([
      'booking.created',
      'booking.confirmed',
      'booking.ticketed',
    ]);
  });

  it('never charges for a flight that has been cancelled', async () => {
    const locator = await book();
    await prisma.flightLeg.update({
      where: { id: legId },
      data: { status: 'CANCELLED' },
    });
    try {
      await expect(
        payments.pay(locator, randomUUID(), card(), null),
      ).rejects.toMatchObject({
        status: 409,
        response: { title: 'Flight cancelled' },
      });
      expect(await paymentsFor(locator)).toHaveLength(0);
    } finally {
      await prisma.flightLeg.update({
        where: { id: legId },
        data: { status: 'SCHEDULED' },
      });
    }
  });

  it('replays the same key instead of charging twice', async () => {
    const locator = await book();
    const key = randomUUID();
    const first = await payments.pay(locator, key, card(), null);
    const again = await payments.pay(locator, key, card(), null);
    expect(again.payment).toMatchObject({
      id: first.payment.id,
      replayed: true,
    });
    expect(await paymentsFor(locator)).toHaveLength(1);
    expect(await ticketsFor(locator)).toHaveLength(2);
  });

  it('survives a double-click: 10 concurrent requests with one key make one payment', async () => {
    const locator = await book();
    const key = randomUUID();
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        payments.pay(locator, key, card(), null),
      ),
    );
    const ok = results.flatMap((r) =>
      r.status === 'fulfilled' ? [r.value] : [],
    );
    expect(ok).toHaveLength(10);
    expect(new Set(ok.map((r) => r.payment.id)).size).toBe(1);
    expect(ok.filter((r) => !r.payment.replayed)).toHaveLength(1);
    expect(await paymentsFor(locator)).toHaveLength(1);
    expect(await ticketsFor(locator)).toHaveLength(2);
  });

  it('declines, replays the decline for the same key, then succeeds with a new key', async () => {
    const locator = await book();
    const key = randomUUID();
    const declined = payments.pay(locator, key, card(TEST_CARDS.decline), null);
    await expect(declined).rejects.toBeInstanceOf(HttpException);
    await expect(declined).rejects.toMatchObject({ status: 402 });
    // Same key, even with a good card: the first answer stands.
    await expect(
      payments.pay(locator, key, card(), null),
    ).rejects.toMatchObject({
      response: { title: 'Payment declined', payment: { replayed: true } },
    });
    expect((await bookings.view(locator)).status).toBe('HELD');

    const paid = await payments.pay(locator, randomUUID(), card(), null);
    expect(paid.booking.status).toBe('TICKETED');
    const rows = await paymentsFor(locator);
    expect(rows.map((p) => p.status).sort()).toEqual(['FAILED', 'SUCCEEDED']);
  });

  it('refuses a key from another booking, a paid booking and an expired one', async () => {
    const a = await book();
    const b = await book();
    const key = randomUUID();
    await payments.pay(a, key, card(), null);
    await expect(payments.pay(b, key, card(), null)).rejects.toMatchObject({
      response: { status: 422 },
    });
    await expect(
      payments.pay(a, randomUUID(), card(), null),
    ).rejects.toMatchObject({
      response: { title: 'Nothing to pay' },
    });

    const late = await book();
    clock.set(new Date(start.getTime() + 31 * 60_000));
    await expect(
      payments.pay(late, randomUUID(), card(), null),
    ).rejects.toMatchObject({
      response: { title: 'Booking expired' },
    });
    expect(await paymentsFor(late)).toHaveLength(0);
  });

  it('needs the last name on the booking', async () => {
    const locator = await book();
    await expect(
      payments.pay(
        locator,
        randomUUID(),
        { ...card(), lastName: 'Okafor' },
        null,
      ),
    ).rejects.toMatchObject({ response: { status: 404 } });
  });
});
