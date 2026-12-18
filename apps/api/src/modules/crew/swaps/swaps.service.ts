import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  Clock,
  LegalityFinding,
  SwapRequest,
  SwapStatus,
  SwapView,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { enqueueEvent, recordAudit, type Tx } from '../../platform/index.js';
import {
  findAssignment,
  findAssignments,
  findCrew,
} from '../roster/crew-store.js';
import {
  crewName,
  storedFindings,
  type AssignmentRecord,
  type CrewRecord,
} from '../roster/roster-legality.js';
import { conflict, RosterService } from '../roster/roster.service.js';

const DAY_MS = 86_400_000;

const swapInclude = {
  assignment: {
    select: {
      id: true,
      dutyType: true,
      startAt: true,
      endAt: true,
      pairing: { select: { code: true } },
    },
  },
  fromCrew: {
    select: { id: true, firstName: true, lastName: true, rank: true },
  },
  toCrew: { select: { id: true, firstName: true, lastName: true, rank: true } },
} satisfies Prisma.CrewSwapInclude;

type SwapRow = Prisma.CrewSwapGetPayload<{ include: typeof swapInclude }>;

/**
 * Crew swaps: one crew member's assignment handed to another of the same rank. A scheduler
 * approves it, and approval re-checks legality, because the roster may have moved on since.
 */
@Injectable()
export class SwapsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RosterService) private readonly roster: RosterService,
  ) {}

  async request(req: SwapRequest, actorId: string | null): Promise<SwapView> {
    const assignment = await findAssignment(this.prisma, req.assignmentId);
    if (!assignment)
      throw new NotFoundException({ status: 404, title: 'No such assignment' });
    if (assignment.dutyType === 'OFF') {
      throw conflict(
        'Nothing to swap',
        'A day off is not a duty; change it on the roster instead.',
      );
    }
    const [from] = await findCrew(this.prisma, { ids: [assignment.crewId] });
    const to = await this.roster.crewOr404(req.toCrewId);
    if (!from)
      throw new NotFoundException({
        status: 404,
        title: 'No such crew member',
      });
    assertSwappable(from, to);
    const pending = await this.prisma.crewSwap.findFirst({
      where: { assignmentId: assignment.id, status: 'PENDING' },
    });
    if (pending) {
      throw conflict(
        'Swap already requested',
        'This duty already has a swap waiting for a decision.',
      );
    }

    const check = await this.checkFor(this.prisma, to, assignment);
    const now = this.clock.now();
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.crewSwap.create({
        data: {
          assignmentId: assignment.id,
          fromCrewId: from.id,
          toCrewId: to.id,
          reason: req.reason,
          legality: check.verdict,
          findings: check.findings.map((f) => ({ ...f })),
          requestedBy: actorId,
          createdAt: now,
        },
        include: swapInclude,
      });
      await recordAudit(tx, {
        actorId,
        action: 'swap.requested',
        entity: 'crew_swap',
        entityId: created.id,
        after: {
          from: from.id,
          to: to.id,
          assignmentId: assignment.id,
          verdict: check.verdict,
        },
        at: now,
      });
      return created;
    });
    return this.view(row, check);
  }

  /** Swaps, newest first; pending ones are re-checked live. */
  async list(status?: SwapStatus): Promise<SwapView[]> {
    const rows = await this.prisma.crewSwap.findMany({
      where: status ? { status } : {},
      include: swapInclude,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const out: SwapView[] = [];
    for (const row of rows) {
      if (row.status !== 'PENDING') {
        out.push(
          this.view(row, {
            verdict: row.legality,
            findings: row.findings as unknown as LegalityFinding[],
          }),
        );
        continue;
      }
      const a = await findAssignment(this.prisma, row.assignmentId);
      const [to] = await findCrew(this.prisma, { ids: [row.toCrewId] });
      out.push(
        this.view(
          row,
          a && to ? await this.checkFor(this.prisma, to, a) : storedCheck(row),
        ),
      );
    }
    return out;
  }

  async approve(id: string, actorId: string | null): Promise<SwapView> {
    const now = this.clock.now();
    const { row, check, fromId, toId } = await this.prisma.$transaction(
      async (tx) => {
        const swap = await this.lockPending(tx, id);
        const assignment = await findAssignment(tx, swap.assignmentId);
        if (!assignment)
          throw conflict('Duty gone', 'The duty was taken off the roster.');
        if (assignment.crewId !== swap.fromCrewId) {
          throw conflict(
            'Roster changed',
            'Someone else already has this duty now.',
          );
        }
        if (assignment.pairing) {
          await tx.$queryRaw`SELECT id FROM crew_pairings WHERE id = ${assignment.pairing.id}::uuid FOR UPDATE`;
        }
        await tx.$queryRaw`SELECT id FROM crew_members WHERE id = ${swap.toCrewId}::uuid FOR UPDATE`;
        const [to] = await findCrew(tx, { ids: [swap.toCrewId] });
        if (!to)
          throw new NotFoundException({
            status: 404,
            title: 'No such crew member',
          });

        const result = await this.checkFor(tx, to, assignment);
        if (result.verdict === 'ILLEGAL') {
          throw conflict(
            'Not legal',
            `${crewName(to)} can't take this duty: ${result.findings[0]?.message ?? 'a rule would be broken.'}`,
            { findings: result.findings },
          );
        }
        await tx.rosterAssignment.update({
          where: { id: assignment.id },
          data: {
            crewId: to.id,
            legality: result.verdict,
            findings: result.findings.map((f) => ({ ...f })),
            checkedAt: now,
            // A roster change must be acknowledged again by the crew member who now has it.
            acknowledgedAt: null,
          },
        });
        const updated = await tx.crewSwap.update({
          where: { id },
          data: {
            status: 'APPROVED',
            legality: result.verdict,
            findings: result.findings.map((f) => ({ ...f })),
            decidedBy: actorId,
            decidedAt: now,
          },
          include: swapInclude,
        });
        await recordAudit(tx, {
          actorId,
          action: 'swap.approved',
          entity: 'crew_swap',
          entityId: id,
          after: {
            assignmentId: assignment.id,
            from: swap.fromCrewId,
            to: to.id,
          },
          at: now,
        });
        await enqueueEvent(tx, {
          type: 'roster.changed',
          payload: {
            assignmentId: assignment.id,
            from: swap.fromCrewId,
            to: to.id,
            change: 'swapped',
          },
          at: now,
        });
        return {
          row: updated,
          check: result,
          fromId: swap.fromCrewId,
          toId: to.id,
        };
      },
    );
    await this.roster.refresh([fromId, toId]);
    return this.view(row, check);
  }

  async reject(id: string, actorId: string | null): Promise<SwapView> {
    const now = this.clock.now();
    const row = await this.prisma.$transaction(async (tx) => {
      await this.lockPending(tx, id);
      const updated = await tx.crewSwap.update({
        where: { id },
        data: { status: 'REJECTED', decidedBy: actorId, decidedAt: now },
        include: swapInclude,
      });
      await recordAudit(tx, {
        actorId,
        action: 'swap.rejected',
        entity: 'crew_swap',
        entityId: id,
        at: now,
      });
      return updated;
    });
    return this.view(row, storedCheck(row));
  }

  // ─── Internals ──────────────────────────────────────────────────────

  private async lockPending(tx: Tx, id: string) {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM crew_swap_requests WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0)
      throw new NotFoundException({ status: 404, title: 'No such swap' });
    const swap = await tx.crewSwap.findUniqueOrThrow({ where: { id } });
    if (swap.status !== 'PENDING') {
      throw conflict(
        'Already decided',
        `This swap was ${swap.status.toLowerCase()}.`,
      );
    }
    return swap;
  }

  /** Legality of `assignment` on `to`'s roster (around its dates). */
  private async checkFor(
    db: PrismaService | Tx,
    to: CrewRecord,
    assignment: AssignmentRecord,
  ): Promise<{ verdict: SwapView['verdict']; findings: LegalityFinding[] }> {
    const existing = await findAssignments(db, {
      crewIds: [to.id],
      from: new Date(assignment.startAt.getTime() - 28 * DAY_MS),
      to: new Date(assignment.endAt.getTime() + 31 * DAY_MS),
    });
    if (
      assignment.pairing &&
      existing.some((a) => a.pairing?.id === assignment.pairing?.id)
    ) {
      throw conflict(
        'Already rostered',
        `${crewName(to)} is already on ${assignment.pairing.code}.`,
      );
    }
    const moved: AssignmentRecord = {
      ...assignment,
      crewId: to.id,
      acknowledgedAt: null,
    };
    const ctx = await this.roster.context([to], [...existing, moved]);
    const evaluation = this.roster.evaluate(to, [...existing, moved], ctx);
    const duty = evaluation.duties.get(moved.id);
    if (!duty) return { verdict: 'LEGAL', findings: [] };
    // Taking the duty can also break a later one (rest before it): report that too.
    const others = [...evaluation.duties.values()].filter(
      (d) => d.assignmentId !== moved.id && d.verdict === 'ILLEGAL',
    );
    const before = this.roster.evaluate(to, existing, ctx);
    const broken = others.filter(
      (d) => before.duties.get(d.assignmentId)?.verdict !== 'ILLEGAL',
    );
    const findings = [
      ...storedFindings(duty),
      ...broken.flatMap((d) =>
        d.findings.map((f) => ({
          ...f,
          message: `Makes ${d.label} illegal: ${f.message}`,
        })),
      ),
    ];
    return { verdict: broken.length > 0 ? 'ILLEGAL' : duty.verdict, findings };
  }

  private view(
    row: SwapRow,
    check: { verdict: SwapView['verdict']; findings: LegalityFinding[] },
  ): SwapView {
    const person = (c: SwapRow['fromCrew']) => ({
      id: c.id,
      name: crewName(c),
      rank: c.rank,
    });
    return {
      id: row.id,
      status: row.status,
      reason: row.reason,
      assignmentId: row.assignmentId,
      pairingCode: row.assignment.pairing?.code ?? null,
      label:
        row.assignment.pairing?.code ??
        (row.assignment.dutyType === 'STANDBY'
          ? 'Standby'
          : row.assignment.dutyType),
      startAt: row.assignment.startAt.toISOString(),
      endAt: row.assignment.endAt.toISOString(),
      from: person(row.fromCrew),
      to: person(row.toCrew),
      verdict: check.verdict,
      findings: check.findings,
      createdAt: row.createdAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString() ?? null,
    };
  }
}

const storedCheck = (row: {
  legality: SwapView['verdict'];
  findings: Prisma.JsonValue;
}) => ({
  verdict: row.legality,
  findings: row.findings as unknown as LegalityFinding[],
});

/** Same rank and base, and not the same person. */
export function assertSwappable(from: CrewRecord, to: CrewRecord): void {
  if (from.id === to.id)
    throw conflict('Same person', 'Pick someone else to take the duty.');
  if (from.rank !== to.rank) {
    throw conflict(
      'Different rank',
      `${crewName(to)} is not a ${from.rank.toLowerCase().replace('_', ' ')}.`,
    );
  }
  if (from.baseIata !== to.baseIata) {
    throw conflict(
      'Different base',
      `${crewName(to)} is based at ${to.baseIata}, not ${from.baseIata}.`,
    );
  }
}
