import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_ALTERNATIVES,
  type Clock,
  type CrewOption,
  type CrewRank,
  type LegalityVerdict,
  type RosterDutyView,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { enqueueEvent, recordAudit, type Tx } from '../../platform/index.js';
import {
  crewOnLegs,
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
import { replacementCandidates } from './replacement-search.js';

const DAY_MS = 86_400_000;
const LOOKBACK_MS = 28 * DAY_MS;
const LOOKAHEAD_MS = 31 * DAY_MS;
/** A delay can make the next duties illegal too (rest before them): look this far ahead. */
const NEXT_DUTIES_MS = 2 * DAY_MS;

/** A crew member a disruption made illegal on a pairing that flies an affected leg. */
export interface IllegalDuty {
  assignmentId: string;
  pairingId: string;
  pairingCode: string;
  legIds: string[];
  crew: {
    crewId: string;
    name: string;
    staffNo: string;
    rank: CrewRank;
    base: string;
  };
  verdict: LegalityVerdict;
  reason: string;
}

/** What applying a replacement changed, kept on the plan so rollback can put it back. */
export interface ReplacementBefore {
  assignmentId: string;
  fromCrewId: string;
  toCrewId: string;
  /** The duty's acknowledgement before it changed hands. */
  acknowledgedAt: string | null;
  freed: {
    id: string;
    crewId: string;
    dutyType: 'STANDBY' | 'OFF';
    startAt: string;
    endAt: string;
    acknowledgedAt: string | null;
  } | null;
}

/**
 * Crew recovery for the disruption engine: who a disruption made illegal, who could replace
 * them (standby, then a day off) with live legality, and the roster writes a recovery plan
 * applies and rolls back inside its single transaction.
 */
@Injectable()
export class CrewRecoveryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RosterService) private readonly roster: RosterService,
  ) {}

  /** Crew members rostered on any of these legs. */
  crewOnLegs(legIds: string[]): Promise<string[]> {
    return crewOnLegs(this.prisma, legIds);
  }

  /**
   * Flight duties made illegal for the crew on these legs (re-checked live): the disrupted
   * pairings, and their next duties in the coming two days (a late release cuts their rest).
   */
  async illegalOnLegs(legIds: string[]): Promise<IllegalDuty[]> {
    if (legIds.length === 0) return [];
    const crewIds = await crewOnLegs(this.prisma, legIds);
    if (crewIds.length === 0) return [];
    const now = this.clock.now();
    const crew = await findCrew(this.prisma, { ids: crewIds });
    const assignments = await findAssignments(this.prisma, {
      crewIds,
      from: new Date(now.getTime() - LOOKBACK_MS),
      to: new Date(now.getTime() + LOOKAHEAD_MS),
    });
    const ctx = await this.roster.context(crew, assignments);
    const affected = new Set(legIds);
    const out: IllegalDuty[] = [];
    for (const c of crew) {
      const evaluation = this.roster.evaluate(c, assignments, ctx);
      for (const a of assignments) {
        if (a.crewId !== c.id || !a.pairing) continue;
        // The disrupted pairing itself, or a later one the delay leaves them too tired for.
        const onAffected = a.pairing.legIds.some((id) => affected.has(id));
        const soon =
          a.startAt.getTime() > now.getTime() &&
          a.startAt.getTime() < now.getTime() + NEXT_DUTIES_MS;
        if (!onAffected && !soon) continue;
        const duty = evaluation.duties.get(a.id);
        if (duty?.verdict !== 'ILLEGAL') continue;
        out.push({
          assignmentId: a.id,
          pairingId: a.pairing.id,
          pairingCode: a.pairing.code,
          legIds: a.pairing.legIds,
          crew: {
            crewId: c.id,
            name: crewName(c),
            staffNo: c.staffNo,
            rank: c.rank,
            base: c.baseIata,
          },
          verdict: duty.verdict,
          reason: duty.findings[0]?.message ?? 'A legality rule is broken.',
        });
      }
    }
    return out.sort(
      (a, b) =>
        a.pairingCode.localeCompare(b.pairingCode) ||
        a.crew.staffNo.localeCompare(b.crew.staffNo),
    );
  }

  /**
   * Legal replacements for one illegal duty, in the spec's search order (standby, then day
   * off), best first. Each one is checked with the engine: the pairing must be legal (or a
   * warning) and no later duty of theirs may become illegal.
   */
  async replacements(duty: IllegalDuty): Promise<CrewOption[]> {
    const target = await findAssignment(this.prisma, duty.assignmentId);
    // A pairing already under way can't change hands here.
    if (!target?.pairing || target.startAt <= this.clock.now()) return [];
    const pool = await findCrew(this.prisma, {
      rank: duty.crew.rank,
      base: duty.crew.base,
    });
    const around = await findAssignments(this.prisma, {
      crewIds: pool.map((c) => c.id),
      from: new Date(target.startAt.getTime() - LOOKBACK_MS),
      to: new Date(target.endAt.getTime() + LOOKAHEAD_MS),
    });
    const candidates = replacementCandidates({
      target,
      rank: duty.crew.rank,
      base: duty.crew.base,
      crew: pool,
      assignments: around,
    });
    const options: CrewOption[] = [];
    for (const cand of candidates) {
      const mine = around.filter((a) => a.crewId === cand.crew.id);
      const check = await this.checkTakeover(
        cand.crew,
        mine,
        target,
        cand.freed.id,
      );
      if (check.verdict === 'ILLEGAL') continue;
      options.push({
        crewId: cand.crew.id,
        name: crewName(cand.crew),
        staffNo: cand.crew.staffNo,
        rank: cand.crew.rank,
        source: cand.source,
        freedAssignmentId: cand.freed.id,
        verdict: check.verdict,
        findings: check.findings.map((f) => ({
          rule: f.rule,
          message: f.message,
        })),
      });
    }
    // Standby before day off (search order), then legal before warning.
    const order = { STANDBY: 0, DAY_OFF: 1 } as const;
    return options
      .sort(
        (a, b) =>
          order[a.source] - order[b.source] ||
          Number(a.verdict === 'WARNING') - Number(b.verdict === 'WARNING') ||
          a.staffNo.localeCompare(b.staffNo),
      )
      .slice(0, MAX_ALTERNATIVES + 1);
  }

  /** (assignment id, crew id) of each assignment, for a plan's staleness check. */
  async assignmentStates(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.rosterAssignment.findMany({
      where: { id: { in: ids } },
      select: { id: true, crewId: true },
      orderBy: { id: 'asc' },
    });
    const found = new Map(rows.map((r) => [r.id, r.crewId]));
    return [...ids].sort().map((id) => `${id}:${found.get(id) ?? 'gone'}`);
  }

  /**
   * Hands a pairing to the replacement inside the plan's transaction: their standby or day off
   * is removed, legality is checked again (an illegal result aborts the whole plan), and the
   * duty waits for their acknowledgement.
   */
  async applyReplacement(
    tx: Tx,
    r: {
      assignmentId: string;
      fromCrewId: string;
      toCrewId: string;
      freedAssignmentId: string;
      planId: string;
      actorId: string | null;
    },
  ): Promise<ReplacementBefore> {
    const now = this.clock.now();
    // Lock order everywhere: pairing, then crew members.
    const target = await findAssignment(tx, r.assignmentId);
    if (!target?.pairing) {
      throw conflict(
        'Duty gone',
        'A duty in the plan was taken off the roster.',
      );
    }
    await tx.$queryRaw`SELECT id FROM crew_pairings WHERE id = ${target.pairing.id}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM crew_members WHERE id IN (${r.fromCrewId}::uuid, ${r.toCrewId}::uuid) ORDER BY id FOR UPDATE`;
    if (target.crewId !== r.fromCrewId) {
      throw conflict(
        'Roster changed',
        `Someone else already has ${target.pairing.code} now. Regenerate the plan.`,
      );
    }
    const [to] = await findCrew(tx, { ids: [r.toCrewId] });
    if (!to)
      throw conflict('Crew member gone', 'A replacement left the roster.');
    const freed = await tx.rosterAssignment.findUnique({
      where: { id: r.freedAssignmentId },
    });
    if (
      !freed ||
      freed.crewId !== to.id ||
      (freed.dutyType !== 'STANDBY' && freed.dutyType !== 'OFF')
    ) {
      throw conflict(
        'Roster changed',
        `${crewName(to)} is no longer on standby or off. Regenerate the plan.`,
      );
    }
    const mine = await findAssignments(tx, {
      crewIds: [to.id],
      from: new Date(target.startAt.getTime() - LOOKBACK_MS),
      to: new Date(target.endAt.getTime() + LOOKAHEAD_MS),
    });
    const check = await this.checkTakeover(to, mine, target, freed.id);
    if (check.verdict === 'ILLEGAL') {
      throw conflict(
        'Not legal any more',
        `${crewName(to)} can't take ${target.pairing.code}: ${check.findings[0]?.message ?? 'a rule would be broken.'}`,
      );
    }
    await tx.rosterAssignment.delete({ where: { id: freed.id } });
    await tx.rosterAssignment.update({
      where: { id: target.id },
      data: {
        crewId: to.id,
        legality: check.verdict,
        findings: check.findings.map((f) => ({ ...f })),
        checkedAt: now,
        // A roster change must be acknowledged by the crew member who now has it.
        acknowledgedAt: null,
      },
    });
    const before: ReplacementBefore = {
      assignmentId: target.id,
      fromCrewId: r.fromCrewId,
      toCrewId: to.id,
      acknowledgedAt: target.acknowledgedAt?.toISOString() ?? null,
      freed: {
        id: freed.id,
        crewId: freed.crewId,
        dutyType: freed.dutyType,
        startAt: freed.startAt.toISOString(),
        endAt: freed.endAt.toISOString(),
        acknowledgedAt: freed.acknowledgedAt?.toISOString() ?? null,
      },
    };
    await recordAudit(tx, {
      actorId: r.actorId,
      action: 'roster.recovered',
      entity: 'crew_member',
      entityId: to.id,
      before: { ...before } as unknown as Prisma.InputJsonValue,
      after: {
        assignmentId: target.id,
        pairing: target.pairing.code,
        planId: r.planId,
        verdict: check.verdict,
      },
      at: now,
    });
    await enqueueEvent(tx, {
      type: 'roster.changed',
      payload: {
        assignmentId: target.id,
        from: r.fromCrewId,
        to: to.id,
        change: 'recovered',
        planId: r.planId,
      },
      at: now,
    });
    return before;
  }

  /** Puts a replacement back (plan rollback), inside the rollback's transaction. */
  async revertReplacement(
    tx: Tx,
    b: ReplacementBefore,
    ctx: { planId: string; actorId: string | null },
  ): Promise<void> {
    const now = this.clock.now();
    const current = await tx.rosterAssignment.findUnique({
      where: { id: b.assignmentId },
    });
    if (!current || current.crewId !== b.toCrewId) {
      throw conflict(
        'Roster changed since',
        'A duty this plan changed has been changed again, so the plan cannot be rolled back.',
      );
    }
    await tx.rosterAssignment.update({
      where: { id: b.assignmentId },
      data: {
        crewId: b.fromCrewId,
        checkedAt: now,
        acknowledgedAt: b.acknowledgedAt ? new Date(b.acknowledgedAt) : null,
      },
    });
    if (b.freed) {
      await tx.rosterAssignment.create({
        data: {
          id: b.freed.id,
          crewId: b.freed.crewId,
          dutyType: b.freed.dutyType,
          startAt: new Date(b.freed.startAt),
          endAt: new Date(b.freed.endAt),
          acknowledgedAt: b.freed.acknowledgedAt
            ? new Date(b.freed.acknowledgedAt)
            : null,
          checkedAt: now,
        },
      });
    }
    await recordAudit(tx, {
      actorId: ctx.actorId,
      action: 'roster.recovery_rolled_back',
      entity: 'crew_member',
      entityId: b.toCrewId,
      after: {
        assignmentId: b.assignmentId,
        backTo: b.fromCrewId,
        planId: ctx.planId,
      },
      at: now,
    });
    await enqueueEvent(tx, {
      type: 'roster.changed',
      payload: {
        assignmentId: b.assignmentId,
        from: b.toCrewId,
        to: b.fromCrewId,
        change: 'recovery_rolled_back',
        planId: ctx.planId,
      },
      at: now,
    });
  }

  /** Re-checks stored legality after a plan was applied or rolled back. */
  refresh(crewIds: string[]) {
    return this.roster.refresh([...new Set(crewIds)]);
  }

  /** Crew acknowledges a roster change (a duty handed to them by a plan or swap). */
  async acknowledge(
    assignmentId: string,
    actorId: string | null,
  ): Promise<{ acknowledgedAt: string }> {
    const now = this.clock.now();
    const a = await this.prisma.rosterAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (!a) throw conflict('No such duty', 'That duty is not on the roster.');
    if (a.acknowledgedAt)
      return { acknowledgedAt: a.acknowledgedAt.toISOString() };
    await this.prisma.$transaction(async (tx) => {
      await tx.rosterAssignment.update({
        where: { id: a.id },
        data: { acknowledgedAt: now },
      });
      await recordAudit(tx, {
        actorId,
        action: 'roster.acknowledged',
        entity: 'crew_member',
        entityId: a.crewId,
        after: { assignmentId: a.id },
        at: now,
      });
    });
    return { acknowledgedAt: now.toISOString() };
  }

  /** Legality of `target` moved onto `crew`'s roster, without `freedId`. */
  private async checkTakeover(
    crew: CrewRecord,
    mine: AssignmentRecord[],
    target: AssignmentRecord,
    freedId: string,
  ): Promise<{
    verdict: LegalityVerdict;
    findings: RosterDutyView['findings'];
  }> {
    const kept = mine.filter((a) => a.id !== freedId && a.id !== target.id);
    const moved: AssignmentRecord = {
      ...target,
      crewId: crew.id,
      acknowledgedAt: null,
    };
    const ctx = await this.roster.context([crew], [...kept, moved]);
    const before = this.roster.evaluate(crew, kept, ctx);
    const after = this.roster.evaluate(crew, [...kept, moved], ctx);
    const duty = after.duties.get(moved.id);
    if (!duty) return { verdict: 'LEGAL', findings: [] };
    const broken = [...after.duties.values()].filter(
      (d) =>
        d.assignmentId !== moved.id &&
        d.verdict === 'ILLEGAL' &&
        before.duties.get(d.assignmentId)?.verdict !== 'ILLEGAL',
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
    return {
      verdict: broken.length > 0 ? 'ILLEGAL' : duty.verdict,
      findings,
    };
  }
}
