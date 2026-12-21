import { FixedClock, type PaxLine } from '@skyops/domain';
import type { PrismaService } from '../../src/database/prisma.service.js';
import { resetDemo } from '../../src/demo/demo-seed.js';
import {
  CrewRecoveryService,
  RosterService,
} from '../../src/modules/crew/index.js';
import {
  BadDayService,
  RecoveryService,
} from '../../src/modules/disruption/index.js';
import { OpsService } from '../../src/modules/ops/index.js';
import type { OutboxRelay } from '../../src/modules/platform/index.js';
import {
  RecoveryBookingsService,
  SeatInventoryService,
} from '../../src/modules/reservations/index.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import { testPrisma } from './prisma.js';

/**
 * The disruption engine end to end against a real database: the seeded bad day builds one plan,
 * the lock and the data version guard it, applying it moves crew, passengers and gates in one
 * transaction, rollback puts everything back, and passenger answers settle offers. Resets the
 * demo (wipes every booking), so like the demo reset test it seeds only a few days.
 */
describe('disruption recovery (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const clock = new FixedClock(new Date('2027-03-08T05:00:00Z'));
  const relay = {
    nudge: () => undefined,
    on: () => undefined,
  } as unknown as OutboxRelay;
  const legs = new FlightLegsService(prisma, clock);
  const seats = new SeatInventoryService(prisma, legs);
  const roster = new RosterService(prisma, clock, legs);
  const ops = new OpsService(prisma, clock, legs, seats, roster, relay);
  const crew = new CrewRecoveryService(prisma, clock, roster);
  const bookings = new RecoveryBookingsService(prisma, clock, relay);
  const recovery = new RecoveryService(
    prisma,
    clock,
    ops,
    legs,
    crew,
    bookings,
    relay,
  );
  const badDay = new BadDayService(
    prisma,
    clock,
    ops,
    legs,
    roster,
    crew,
    recovery,
  );
  let controller = '';
  let otherController = '';

  /** Everything apply touches and rollback must restore. */
  async function snapshot() {
    const sold = await prisma.fareBucket.aggregate({ _sum: { sold: true } });
    return {
      sold: sold._sum.sold ?? 0,
      seatsSold: await prisma.seatInventory.count({
        where: { status: 'SOLD' },
      }),
      ticketed: await prisma.booking.count({ where: { status: 'TICKETED' } }),
      offers: await prisma.rebookingOffer.count(),
      assignments: await prisma.rosterAssignment.findMany({
        select: {
          id: true,
          crewId: true,
          pairingId: true,
          dutyType: true,
          startAt: true,
        },
        orderBy: { id: 'asc' },
      }),
      gates: await prisma.flightLeg.findMany({
        where: { gateId: { not: null } },
        select: { id: true, gateId: true },
        orderBy: { id: 'asc' },
      }),
    };
  }

  type Duties = Awaited<ReturnType<typeof snapshot>>['assignments'];
  /** Who does what, ignoring row ids (a freed standby is recreated on rollback). */
  const duties = (rows: Duties) =>
    rows
      .map(
        (r) =>
          `${r.crewId}:${r.pairingId ?? r.dutyType}:${r.startAt.toISOString()}`,
      )
      .sort();

  beforeAll(async () => {
    await resetDemo(prisma, clock.now(), 3);
    const users = await prisma.user.findMany({
      where: { role: { in: ['OPS_CONTROLLER', 'ADMIN'] }, isDemo: true },
      orderBy: { role: 'desc' },
    });
    controller = users.find((u) => u.role === 'OPS_CONTROLLER')!.id;
    otherController = users.find((u) => u.role === 'ADMIN')!.id;
  }, 60_000);

  afterAll(() => prisma.$disconnect());

  it('builds one plan for the bad day, guards it, applies it and rolls it back', async () => {
    const before = await snapshot();
    const run = await badDay.run(controller);
    expect(run.planId).not.toBeNull();
    expect(run.disruptionIds).toHaveLength(2);
    // The outbox handler proposes for each disruption while the caller does too: one plan wins.
    await prisma.recoveryPlan.update({
      where: { id: run.planId! },
      data: { status: 'DISCARDED' },
    });
    const ids = await Promise.all(
      [...run.disruptionIds, ...run.disruptionIds].map((id) =>
        recovery.propose(id),
      ),
    );
    const planId = ids[0]!;
    expect(new Set(ids)).toEqual(new Set([planId]));
    expect(
      await prisma.recoveryPlan.count({ where: { status: 'PROPOSED' } }),
    ).toBe(1);

    const plan = await recovery.view(planId, controller);
    expect(plan.status).toBe('PROPOSED');
    const kinds = new Set(plan.lines.map((l) => l.kind));
    expect(kinds).toEqual(new Set(['CREW', 'PAX', 'GATE']));
    const pax = plan.lines.filter((l): l is PaxLine => l.kind === 'PAX');
    // Priority order: 1, 2, 3… and the passengers who need help come first.
    expect(pax.map((l) => l.priority)).toEqual(pax.map((_, i) => i + 1));
    expect(pax[0]!.reasons.length).toBeGreaterThan(0);

    // Only the controller who opened it can apply it.
    await recovery.open(planId, controller);
    const seen = await recovery.open(planId, otherController);
    expect(seen.lockedByMe).toBe(false);
    expect(seen.lockedBy?.id).toBe(controller);
    await expect(
      recovery.approve(
        planId,
        { basedOnVersion: plan.basedOnVersion, exclude: [], choices: {} },
        otherController,
      ),
    ).rejects.toMatchObject({ status: 409 });

    // A version the controller never saw is refused.
    await expect(
      recovery.approve(
        planId,
        { basedOnVersion: plan.basedOnVersion + 1, exclude: [], choices: {} },
        controller,
      ),
    ).rejects.toMatchObject({ status: 409 });

    const applied = await recovery.approve(
      planId,
      { basedOnVersion: plan.basedOnVersion, exclude: [], choices: {} },
      controller,
    );
    expect(applied.status).toBe('APPLIED');
    expect(applied.rollbackBlockedReason).toBeNull();

    const after = await snapshot();
    // Never oversold: every sold fare still has exactly one sold seat.
    expect(after.seatsSold).toBe(after.sold);
    expect(after.offers).toBe(pax.length);
    const crewLines = plan.lines.filter(
      (l) => l.kind === 'CREW' && l.status === 'PROPOSED',
    );
    if (crewLines.length > 0) {
      expect(duties(after.assignments)).not.toEqual(duties(before.assignments));
    }

    const rolledBack = await recovery.rollback(planId, controller);
    expect(rolledBack.status).toBe('ROLLED_BACK');

    const restored = await snapshot();
    expect(restored.offers).toBe(0);
    expect(restored.seatsSold).toBe(restored.sold);
    // Same crew on the same duties (freed standbys come back under new ids).
    expect(duties(restored.assignments)).toEqual(duties(before.assignments));
    expect(restored.assignments).toHaveLength(before.assignments.length);
  }, 60_000);

  it('marks a plan stale when the flights change under it, and regenerates', async () => {
    const run = await badDay.run(controller);
    const planId = run.planId!;
    const plan = await recovery.view(planId, controller);
    await recovery.open(planId, controller);

    // Someone else re-times the cancelled flight's partner after the plan was built.
    await prisma.flightLeg.update({
      where: { id: run.delayed.legId },
      data: { version: { increment: 1 } },
    });
    await expect(
      recovery.approve(
        planId,
        { basedOnVersion: plan.basedOnVersion, exclude: [], choices: {} },
        controller,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect((await recovery.view(planId, controller)).status).toBe('STALE');

    const fresh = await recovery.regenerate(planId, controller);
    expect(fresh).not.toBe(planId);
    const next = await recovery.view(fresh, controller);
    expect(next.status).toBe('PROPOSED');
    expect(next.basedOnVersion).not.toBe(plan.basedOnVersion);
  }, 60_000);

  it('settles passenger answers and blocks rollback once someone has answered', async () => {
    const plans = await recovery.list('PROPOSED');
    const planId = plans[0]!.id;
    const plan = await recovery.view(planId, controller);
    await recovery.open(planId, controller);
    await recovery.approve(
      planId,
      { basedOnVersion: plan.basedOnVersion, exclude: [], choices: {} },
      controller,
    );

    const pax = plan.lines.filter((l): l is PaxLine => l.kind === 'PAX');
    const withAlternative = pax.find(
      (l) => l.status === 'PROPOSED' && l.options.length > 1,
    )!;
    const [offer] = await bookings.offersFor(withAlternative.locator);
    expect(offer!.choice).toBeNull();
    const answered = await bookings.respond(
      withAlternative.locator,
      offer!.id,
      { choice: 'ALTERNATIVE', alternative: 0 },
      null,
    );
    expect(answered.choice).toBe('ALTERNATIVE');
    expect(
      (
        await prisma.booking.findUniqueOrThrow({
          where: { id: withAlternative.bookingId },
        })
      ).status,
    ).toBe('TICKETED');

    const view = await recovery.view(planId, controller);
    expect(view.rollbackBlockedReason).not.toBeNull();
    await expect(recovery.rollback(planId, controller)).rejects.toMatchObject({
      status: 409,
    });

    // A refund closes the booking when nothing else is left on it.
    const unresolved = pax.find((l) => l.status === 'UNRESOLVED');
    if (unresolved) {
      const [o] = await bookings.offersFor(unresolved.locator);
      const refunded = await bookings.respond(
        unresolved.locator,
        o!.id,
        { choice: 'REFUND' },
        null,
      );
      expect(refunded.choice).toBe('REFUND');
      expect(
        await prisma.compensation.count({ where: { recoveryPlanId: planId } }),
      ).toBeGreaterThan(0);
    }

    // Offers nobody answered fall back to the default once their deadline passes.
    const sold = await prisma.fareBucket.aggregate({ _sum: { sold: true } });
    clock.set(new Date(clock.now().getTime() + 48 * 3_600_000));
    const expired = await bookings.expireDue();
    expect(expired).toBeGreaterThan(0);
    expect(
      await prisma.rebookingOffer.count({
        where: { recoveryPlanId: planId, choice: null },
      }),
    ).toBe(0);
    const soldAfter = await prisma.fareBucket.aggregate({
      _sum: { sold: true },
    });
    expect(soldAfter._sum.sold).toBeLessThanOrEqual(sold._sum.sold ?? 0);
    expect(
      await prisma.seatInventory.count({ where: { status: 'SOLD' } }),
    ).toBe(soldAfter._sum.sold);
  }, 60_000);
});
