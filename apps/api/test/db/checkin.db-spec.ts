import { HttpException } from '@nestjs/common';
import { FixedClock, TEST_CARDS } from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../../src/database/prisma.service.js';
import {
  BookingsService,
  SeatInventoryService,
  SeatMapService,
  openFareBuckets,
} from '../../src/modules/reservations/index.js';
import { CheckInService } from '../../src/modules/reservations/checkin/checkin.service.js';
import { PaymentsService } from '../../src/modules/reservations/payments/payments.service.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import {
  cleanUpFlights,
  ensureAirports,
  ensureTestCabin,
  testPrisma,
} from './prisma.js';

/** Online check-in window, sequence numbers and boarding passes against a real database. */
describe('check-in (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  // The test flight departs 2027-01-15 09:00Z: check-in opens 01-14 09:00Z, closes 01-15 08:00Z.
  const bookedAt = new Date('2027-01-14T06:00:00Z');
  const inWindow = new Date('2027-01-15T04:00:00Z');
  const clock = new FixedClock(bookedAt);
  const legs = new FlightLegsService(prisma, clock);
  const seats = new SeatMapService(prisma, clock, legs);
  const bookings = new BookingsService(prisma, clock, legs);
  const payments = new PaymentsService(prisma, clock, bookings);
  const checkin = new CheckInService(prisma, clock, bookings, legs);
  const FLIGHT = 'SKO9941';
  let legId = '';
  let nextRow = 1;

  /** A booking for one adult and a lap infant, paid (TICKETED) unless `pay` is false. */
  async function book(pay = true): Promise<string> {
    clock.set(bookedAt);
    const hold = await seats.hold(legId, {
      party: { adults: 1, children: 0, infants: 1 },
      seats: [`${nextRow++}A`],
    });
    const { locator } = await bookings.create(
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
    if (pay) {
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
    }
    return locator;
  }

  async function problem(p: Promise<unknown>) {
    try {
      await p;
    } catch (error) {
      if (error instanceof HttpException) {
        return {
          status: error.getStatus(),
          ...(error.getResponse() as Record<string, unknown>),
        };
      }
      throw error;
    }
    throw new Error('expected a problem');
  }

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'ENU', icao: 'DNEN' },
      { iata: 'KAN', icao: 'DNKN' },
    ]);
    await cleanUpFlights(prisma, [FLIGHT]);
    legId = await ensureTestCabin(prisma, FLIGHT, '5N-TSD');
    const [leg] = await legs.get([legId]);
    if (!leg) throw new Error('leg missing');
    await new SeatInventoryService(prisma, legs).open([leg]);
    await openFareBuckets(prisma, [leg]);
  });

  afterAll(async () => {
    await cleanUpFlights(prisma, [FLIGHT]);
    await prisma.$disconnect();
  });

  it('refuses before the window opens and says when it opens', async () => {
    const locator = await book();
    clock.set(new Date('2027-01-14T08:59:00Z'));
    const view = await bookings.lookup(locator, 'obi');
    expect(view.segments[0]?.checkIn).toMatchObject({
      state: 'NOT_OPEN',
      opensUtc: '2027-01-14T09:00:00.000Z',
      closesUtc: '2027-01-15T08:00:00.000Z',
    });
    expect(
      await problem(checkin.checkIn(locator, { lastName: 'Obi' }, null)),
    ).toMatchObject({
      status: 409,
      title: 'Check-in not open yet',
      opensAt: '2027-01-14T09:00:00.000Z',
    });
  });

  it('checks everyone in inside the window and issues boarding passes', async () => {
    const locator = await book();
    clock.set(inWindow);
    const res = await checkin.checkIn(locator, { lastName: 'OBI' }, null);
    expect(res.alreadyCheckedIn).toBe(false);
    expect(res.booking.status).toBe('CHECKED_IN');
    expect(res.booking.segments.every((s) => s.status === 'CHECKED_IN')).toBe(
      true,
    );
    expect(res.passes).toHaveLength(2);
    const [adult, infant] = res.passes;
    expect(adult).toMatchObject({
      passengerName: 'Ada Obi',
      passengerType: 'ADT',
      flightNo: FLIGHT,
      origin: 'ENU',
      destination: 'KAN',
      gate: null,
      group: expect.any(Number),
      boardingUtc: '2027-01-15T08:20:00.000Z',
    });
    expect(adult?.seatNo).toMatch(/^\d+A$/);
    expect(infant).toMatchObject({ passengerType: 'INF', seatNo: null });
    expect(infant!.sequence).toBe(adult!.sequence + 1);
    expect(adult?.qrPayload).toHaveLength(60);
    expect(adult?.qrPayload.startsWith('M1OBI/ADA')).toBe(true);
    expect(infant?.qrPayload.slice(48, 52)).toBe('INF ');

    const row = await prisma.booking.findUniqueOrThrow({ where: { locator } });
    const actions = await prisma.auditLog.findMany({
      where: { entityId: row.id },
      orderBy: { id: 'asc' },
      select: { action: true },
    });
    expect(actions.map((a) => a.action).slice(-2)).toEqual([
      'booking.check_in',
      'booking.checked_in',
    ]);
  });

  it('a repeat check-in returns the same passes without new sequence numbers', async () => {
    const locator = await book();
    clock.set(inWindow);
    const first = await checkin.checkIn(locator, { lastName: 'Obi' }, null);
    const again = await checkin.checkIn(locator, { lastName: 'Obi' }, null);
    expect(again.alreadyCheckedIn).toBe(true);
    expect(again.passes).toEqual(first.passes);
    expect(await checkin.passes(locator, 'obi')).toEqual(first.passes);
  });

  it('refuses after the window closes', async () => {
    const locator = await book();
    clock.set(new Date('2027-01-15T08:00:00Z'));
    expect(
      await problem(checkin.checkIn(locator, { lastName: 'Obi' }, null)),
    ).toMatchObject({ status: 409, title: 'Check-in closed' });
  });

  it('a delay keeps the window open until 1 h before the new time, and the pass shows the gate', async () => {
    const locator = await book();
    const gate = await prisma.gate.upsert({
      where: { airportIata_code: { airportIata: 'ENU', code: 'T1' } },
      update: {},
      create: { airportIata: 'ENU', code: 'T1', size: 'NARROW_BODY' },
    });
    await prisma.flightLeg.update({
      where: { id: legId },
      data: { etd: new Date('2027-01-15T11:00:00Z'), gateId: gate.id },
    });
    try {
      clock.set(new Date('2027-01-15T09:30:00Z'));
      const res = await checkin.checkIn(locator, { lastName: 'Obi' }, null);
      expect(res.passes[0]).toMatchObject({
        gate: 'T1',
        departureUtc: '2027-01-15T11:00:00.000Z',
        boardingUtc: '2027-01-15T10:20:00.000Z',
      });
    } finally {
      await prisma.flightLeg.update({
        where: { id: legId },
        data: { etd: null, gateId: null },
      });
    }
  });

  it('an unpaid booking must pay first', async () => {
    const locator = await book(false);
    clock.set(new Date('2027-01-14T06:10:00Z'));
    expect(
      await problem(checkin.checkIn(locator, { lastName: 'Obi' }, null)),
    ).toMatchObject({ status: 409, title: 'Pay before checking in' });
  });

  it('a wrong last name gets the same 404 as an unknown booking', async () => {
    const locator = await book();
    clock.set(inWindow);
    expect(
      await problem(checkin.checkIn(locator, { lastName: 'Okafor' }, null)),
    ).toMatchObject({ status: 404, title: 'Booking not found' });
  });

  it('parallel check-ins on one flight get distinct sequence numbers', async () => {
    const locators: string[] = [];
    for (let i = 0; i < 6; i++) locators.push(await book());
    clock.set(inWindow);
    const results = await Promise.all(
      locators.map((l) => checkin.checkIn(l, { lastName: 'Obi' }, null)),
    );
    const seqs = results.flatMap((r) => r.passes.map((p) => p.sequence));
    expect(seqs).toHaveLength(12);
    expect(new Set(seqs).size).toBe(12);
  });
});
