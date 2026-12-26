import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  addDays,
  PLAN_LOCK_MINUTES,
  recoveryPlanMachine,
  UNRESOLVED_CREW_OPTIONS,
  type ApprovePlanRequest,
  type Clock,
  type CrewLine,
  type DisruptionView,
  type GateLine,
  type PaxLine,
  type PlanActions,
  type PlanLine,
  type RecoveryPlanStatus,
  type RecoveryPlanSummary,
  type RecoveryPlanView,
} from '@skyops/domain';
import { CLOCK } from '../../clock/clock.token.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { CrewRecoveryService, type ReplacementBefore } from '../crew/index.js';
import { OpsService, type DisruptionRow } from '../ops/index.js';
import {
  displayNames,
  enqueueEvent,
  OutboxRelay,
  recordAudit,
} from '../platform/index.js';
import {
  RecoveryBookingsService,
  type PaxLineBefore,
} from '../reservations/index.js';
import { FlightLegsService, type LegSummary } from '../schedule/index.js';
import { fingerprint } from './planning/fingerprint.js';
import {
  latestArrival,
  planPassengers,
  type DisruptedLeg,
  type PlanLeg,
} from './planning/pax-plan.js';

const HOUR = 3_600_000;
/** Plan applies can touch many rows; give the transaction room. */
const TX = { maxWait: 15_000, timeout: 60_000 } as const;
/** Statuses of a plan that still stands for its disruption (no new one is built). */
const LIVE: RecoveryPlanStatus[] = ['PROPOSED', 'APPROVED', 'APPLIED'];

interface BeforeState {
  crew: ReplacementBefore[];
  pax: PaxLineBefore[];
  gates: Array<{ legId: string; gateId: string | null }>;
}

const problem = (status: number, title: string, detail: string, extra = {}) =>
  status === 409
    ? new ConflictException({ status, title, detail, ...extra })
    : status === 403
      ? new ForbiddenException({ status, title, detail, ...extra })
      : new NotFoundException({ status, title, detail, ...extra });

/**
 * The disruption engine. A raised disruption (or an incident of several) gets a recovery plan
 * built by three checks run in parallel: crew legality and replacements, passenger rebooking,
 * and gates. A controller opens the plan (it is locked to them), leaves out or changes lines,
 * and applies it in one transaction; it can be rolled back the same way. Plans carry the data
 * version they were built on, and apply refuses a stale one.
 *
 * Owns ops_recovery_plans. Everything else goes through the other modules' services, which take
 * the plan's transaction so the whole plan commits or none of it does.
 */
@Injectable()
export class RecoveryService {
  private readonly logger = new Logger(RecoveryService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(OpsService) private readonly ops: OpsService,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
    @Inject(CrewRecoveryService) private readonly crew: CrewRecoveryService,
    @Inject(RecoveryBookingsService)
    private readonly bookings: RecoveryBookingsService,
    @Inject(OutboxRelay) private readonly relay: OutboxRelay,
  ) {}

  // ─── Proposing ──────────────────────────────────────────────────────

  /**
   * Builds the recovery plan for a disruption (and every disruption raised with it). Idempotent:
   * when a live plan already covers it, that plan is returned.
   */
  async propose(disruptionId: string): Promise<string | null> {
    const [root] = await this.ops.disruptions({ ids: [disruptionId] });
    if (!root) return null;
    const group = root.incidentId
      ? await this.ops.disruptions({ incidentId: root.incidentId })
      : [root];
    const existing = await this.prisma.recoveryPlan.findFirst({
      where: {
        disruptionId: { in: group.map((d) => d.id) },
        status: { in: LIVE },
      },
      select: { id: true },
    });
    if (existing) return existing.id;
    return this.build(group);
  }

  /** Throws a stale or proposed plan away and builds a fresh one from the current data. */
  async regenerate(planId: string, actorId: string | null): Promise<string> {
    const plan = await this.planOr404(planId);
    if (plan.status !== 'PROPOSED' && plan.status !== 'STALE') {
      throw problem(
        409,
        'Not open',
        `This plan is ${plan.status.toLowerCase()}; only a proposed or stale plan can be regenerated.`,
      );
    }
    const [root] = await this.ops.disruptions({ ids: [plan.disruptionId] });
    const group = root?.incidentId
      ? await this.ops.disruptions({ incidentId: root.incidentId })
      : root
        ? [root]
        : [];
    if (plan.status === 'PROPOSED') {
      await this.transition(planId, 'PROPOSED', 'DISCARDED', actorId);
    }
    const id = await this.build(group);
    if (!id)
      throw problem(409, 'Nothing to recover', 'The disruption is gone.');
    return id;
  }

  private async build(group: DisruptionRow[]): Promise<string | null> {
    const first = group[0];
    if (!first) return null;
    const started = performance.now();
    const now = this.clock.now();
    const disrupted = await this.affectedLegs(group);
    const legIds = disrupted.map((d) => d.legId);

    const timed = async <T>(fn: () => Promise<T>) => {
      const t = performance.now();
      const value = await fn();
      return { value, ms: Math.round(performance.now() - t) };
    };
    // The three checks are independent: run them in parallel.
    const [crew, pax, gates] = await Promise.all([
      timed(() => this.crewCheck(legIds)),
      timed(() => this.paxCheck(disrupted, now)),
      timed(() => this.gateCheck(legIds)),
    ]);
    const lines: PlanLine[] = [...crew.value, ...pax.value, ...gates.value];
    const inputs = this.inputsOf(lines, legIds);
    const actions: PlanActions = {
      lines,
      inputs,
      timings: {
        crewMs: crew.ms,
        paxMs: pax.ms,
        gateMs: gates.ms,
        totalMs: Math.round(performance.now() - started),
      },
    };
    const version = await this.versionOf(inputs);
    const key = group[0]?.incidentId ?? first.id;
    const plan = await this.prisma.$transaction(async (tx) => {
      // The outbox handler and the caller can build the same incident at once: one plan wins.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recovery:${key}`}))`;
      const live = await tx.recoveryPlan.findFirst({
        where: {
          disruptionId: { in: group.map((d) => d.id) },
          status: { in: LIVE },
        },
        select: { id: true },
      });
      if (live) return { id: live.id, duplicate: true };
      const created = await tx.recoveryPlan.create({
        data: {
          disruptionId: first.id,
          status: 'PROPOSED',
          actions: actions as unknown as Prisma.InputJsonValue,
          basedOnVersion: version,
          createdAt: now,
        },
      });
      await enqueueEvent(tx, {
        type: 'recovery.proposed',
        payload: {
          planId: created.id,
          disruptionIds: group.map((d) => d.id),
          crew: crew.value.length,
          passengers: pax.value.reduce((n, l) => n + l.passengers.length, 0),
          gates: gates.value.length,
        },
        at: now,
      });
      return { id: created.id, duplicate: false };
    });
    if (plan.duplicate) return plan.id;
    this.relay.nudge();
    this.logger.log(
      `Plan ${plan.id}: ${crew.value.length} crew, ${pax.value.length} passenger, ${gates.value.length} gate lines in ${actions.timings.totalMs} ms`,
    );
    return plan.id;
  }

  /** The disrupted legs, plus later legs on the same aircraft that a delay knocked on. */
  private async affectedLegs(group: DisruptionRow[]): Promise<DisruptedLeg[]> {
    const out = new Map<string, DisruptedLeg>();
    const roots = await this.legs.opsLegs({ ids: group.map((d) => d.legId) });
    for (const d of group) {
      out.set(d.legId, {
        legId: d.legId,
        kind:
          d.type === 'CANCEL'
            ? 'CANCEL'
            : d.type === 'DIVERT'
              ? 'DIVERT'
              : 'DELAY',
        divertTo: d.divertTo,
      });
      const leg = roots.find((r) => r.id === d.legId);
      if (d.type !== 'DELAY' || !leg?.tail) continue;
      const rotation = await this.legs.opsLegs({
        tails: [leg.tail],
        stdFrom: new Date(leg.std.getTime() + 1),
        stdTo: new Date(leg.std.getTime() + 24 * HOUR),
      });
      for (const next of rotation) {
        const late = (next.etd ?? next.std).getTime() > next.std.getTime();
        if (late && !out.has(next.id) && next.status !== 'CANCELLED') {
          out.set(next.id, { legId: next.id, kind: 'DELAY' });
        }
      }
    }
    return [...out.values()];
  }

  /** Crew made illegal, each with up to four legal replacements (one proposed). */
  private async crewCheck(legIds: string[]): Promise<CrewLine[]> {
    const duties = await this.crew.illegalOnLegs(legIds);
    const legs = await this.legMap(duties.flatMap((d) => d.legIds));
    const used = new Set<string>();
    const lines: CrewLine[] = [];
    for (const d of duties) {
      const all = await this.crew.replacements(d);
      // Nobody is proposed for two duties at once: people already proposed go last.
      const options = [
        ...all.filter((o) => !used.has(o.crewId)),
        ...all.filter((o) => used.has(o.crewId)),
      ];
      const first = options[0];
      const free = first && !used.has(first.crewId);
      if (free) used.add(first.crewId);
      lines.push({
        id: `crew-${d.assignmentId.slice(0, 8)}`,
        kind: 'CREW',
        status: free ? 'PROPOSED' : 'UNRESOLVED',
        assignmentId: d.assignmentId,
        pairingId: d.pairingId,
        pairingCode: d.pairingCode,
        flightNos: d.legIds
          .map((id) => legs.get(id)?.flightNo)
          .filter((f): f is string => !!f),
        from: { ...d.crew, verdict: d.verdict, reason: d.reason },
        options: free ? options : [],
        unresolvedOptions: free ? [] : [...UNRESOLVED_CREW_OPTIONS],
      });
    }
    return lines;
  }

  /** Passengers to rebook, in priority order, onto flights with room. */
  private async paxCheck(
    disrupted: DisruptedLeg[],
    now: Date,
  ): Promise<PaxLine[]> {
    const affected = await this.bookings.affected(
      disrupted.map((d) => d.legId),
    );
    if (affected.length === 0) return [];
    const ids = new Set([
      ...disrupted.map((d) => d.legId),
      ...affected.flatMap((a) => (a.onward ? [a.onward.legId] : [])),
    ]);
    const known = await this.legs.get([...ids]);
    if (known.length === 0) return [];
    // Look around the disrupted flights themselves, however many days ahead they are.
    const until = latestArrival(known);
    const dates = known.map((l) => l.serviceDate).sort();
    const candidates = (
      await this.legs.find({
        fromDate: addDays(dates[0]!, -1),
        toDate: addDays(dates[dates.length - 1]!, 2),
      })
    ).filter(
      (l) =>
        l.std > now &&
        l.std < until &&
        ['SCHEDULED', 'DELAYED'].includes(l.status),
    );
    const legMap = new Map<string, PlanLeg>(
      [...known, ...candidates].map((l) => [l.id, planLeg(l)]),
    );
    return planPassengers({
      now,
      disrupted,
      segments: affected.map((a) => ({
        segmentId: a.segmentId,
        legId: a.legId,
        fareCode: a.fareCode,
        fareMinor: a.fareMinor,
        booking: a.booking,
        passenger: a.passenger,
        onward: a.onward,
      })),
      legs: legMap,
      candidates: candidates.map(planLeg),
      seatsLeft: await this.bookings.seatsLeft(candidates.map((c) => c.id)),
    });
  }

  private async gateCheck(legIds: string[]): Promise<GateLine[]> {
    return (await this.ops.gateProposals(legIds)).map((g) => ({
      id: `gate-${g.legId.slice(0, 8)}`,
      kind: 'GATE',
      status: 'PROPOSED',
      ...g,
    }));
  }

  // ─── Staleness ──────────────────────────────────────────────────────

  private inputsOf(lines: PlanLine[], legIds: string[]): PlanActions['inputs'] {
    const legs = new Set(legIds);
    const bookings = new Set<string>();
    const assignments = new Set<string>();
    for (const l of lines) {
      if (l.kind === 'PAX') {
        bookings.add(l.bookingId);
        for (const j of l.options) j.legIds.forEach((id) => legs.add(id));
      } else if (l.kind === 'CREW') {
        assignments.add(l.assignmentId);
        l.options.forEach((o) => assignments.add(o.freedAssignmentId));
      } else {
        legs.add(l.legId);
      }
    }
    return {
      legIds: [...legs].sort(),
      bookingIds: [...bookings].sort(),
      assignmentIds: [...assignments].sort(),
    };
  }

  /** The data version of a plan's inputs as they are now. */
  private async versionOf(inputs: PlanActions['inputs']): Promise<number> {
    const [legs, bookings, assignments] = await Promise.all([
      this.legs.opsLegs({ ids: inputs.legIds }),
      this.bookings.bookingStates(inputs.bookingIds),
      this.crew.assignmentStates(inputs.assignmentIds),
    ]);
    const legParts = inputs.legIds.map((id) => {
      const l = legs.find((x) => x.id === id);
      return `leg:${id}:${l ? `${l.version}:${l.status}` : 'gone'}`;
    });
    return fingerprint([
      ...legParts,
      ...bookings.map((b) => `booking:${b}`),
      ...assignments.map((a) => `duty:${a}`),
    ]);
  }

  // ─── Reading ────────────────────────────────────────────────────────

  async list(status?: RecoveryPlanStatus): Promise<RecoveryPlanSummary[]> {
    const rows = await this.prisma.recoveryPlan.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const disruptions = await this.disruptionViews(
      rows.map((r) => r.disruptionId),
    );
    return rows.map((r) => this.summary(r, disruptions));
  }

  async view(planId: string, userId: string | null): Promise<RecoveryPlanView> {
    const row = await this.planOr404(planId);
    const disruptions = await this.disruptionViews([row.disruptionId]);
    const actions = row.actions as unknown as PlanActions;
    const now = this.clock.now();
    const locked =
      row.lockedById && row.lockedAt && !lockExpired(row.lockedAt, now)
        ? row.lockedById
        : null;
    const names = await displayNames(this.prisma, [
      ...(locked ? [locked] : []),
      ...(row.approvedById ? [row.approvedById] : []),
    ]);
    return {
      ...this.summary(row, disruptions),
      basedOnVersion: row.basedOnVersion,
      lines: actions.lines,
      timings: actions.timings,
      lockedBy: locked
        ? { id: locked, name: names.get(locked) ?? 'Another controller' }
        : null,
      lockedByMe: !!locked && locked === userId,
      approvedBy: row.approvedById
        ? {
            id: row.approvedById,
            name: names.get(row.approvedById) ?? 'A controller',
          }
        : null,
      rolledBackAt: row.rolledBackAt?.toISOString() ?? null,
      rollbackBlockedReason:
        row.status === 'APPLIED'
          ? await this.rollbackBlocked(row.id, actions)
          : null,
    };
  }

  /** Opens a plan for review: it is locked to the first controller who opens it. */
  async open(planId: string, userId: string): Promise<RecoveryPlanView> {
    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - PLAN_LOCK_MINUTES * 60_000);
    // Take the lock if it is free, lapsed or already ours (one atomic update).
    await this.prisma.recoveryPlan.updateMany({
      where: {
        id: planId,
        status: 'PROPOSED',
        OR: [
          { lockedById: null },
          { lockedById: userId },
          { lockedAt: null },
          { lockedAt: { lt: cutoff } },
        ],
      },
      data: { lockedById: userId, lockedAt: now },
    });
    return this.view(planId, userId);
  }

  /** Lets go of a plan so another controller can take it. */
  async release(planId: string, userId: string): Promise<void> {
    await this.prisma.recoveryPlan.updateMany({
      where: { id: planId, lockedById: userId },
      data: { lockedById: null, lockedAt: null },
    });
  }

  // ─── Apply and rollback ─────────────────────────────────────────────

  /**
   * Approves and applies a plan in one transaction: crew replacements, rebookings with offers,
   * and gate changes, with audit and outbox rows. Re-validates the data version first; a stale
   * plan is marked STALE and nothing is applied.
   */
  async approve(
    planId: string,
    req: ApprovePlanRequest,
    userId: string,
  ): Promise<RecoveryPlanView> {
    const now = this.clock.now();
    const result = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM ops_recovery_plans WHERE id = ${planId}::uuid FOR UPDATE`;
      if (!locked)
        throw problem(
          404,
          'No such plan',
          'That recovery plan does not exist.',
        );
      const plan = await tx.recoveryPlan.findUniqueOrThrow({
        where: { id: planId },
      });
      if (plan.status !== 'PROPOSED') {
        throw problem(
          409,
          'Not open',
          `This plan is already ${plan.status.toLowerCase()}.`,
        );
      }
      const lockHolder =
        plan.lockedById && plan.lockedAt && !lockExpired(plan.lockedAt, now)
          ? plan.lockedById
          : null;
      if (lockHolder && lockHolder !== userId) {
        const names = await displayNames(tx, [lockHolder]);
        throw problem(
          409,
          'Locked',
          `${names.get(lockHolder) ?? 'Another controller'} has this plan open. Only they can apply it.`,
        );
      }
      if (req.basedOnVersion !== plan.basedOnVersion) {
        throw problem(
          409,
          'Plan changed',
          'Reload the plan before applying it.',
        );
      }
      const actions = plan.actions as unknown as PlanActions;
      if ((await this.versionOf(actions.inputs)) !== plan.basedOnVersion) {
        return { stale: true as const };
      }

      const excluded = new Set(req.exclude);
      const chosen = (l: PlanLine) => req.choices[l.id] ?? 0;
      const lines = actions.lines.filter((l) => !excluded.has(l.id));
      const before: BeforeState = { crew: [], pax: [], gates: [] };
      const reasons = await this.reasonTexts(plan.disruptionId);

      for (const l of lines) {
        if (l.kind !== 'CREW' || l.status !== 'PROPOSED') continue;
        const o = l.options[chosen(l)];
        if (!o)
          throw problem(
            409,
            'No such option',
            `Line ${l.id} has no option ${chosen(l)}.`,
          );
        before.crew.push(
          await this.crew.applyReplacement(tx, {
            assignmentId: l.assignmentId,
            fromCrewId: l.from.crewId,
            toCrewId: o.crewId,
            freedAssignmentId: o.freedAssignmentId,
            planId,
            actorId: userId,
          }),
        );
      }
      for (const l of lines) {
        if (l.kind !== 'PAX') continue;
        const choice = l.status === 'PROPOSED' ? chosen(l) : null;
        if (choice !== null && !l.options[choice]) {
          throw problem(
            409,
            'No such option',
            `Line ${l.id} has no option ${choice}.`,
          );
        }
        before.pax.push(
          await this.bookings.applyLine(tx, {
            line: l,
            choice,
            planId,
            reason:
              reasons.get(l.disruptedLegId) ?? 'Your flight was disrupted',
            actorId: userId,
          }),
        );
      }
      const gateLines = lines.filter((l): l is GateLine => l.kind === 'GATE');
      if (gateLines.length > 0) {
        const current = await this.legs.opsLegs({
          ids: gateLines.map((g) => g.legId),
        });
        for (const g of gateLines) {
          before.gates.push({
            legId: g.legId,
            gateId: current.find((c) => c.id === g.legId)?.gateId ?? null,
          });
        }
        await this.legs.setGatesIn(
          tx,
          gateLines.map((g) => ({ legId: g.legId, gateId: g.toGateId })),
          userId,
          `Recovery plan ${planId.slice(0, 8)}`,
        );
      }

      recoveryPlanMachine.assertTransition('PROPOSED', 'APPROVED');
      recoveryPlanMachine.assertTransition('APPROVED', 'APPLIED');
      await tx.recoveryPlan.update({
        where: { id: planId },
        data: {
          status: 'APPLIED',
          approvedById: userId,
          appliedAt: now,
          beforeState: before as unknown as Prisma.InputJsonValue,
          lockedById: null,
          lockedAt: null,
        },
      });
      const summary = {
        planId,
        crew: before.crew.length,
        passengers: before.pax.length,
        gates: gateLines.length,
        excluded: req.exclude.length,
        edited: Object.keys(req.choices).length,
      };
      await recordAudit(tx, {
        actorId: userId,
        action: 'recovery.applied',
        entity: 'recovery_plan',
        entityId: planId,
        before: { status: 'PROPOSED' },
        after: summary,
        at: now,
      });
      await enqueueEvent(tx, {
        type: 'recovery.applied',
        payload: summary,
        at: now,
      });
      return {
        stale: false as const,
        crewIds: before.crew.flatMap((c) => [c.fromCrewId, c.toCrewId]),
      };
    }, TX);

    if (result.stale) {
      await this.transition(planId, 'PROPOSED', 'STALE', userId);
      throw problem(
        409,
        'Plan is stale',
        'Flights, bookings or rosters changed since this plan was built. Regenerate it and review again.',
        { stale: true },
      );
    }
    await this.crew.refresh(result.crewIds);
    this.relay.nudge();
    return this.view(planId, userId);
  }

  /** Undoes an applied plan in one transaction, replaying the stored before-state. */
  async rollback(planId: string, userId: string): Promise<RecoveryPlanView> {
    const now = this.clock.now();
    const crewIds = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM ops_recovery_plans WHERE id = ${planId}::uuid FOR UPDATE`;
      if (!locked)
        throw problem(
          404,
          'No such plan',
          'That recovery plan does not exist.',
        );
      const plan = await tx.recoveryPlan.findUniqueOrThrow({
        where: { id: planId },
      });
      if (!recoveryPlanMachine.canTransition(plan.status, 'ROLLED_BACK')) {
        throw problem(
          409,
          'Not applied',
          `This plan is ${plan.status.toLowerCase()}.`,
        );
      }
      const before = plan.beforeState as unknown as BeforeState;
      // Undo in reverse: gates, passengers, then crew.
      if (before.gates.length > 0) {
        await this.legs.setGatesIn(
          tx,
          before.gates.map((g) => ({ legId: g.legId, gateId: g.gateId })),
          userId,
          `Recovery plan ${planId.slice(0, 8)} rolled back`,
        );
      }
      for (const p of [...before.pax].reverse()) {
        await this.bookings.revertLine(tx, p, { actorId: userId });
      }
      for (const c of [...before.crew].reverse()) {
        await this.crew.revertReplacement(tx, c, { planId, actorId: userId });
      }
      await tx.recoveryPlan.update({
        where: { id: planId },
        data: {
          status: 'ROLLED_BACK',
          rolledBackAt: now,
          rolledBackById: userId,
        },
      });
      await recordAudit(tx, {
        actorId: userId,
        action: 'recovery.rolled_back',
        entity: 'recovery_plan',
        entityId: planId,
        before: { status: 'APPLIED' },
        after: { status: 'ROLLED_BACK' },
        at: now,
      });
      await enqueueEvent(tx, {
        type: 'recovery.rolled_back',
        payload: { planId },
        at: now,
      });
      return before.crew.flatMap((c) => [c.fromCrewId, c.toCrewId]);
    }, TX);
    await this.crew.refresh(crewIds);
    this.relay.nudge();
    return this.view(planId, userId);
  }

  // ─── Internals ──────────────────────────────────────────────────────

  private async rollbackBlocked(
    planId: string,
    actions: PlanActions,
  ): Promise<string | null> {
    if ((await this.bookings.answeredOffers(planId)) > 0) {
      return 'A passenger has answered their rebooking offer.';
    }
    const flown = (
      await this.legs.opsLegs({ ids: actions.inputs.legIds })
    ).find((l) =>
      ['DEPARTED', 'AIRBORNE', 'LANDED', 'ARRIVED'].includes(l.status),
    );
    return flown ? `${flown.flightNo} has already left.` : null;
  }

  private async transition(
    planId: string,
    from: RecoveryPlanStatus,
    to: RecoveryPlanStatus,
    actorId: string | null,
  ): Promise<void> {
    recoveryPlanMachine.assertTransition(from, to);
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.recoveryPlan.updateMany({
        where: { id: planId, status: from },
        data: { status: to, lockedById: null, lockedAt: null },
      });
      if (count === 0) return;
      await recordAudit(tx, {
        actorId,
        action: `recovery.${to.toLowerCase()}`,
        entity: 'recovery_plan',
        entityId: planId,
        before: { status: from },
        after: { status: to },
        at: now,
      });
    });
  }

  private async planOr404(id: string) {
    const row = await this.prisma.recoveryPlan.findUnique({ where: { id } });
    if (!row)
      throw problem(404, 'No such plan', 'That recovery plan does not exist.');
    return row;
  }

  private summary(
    r: {
      id: string;
      status: RecoveryPlanStatus;
      createdAt: Date;
      appliedAt: Date | null;
      disruptionId: string;
      actions: Prisma.JsonValue;
    },
    disruptions: Map<string, DisruptionView[]>,
  ): RecoveryPlanSummary {
    const lines = (r.actions as unknown as PlanActions).lines;
    return {
      id: r.id,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      appliedAt: r.appliedAt?.toISOString() ?? null,
      disruptions: disruptions.get(r.disruptionId) ?? [],
      counts: {
        crew: lines.filter((l) => l.kind === 'CREW').length,
        passengers: lines.reduce(
          (n, l) => n + (l.kind === 'PAX' ? l.passengers.length : 0),
          0,
        ),
        gates: lines.filter((l) => l.kind === 'GATE').length,
        unresolved: lines.filter((l) => l.status === 'UNRESOLVED').length,
      },
    };
  }

  /** Disruption views per plan root id, including the rest of its incident. */
  private async disruptionViews(
    rootIds: string[],
  ): Promise<Map<string, DisruptionView[]>> {
    const roots = await this.ops.disruptions({ ids: [...new Set(rootIds)] });
    const out = new Map<string, DisruptionRow[]>();
    for (const r of roots) {
      out.set(
        r.id,
        r.incidentId
          ? await this.ops.disruptions({ incidentId: r.incidentId })
          : [r],
      );
    }
    const legs = await this.legMap(
      [...out.values()].flat().map((d) => d.legId),
    );
    return new Map(
      [...out].map(([id, rows]) => [
        id,
        rows.map((d) => {
          const l = legs.get(d.legId);
          return {
            id: d.id,
            legId: d.legId,
            flightNo: l?.flightNo ?? '',
            route: l ? `${l.origin}–${l.destination}` : '',
            type: d.type,
            minutes: d.minutes,
            divertTo: d.divertTo,
            cause: d.cause,
            source: d.source,
            createdAt: d.createdAt.toISOString(),
          };
        }),
      ]),
    );
  }

  /** The sentence passengers see on their offer, per disrupted flight. */
  private async reasonTexts(rootId: string): Promise<Map<string, string>> {
    const views = (await this.disruptionViews([rootId])).get(rootId) ?? [];
    return new Map(
      views.map((d) => [
        d.legId,
        d.type === 'CANCEL'
          ? `${d.flightNo} ${d.route} was cancelled: ${d.cause}`
          : d.type === 'DIVERT'
            ? `${d.flightNo} ${d.route} diverted to ${d.divertTo ?? 'another airport'}: ${d.cause}`
            : `${d.flightNo} ${d.route} is delayed ${d.minutes ?? 0} minutes, so you would miss your connection: ${d.cause}`,
      ]),
    );
  }

  private async legMap(ids: string[]): Promise<Map<string, LegSummary>> {
    const legs = await this.legs.get([...new Set(ids)]);
    return new Map(legs.map((l) => [l.id, l]));
  }
}

const lockExpired = (at: Date, now: Date) =>
  now.getTime() - at.getTime() > PLAN_LOCK_MINUTES * 60_000;

function planLeg(l: LegSummary): PlanLeg {
  return {
    id: l.id,
    flightNo: l.flightNo,
    origin: l.origin,
    destination: l.destination,
    std: l.std,
    sta: l.sta,
    etd: l.etd,
    eta: l.eta,
    status: l.status,
  };
}
