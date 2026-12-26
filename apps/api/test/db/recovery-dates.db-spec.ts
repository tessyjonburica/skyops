import { FixedClock, TEST_CARDS, type PaxLine } from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../../src/database/prisma.service.js';
import { resetDemo } from '../../src/demo/demo-seed.js';
import {
  CrewRecoveryService,
  RosterService,
} from '../../src/modules/crew/index.js';
import { RecoveryService } from '../../src/modules/disruption/index.js';
import { OpsService } from '../../src/modules/ops/index.js';
import type { OutboxRelay } from '../../src/modules/platform/index.js';
import {
  BookingsService,
  RecoveryBookingsService,
  SeatInventoryService,
  SeatMapService,
} from '../../src/modules/reservations/index.js';
import { PaymentsService } from '../../src/modules/reservations/payments/payments.service.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import { testPrisma } from './prisma.js';

/** A flight cancelled days ahead gets the same rebooking as one cancelled today. */
describe('recovery days ahead (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const clock = new FixedClock(new Date('2027-04-12T05:00:00Z'));
  const relay = {
    nudge: () => undefined,
    on: () => undefined,
  } as unknown as OutboxRelay;
  const legs = new FlightLegsService(prisma, clock);
  const seats = new SeatMapService(prisma, clock, legs);
  const bookings = new BookingsService(prisma, clock, legs);
  const payments = new PaymentsService(prisma, clock, bookings);
  const roster = new RosterService(prisma, clock, legs);
  const ops = new OpsService(
    prisma,
    clock,
    legs,
    new SeatInventoryService(prisma, legs),
    roster,
    relay,
  );
  const recovery = new RecoveryService(
    prisma,
    clock,
    ops,
    legs,
    new CrewRecoveryService(prisma, clock, roster),
    new RecoveryBookingsService(prisma, clock, relay),
    relay,
  );

  beforeAll(() => resetDemo(prisma, clock.now(), 2), 60_000);
  afterAll(() => prisma.$disconnect());

  it('offers later flights to a passenger whose flight is cancelled five days before', async () => {
    clock.set(new Date('2027-04-07T05:00:00Z'));
    const day = await legs.find({
      pairs: [{ origin: 'LOS', destination: 'ABV' }],
      fromDate: '2027-04-12',
      toDate: '2027-04-12',
    });
    const [first, second] = day.sort(
      (a, b) => a.std.getTime() - b.std.getTime(),
    );
    const map = await seats.seatMap(first!.id);
    const seat = map.rows
      .flatMap((r) => r.seats)
      .find((s) => s?.status === 'OPEN')!;
    const hold = await seats.hold(first!.id, {
      party: { adults: 1, children: 0, infants: 0 },
      seats: [seat.seatNo],
    });
    const { locator } = await bookings.create(
      {
        legIds: [first!.id],
        holdId: hold.holdId,
        contact: { email: 'ada@example.com' },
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

    await ops.changeStatus(
      first!.id,
      { status: 'CANCELLED', cause: 'Technical fault' },
      null,
    );
    const disruption = await prisma.disruption.findFirstOrThrow({
      where: { legId: first!.id },
    });
    const planId = await recovery.propose(disruption.id);
    const plan = await recovery.view(planId!, randomUUID());
    const line = plan.lines.find(
      (l): l is PaxLine => l.kind === 'PAX' && l.locator === locator,
    );
    expect(line?.status).toBe('PROPOSED');
    expect(line?.options[0]?.legIds).toEqual([second!.id]);
  }, 60_000);
});
