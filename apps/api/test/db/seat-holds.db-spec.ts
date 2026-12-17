import { ConflictException } from '@nestjs/common';
import { FixedClock, type SeatHoldRequest } from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../../src/database/prisma.service.js';
import { SeatInventoryService } from '../../src/modules/reservations/index.js';
import { SeatMapService } from '../../src/modules/reservations/seats/seat-map.service.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import { ensureAirports, testPrisma } from './prisma.js';

/**
 * Seat inventory and 10-minute holds against a real database. Uses its own tiny aircraft type
 * (TST2: "AB-CD", 2 rows, 1A blocked, 6 sellable so 2D is surplus) on its own tail and flight.
 */
describe('seat holds (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const start = new Date('2027-01-15T04:00:00Z');
  const clock = new FixedClock(start);
  const legs = new FlightLegsService(prisma, clock);
  const inventory = new SeatInventoryService(prisma, legs);
  const seats = new SeatMapService(prisma, clock, legs);
  const FLIGHT = 'SKO9911';
  let legId = '';

  const one = { adults: 1, children: 0, infants: 0 };
  const req = (
    seatList: string[],
    holdId?: string,
    party = one,
  ): SeatHoldRequest => ({ holdId, party, seats: seatList });

  async function cleanUp() {
    await prisma.seatInventory.deleteMany({
      where: { leg: { flightNo: FLIGHT } },
    });
    await prisma.flightLeg.deleteMany({ where: { flightNo: FLIGHT } });
  }

  async function statusOf(seatNo: string) {
    const map = await seats.seatMap(legId);
    return map.rows.flatMap((r) => r.seats).find((s) => s?.seatNo === seatNo)
      ?.status;
  }

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'ENU', icao: 'DNEN' },
      { iata: 'KAN', icao: 'DNKN' },
    ]);
    await cleanUp();
    await prisma.aircraftType.upsert({
      where: { code: 'TST2' },
      update: {},
      create: {
        code: 'TST2',
        name: 'Test cabin',
        seatsTotal: 6,
        minTurnaroundMin: 30,
        seatMap: {
          layout: 'AB-CD',
          rows: 2,
          exitRows: [2],
          extraLegroomRows: [1],
          blockedSeats: ['1A'],
        },
      },
    });
    await prisma.aircraft.upsert({
      where: { tail: '5N-TST' },
      update: {},
      create: { tail: '5N-TST', typeCode: 'TST2' },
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
    const leg = await prisma.flightLeg.create({
      data: {
        flightNo: FLIGHT,
        serviceDate: new Date('2027-01-15T00:00:00Z'),
        routeId: route.id,
        tail: '5N-TST',
        std: new Date('2027-01-15T09:00:00Z'),
        sta: new Date('2027-01-15T10:00:00Z'),
      },
    });
    legId = leg.id;
  });

  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  beforeEach(() => clock.set(start));

  it('opens the cabin once, blocking listed and surplus seats', async () => {
    const [leg] = await legs.get([legId]);
    expect(leg).toMatchObject({ aircraftType: 'TST2', seatsTotal: 6 });
    if (!leg) return;
    expect(await inventory.open([leg])).toEqual({ legs: 1, seats: 8 });
    expect(await inventory.open([leg])).toEqual({ legs: 0, seats: 0 });

    const map = await seats.seatMap(legId);
    expect(map.columns).toEqual(['A', 'B', '', 'C', 'D']);
    expect(map.available).toBe(6);
    expect(map.rows[0]).toMatchObject({
      row: 1,
      exit: false,
      extraLegroom: true,
    });
    expect(map.rows[0]?.seats[2]).toBeNull();
    expect(await statusOf('1A')).toBe('BLOCKED');
    expect(await statusOf('2D')).toBe('BLOCKED');
  });

  it('holds seats for 10 minutes and shows them as mine only to the holder', async () => {
    const hold = await seats.hold(
      legId,
      req(['1B', '1C'], undefined, { ...one, adults: 2 }),
    );
    expect(hold.seats).toEqual(['1B', '1C']);
    expect(hold.heldUntil).toBe('2027-01-15T04:10:00.000Z');

    const mine = await seats.seatMap(legId, hold.holdId);
    expect(mine.hold).toEqual(hold);
    const b1 = mine.rows[0]?.seats.find((s) => s?.seatNo === '1B');
    expect(b1).toEqual({ seatNo: '1B', status: 'HELD', mine: true });

    const theirs = await seats.seatMap(legId, randomUUID());
    expect(theirs.hold).toBeNull();
    expect(theirs.rows[0]?.seats.find((s) => s?.seatNo === '1B')?.mine).toBe(
      false,
    );
    expect(theirs.available).toBe(4);

    await seats.release(legId, hold.holdId);
  });

  it('refuses a held, sold or blocked seat with 409 and names it', async () => {
    const first = await seats.hold(legId, req(['2A']));
    await expect(seats.hold(legId, req(['2A']))).rejects.toMatchObject({
      response: { status: 409, unavailable: ['2A'] },
    });
    await expect(seats.hold(legId, req(['1A']))).rejects.toBeInstanceOf(
      ConflictException,
    );
    // All or nothing: 2B is free but 2A is not, so neither is held.
    await expect(
      seats.hold(legId, req(['2B', '2A'], undefined, { ...one, adults: 2 })),
    ).rejects.toMatchObject({ response: { unavailable: ['2A'] } });
    expect(await statusOf('2B')).toBe('OPEN');
    await seats.release(legId, first.holdId);
  });

  it('swaps seats and restarts the timer when the same hold picks again', async () => {
    const first = await seats.hold(legId, req(['1B']));
    clock.set(new Date(start.getTime() + 5 * 60_000));
    const again = await seats.hold(legId, req(['1D'], first.holdId));
    expect(again.holdId).toBe(first.holdId);
    expect(again.heldUntil).toBe('2027-01-15T04:15:00.000Z');
    expect(await statusOf('1B')).toBe('OPEN');
    expect(await statusOf('1D')).toBe('HELD');
    expect(await seats.release(legId, first.holdId)).toEqual({ released: 1 });
    expect(await statusOf('1D')).toBe('OPEN');
  });

  it('puts a seat back on sale when its hold expires, by the clock', async () => {
    const first = await seats.hold(legId, req(['1C']));
    clock.set(new Date(start.getTime() + 10 * 60_000 - 1));
    expect(await statusOf('1C')).toBe('HELD');
    await expect(seats.hold(legId, req(['1C']))).rejects.toBeInstanceOf(
      ConflictException,
    );

    clock.set(new Date(start.getTime() + 10 * 60_000));
    expect(await statusOf('1C')).toBe('OPEN');
    expect((await seats.seatMap(legId, first.holdId)).hold).toBeNull();
    const second = await seats.hold(legId, req(['1C']));

    clock.set(new Date(start.getTime() + 20 * 60_000));
    expect(await seats.releaseExpired()).toBeGreaterThanOrEqual(1);
    const row = await prisma.seatInventory.findUnique({
      where: { legId_seatNo: { legId, seatNo: '1C' } },
    });
    expect(row).toMatchObject({
      status: 'OPEN',
      holdId: null,
      heldUntil: null,
    });
    expect(second.holdId).not.toBe(first.holdId);
  });

  it('stops holds when online sales close, an hour before departure', async () => {
    clock.set(new Date('2027-01-15T08:00:01Z'));
    await expect(seats.hold(legId, req(['1B']))).rejects.toMatchObject({
      response: { title: 'Sales closed' },
    });
    expect((await seats.seatMap(legId)).available).toBe(0);
  });

  it('gives the last seat to exactly one of 50 parallel holds', async () => {
    await prisma.seatInventory.updateMany({
      where: { legId, status: 'OPEN', seatNo: { not: '2C' } },
      data: { status: 'SOLD' },
    });
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () => seats.hold(legId, req(['2C']))),
    );
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(49);
    for (const r of lost) expect(r.reason).toBeInstanceOf(ConflictException);

    const rows = await prisma.seatInventory.findMany({
      where: { legId, status: 'HELD' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.holdId).toBe(
      won[0]?.status === 'fulfilled' ? won[0].value.holdId : undefined,
    );
  });
});
