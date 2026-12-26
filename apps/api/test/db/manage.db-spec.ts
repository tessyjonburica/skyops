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
import { CheckInService } from '../../src/modules/reservations/checkin/checkin.service.js';
import { ManageBookingService } from '../../src/modules/reservations/manage/manage.service.js';
import { PaymentsService } from '../../src/modules/reservations/payments/payments.service.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import {
  cleanUpFlights,
  ensureAirports,
  ensureTestCabin,
  testPrisma,
} from './prisma.js';

/** Manage booking: history, cancel with refunds, change of flight, against a real database. */
describe('manage booking (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  // SKO9951 departs 2027-01-15 09:00Z, SKO9952 the next day at the same time.
  const bookedAt = new Date('2027-01-13T06:00:00Z');
  const clock = new FixedClock(bookedAt);
  const legs = new FlightLegsService(prisma, clock);
  const seats = new SeatMapService(prisma, clock, legs);
  const bookings = new BookingsService(prisma, clock, legs);
  const payments = new PaymentsService(prisma, clock, bookings);
  const checkin = new CheckInService(prisma, clock, bookings, legs);
  const manage = new ManageBookingService(prisma, clock, bookings, legs);
  const FLIGHTS = ['SKO9951', 'SKO9952', 'SKO9953'];
  let fromLeg = '';
  let toLeg = '';
  /** The way back from SKO9951, that afternoon. */
  let backLeg = '';
  let nextRow = 1;

  const card = (number: string = TEST_CARDS.approve): PayRequest['card'] => ({
    number,
    expiry: '12/30',
    holder: 'Ada Obi',
  });

  /** A ticketed booking for one adult and a lap infant, on SKO9951 unless said otherwise. */
  async function book(legIds = [fromLeg]): Promise<string> {
    clock.set(bookedAt);
    const holdId = randomUUID();
    const seat = `${nextRow++}B`;
    for (const legId of legIds) {
      await seats.hold(legId, {
        party: { adults: 1, children: 0, infants: 1 },
        seats: [seat],
        holdId,
      });
    }
    const { locator } = await bookings.create(
      {
        legIds,
        holdId,
        contact: { email: 'ada@example.com' },
        passengers: [
          { type: 'ADT', firstName: 'Ada', lastName: 'Obi' },
          { type: 'INF', firstName: 'Zara', lastName: 'Obi', infantOf: 0 },
        ],
      },
      null,
    );
    await payments.pay(
      locator,
      randomUUID(),
      { lastName: 'Obi', card: card() },
      null,
    );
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

  const soldOn = async (legId: string) =>
    (await prisma.fareBucket.findMany({ where: { legId } })).reduce(
      (n, b) => n + b.sold,
      0,
    );

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'ENU', icao: 'DNEN' },
      { iata: 'KAN', icao: 'DNKN' },
    ]);
    await cleanUpFlights(prisma, FLIGHTS);
    fromLeg = await ensureTestCabin(prisma, FLIGHTS[0]!, '5N-TSE');
    toLeg = await ensureTestCabin(
      prisma,
      FLIGHTS[1]!,
      '5N-TSE',
      new Date('2027-01-16T09:00:00Z'),
    );
    const back = await prisma.route.upsert({
      where: {
        originIata_destinationIata: {
          originIata: 'KAN',
          destinationIata: 'ENU',
        },
      },
      update: {},
      create: { originIata: 'KAN', destinationIata: 'ENU', blockMinutes: 60 },
    });
    backLeg = (
      await prisma.flightLeg.create({
        data: {
          flightNo: FLIGHTS[2]!,
          serviceDate: new Date('2027-01-15T00:00:00Z'),
          routeId: back.id,
          tail: '5N-TSE',
          std: new Date('2027-01-15T14:00:00Z'),
          sta: new Date('2027-01-15T15:00:00Z'),
        },
      })
    ).id;
    const all = await legs.get([fromLeg, toLeg, backLeg]);
    await new SeatInventoryService(prisma, legs).open(all);
    await openFareBuckets(prisma, all);
  });

  afterAll(async () => {
    await cleanUpFlights(prisma, FLIGHTS);
    await prisma.$disconnect();
  });

  it('shows the status history', async () => {
    const locator = await book();
    const history = await manage.history(locator, 'obi');
    expect(history.map((h) => h.action)).toEqual([
      'booking.created',
      'booking.confirmed',
      'booking.ticketed',
    ]);
  });

  it('cancelling a non-refundable fare refunds nothing and frees the seat', async () => {
    const locator = await book();
    const view = await bookings.view(locator);
    const seatNo = view.segments.find((s) => s.seatNo)?.seatNo ?? '';
    const before = await soldOn(fromLeg);
    const quote = await manage.cancelQuote(locator, 'Obi');
    expect(quote).toMatchObject({
      reason: 'VOLUNTARY',
      refundMinor: 0,
      forfeitMinor: view.totalMinor,
    });
    const res = await manage.cancel(
      locator,
      { lastName: 'Obi', expectedRefundMinor: 0 },
      null,
    );
    expect(res.booking.status).toBe('CANCELLED');
    expect(res.booking.segments.every((s) => s.status === 'CANCELLED')).toBe(
      true,
    );
    expect(await soldOn(fromLeg)).toBe(before - 1);
    const seat = await prisma.seatInventory.findUniqueOrThrow({
      where: { legId_seatNo: { legId: fromLeg, seatNo } },
    });
    expect(seat).toMatchObject({ status: 'OPEN', segmentId: null });
    const tickets = await prisma.ticket.findMany({
      where: { segment: { booking: { locator } } },
    });
    expect(tickets.map((t) => t.status)).toEqual(['VOID', 'VOID']);
    expect(
      await problem(manage.cancel(locator, { lastName: 'Obi' }, null)),
    ).toMatchObject({ status: 409, title: 'Booking closed' });
  });

  it('cancelling a refundable fare refunds it and ends REFUNDED', async () => {
    await prisma.fareBucket.updateMany({
      where: { legId: fromLeg },
      data: { refundable: true },
    });
    try {
      const locator = await book();
      const { totalMinor } = await bookings.view(locator);
      expect(
        await problem(
          manage.cancel(
            locator,
            { lastName: 'Obi', expectedRefundMinor: 1 },
            null,
          ),
        ),
      ).toMatchObject({ status: 409, title: 'Price changed' });
      const res = await manage.cancel(
        locator,
        { lastName: 'Obi', expectedRefundMinor: totalMinor },
        null,
      );
      expect(res.refund.refundMinor).toBe(totalMinor);
      expect(res.booking.status).toBe('REFUNDED');
      const refunds = await prisma.payment.findMany({
        where: { booking: { locator }, status: 'REFUNDED' },
      });
      expect(refunds.map((r) => r.amountMinor)).toEqual([totalMinor]);
      const history = await manage.history(locator, 'Obi');
      expect(history.map((h) => h.action).slice(-3)).toEqual([
        'booking.cancel_quote',
        'booking.cancelled',
        'booking.refunded',
      ]);
    } finally {
      await prisma.fareBucket.updateMany({
        where: { legId: fromLeg, code: { not: 'Y' } },
        data: { refundable: false },
      });
    }
  });

  it('changes one direction of a return trip booked together', async () => {
    clock.set(bookedAt);
    const holdId = randomUUID();
    for (const legId of [fromLeg, backLeg]) {
      await seats.hold(legId, {
        party: { adults: 1, children: 0, infants: 0 },
        seats: ['14D'],
        holdId,
      });
    }
    const request = {
      holdId,
      contact: { email: 'ada@example.com' },
      passengers: [{ type: 'ADT' as const, firstName: 'Ada', lastName: 'Obi' }],
    };
    expect(
      await problem(
        bookings.create({ ...request, legIds: [backLeg, fromLeg] }, null),
      ),
    ).toMatchObject({ status: 409, title: 'Flights overlap' });
    const { locator } = await bookings.create(
      { ...request, legIds: [fromLeg, backLeg] },
      null,
    );
    await payments.pay(
      locator,
      randomUUID(),
      { lastName: 'Obi', card: card() },
      null,
    );
    const options = await manage.changeOptions(locator, {
      lastName: 'Obi',
      legId: fromLeg,
    });
    expect(options.map((o) => o.legId)).toContain(toLeg);
  });

  it('refuses to cancel within the hour before departure', async () => {
    const locator = await book();
    clock.set(new Date('2027-01-15T08:30:00Z'));
    expect(await problem(manage.cancelQuote(locator, 'Obi'))).toMatchObject({
      status: 409,
      title: 'Too close to departure',
    });
  });

  it('changes to another flight: fee charged, seats and tickets moved', async () => {
    const locator = await book();
    const view = await bookings.view(locator);
    const options = await manage.changeOptions(locator, {
      lastName: 'Obi',
      legId: fromLeg,
    });
    const option = options.find((o) => o.legId === toLeg);
    if (!option) throw new Error('no option');
    // Same price on both days, so only the change fee for the adult; the infant pays none.
    expect(option.quote.reason).toBe('VOLUNTARY');
    expect(option.quote.feeMinor).toBeGreaterThan(0);
    expect(
      option.quote.lines.find((l) => l.oldFareMinor < 1_000_000)?.feeMinor,
    ).toBe(0);

    expect(
      await problem(
        manage.change(
          locator,
          {
            lastName: 'Obi',
            fromLegId: fromLeg,
            toLegId: toLeg,
            expectedDueMinor: option.quote.dueMinor,
          },
          null,
        ),
      ),
    ).toMatchObject({ status: 402, title: 'Payment needed' });
    expect(
      await problem(
        manage.change(
          locator,
          {
            lastName: 'Obi',
            fromLegId: fromLeg,
            toLegId: toLeg,
            expectedDueMinor: option.quote.dueMinor,
            card: card(TEST_CARDS.decline),
          },
          null,
        ),
      ),
    ).toMatchObject({ status: 402, title: 'Payment declined' });
    expect((await bookings.view(locator)).segments.map((s) => s.legId)).toEqual(
      [fromLeg, fromLeg],
    );

    const soldFrom = await soldOn(fromLeg);
    const soldTo = await soldOn(toLeg);
    const res = await manage.change(
      locator,
      {
        lastName: 'Obi',
        fromLegId: fromLeg,
        toLegId: toLeg,
        expectedDueMinor: option.quote.dueMinor,
        card: card(),
      },
      null,
    );
    const active = res.booking.segments.filter((s) => s.status !== 'CANCELLED');
    expect(active.map((s) => s.legId)).toEqual([toLeg, toLeg]);
    expect(active.find((s) => s.seatNo)?.seatNo).toMatch(/^\d+[A-D]$/);
    expect(active.every((s) => /^999\d{10}$/.test(s.ticketNumber ?? ''))).toBe(
      true,
    );
    expect(res.booking.totalMinor).toBe(view.totalMinor);
    expect(await soldOn(fromLeg)).toBe(soldFrom - 1);
    expect(await soldOn(toLeg)).toBe(soldTo + 1);
    const old = await prisma.ticket.findMany({
      where: { segment: { booking: { locator }, legId: fromLeg } },
    });
    expect(old.map((t) => t.status)).toEqual(['EXCHANGED', 'EXCHANGED']);
    const charged = await prisma.payment.findMany({
      where: { booking: { locator }, status: 'SUCCEEDED' },
      orderBy: { createdAt: 'asc' },
    });
    expect(charged.map((p) => p.amountMinor).at(-1)).toBe(
      option.quote.dueMinor,
    );
    const history = await manage.history(locator, 'Obi');
    expect(history.at(-1)?.action).toBe('booking.changed');
  });

  it('a disrupted booking changes for free and is ticketed again', async () => {
    const locator = await book();
    await prisma.booking.update({
      where: { locator },
      data: { status: 'DISRUPTED' },
    });
    const [option] = (
      await manage.changeOptions(locator, { lastName: 'Obi', legId: fromLeg })
    ).filter((o) => o.legId === toLeg);
    expect(option?.quote).toMatchObject({
      reason: 'INVOLUNTARY',
      feeMinor: 0,
      dueMinor: 0,
    });
    const res = await manage.change(
      locator,
      {
        lastName: 'Obi',
        fromLegId: fromLeg,
        toLegId: toLeg,
        expectedDueMinor: 0,
      },
      null,
    );
    expect(res.booking.status).toBe('TICKETED');
  });

  describe('when the flight itself is cancelled', () => {
    const setStatus = (status: 'CANCELLED' | 'SCHEDULED') =>
      prisma.flightLeg.update({ where: { id: fromLeg }, data: { status } });
    afterEach(() => setStatus('SCHEDULED'));

    it('refunds in full before any recovery plan, even after the planned departure', async () => {
      const locator = await book();
      const { totalMinor } = await bookings.view(locator);
      await setStatus('CANCELLED');
      expect(await manage.cancelQuote(locator, 'Obi')).toMatchObject({
        reason: 'INVOLUNTARY',
        refundMinor: totalMinor,
        forfeitMinor: 0,
      });
      clock.set(new Date('2027-01-15T10:00:00Z'));
      const res = await manage.cancel(locator, { lastName: 'Obi' }, null);
      expect(res.refund.refundMinor).toBe(totalMinor);
      expect(res.booking.status).toBe('REFUNDED');
    });

    it('changes to another flight for free', async () => {
      const locator = await book();
      await setStatus('CANCELLED');
      const [option] = (
        await manage.changeOptions(locator, { lastName: 'Obi', legId: fromLeg })
      ).filter((o) => o.legId === toLeg);
      expect(option?.quote).toMatchObject({
        reason: 'INVOLUNTARY',
        dueMinor: 0,
      });
      const res = await manage.change(
        locator,
        {
          lastName: 'Obi',
          fromLegId: fromLeg,
          toLegId: toLeg,
          expectedDueMinor: 0,
        },
        null,
      );
      expect(res.booking.status).toBe('TICKETED');
    });
  });

  it('cancels only the flights that have not left yet', async () => {
    const locator = await book([fromLeg, toLeg]);
    const soldFrom = await soldOn(fromLeg);
    const soldTo = await soldOn(toLeg);
    clock.set(new Date('2027-01-15T10:00:00Z'));
    const quote = await manage.cancelQuote(locator, 'Obi');
    expect(quote.lines).toHaveLength(2);
    const res = await manage.cancel(locator, { lastName: 'Obi' }, null);
    const statusOn = (legId: string) =>
      res.booking.segments
        .filter((s) => s.legId === legId)
        .map((s) => s.status);
    expect(statusOn(fromLeg)).not.toContain('CANCELLED');
    expect(statusOn(toLeg)).toEqual(['CANCELLED', 'CANCELLED']);
    expect(await soldOn(fromLeg)).toBe(soldFrom);
    expect(await soldOn(toLeg)).toBe(soldTo - 1);
  });

  it('refuses to cancel once every flight has left', async () => {
    const locator = await book();
    clock.set(new Date('2027-01-15T10:00:00Z'));
    expect(await problem(manage.cancelQuote(locator, 'Obi'))).toMatchObject({
      status: 409,
      title: 'Too close to departure',
    });
  });

  it('checked-in passengers cannot change online', async () => {
    const locator = await book();
    clock.set(new Date('2027-01-15T04:00:00Z'));
    await checkin.checkIn(locator, { lastName: 'Obi' }, null);
    expect(
      await problem(
        manage.changeOptions(locator, { lastName: 'Obi', legId: fromLeg }),
      ),
    ).toMatchObject({ status: 409, title: 'Already checked in' });
  });

  it('a wrong last name gets the same 404 as an unknown booking', async () => {
    const locator = await book();
    expect(await problem(manage.history(locator, 'Okafor'))).toMatchObject({
      status: 404,
      title: 'Booking not found',
    });
    expect(await problem(manage.history('ZZZZZZ', 'Obi'))).toMatchObject({
      status: 404,
      title: 'Booking not found',
    });
  });
});
