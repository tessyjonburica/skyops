import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  addDays,
  CREW_RANKS,
  crewComplement,
  localDate,
  RANK_LABEL,
  STANDBY_WINDOW,
  zonedTimeToUtc,
  type AssignmentResult,
  type AssignRequest,
  type Clock,
  type CrewListQuery,
  type CrewMemberView,
  type CrewRank,
  type CrewRosterView,
  type LegalityVerdict,
  type PairingsQuery,
  type PairingView,
  type RosterCheckRequest,
  type RosterCheckResult,
  type RosterDutyView,
  type RosterGridView,
  type RosterRangeQuery,
  type WhatIfDelay,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { enqueueEvent, recordAudit, type Tx } from '../../platform/index.js';
import { FlightLegsService, type LegSummary } from '../../schedule/index.js';
import { savePairings } from '../pairings/pairings.js';
import { loadActiveRules } from '../rule-sets/rule-sets.js';
import {
  crewOnLegs,
  findAssignment,
  legalityOnLegs,
  findAssignments,
  findCrew,
  findPairings,
  type PairingRow,
} from './crew-store.js';
import {
  applyDelays,
  crewName,
  crewView,
  evaluateRoster,
  legView,
  storedFindings,
  worstOf,
  type ActiveRules,
  type AssignmentRecord,
  type CrewRecord,
} from './roster-legality.js';

const HUB_TZ = 'Africa/Lagos';
const DAY_MS = 86_400_000;
/** History loaded before a period so the 28-day cumulative limits see it. */
const LOOKBACK_MS = 28 * DAY_MS;
/** Later duties loaded after a change, since rest and cumulative limits look back at it. */
const LOOKAHEAD_MS = 31 * DAY_MS;

type Db = PrismaService | Tx;

export interface LegalityChange {
  assignmentId: string;
  crewId: string;
  from: LegalityVerdict;
  to: LegalityVerdict;
}

/** UTC instants of the start of `from` and the end of `to` (local dates in `tz`). */
export function localRange(
  from: string,
  to: string,
  tz = HUB_TZ,
): { start: Date; end: Date } {
  return {
    start: zonedTimeToUtc(from, '00:00', tz),
    end: zonedTimeToUtc(addDays(to, 1), '00:00', tz),
  };
}

export const conflict = (
  title: string,
  detail: string,
  extra: Record<string, unknown> = {},
) => new ConflictException({ status: 409, title, detail, ...extra });

/**
 * Rosters with live legality. Every read re-runs the engine over current leg times, so a delay
 * shows up at once; the verdict stored on each assignment is refreshed on every change and
 * after delays, for other modules (and Phase 4 recovery) to query.
 */
@Injectable()
export class RosterService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
  ) {}

  // ─── Reads ──────────────────────────────────────────────────────────

  async crewList(q: CrewListQuery): Promise<CrewMemberView[]> {
    const rules = await loadActiveRules(this.prisma);
    return (await findCrew(this.prisma, { rank: q.rank, base: q.base })).map(
      (c) => crewView(c, rules),
    );
  }

  async crewRoster(
    crewId: string,
    from: string,
    to: string,
  ): Promise<CrewRosterView> {
    const crew = await this.crewOr404(crewId);
    const grid = await this.rosters([crew], from, to);
    return grid[0] as CrewRosterView;
  }

  async grid(q: RosterRangeQuery): Promise<RosterGridView> {
    const crew = await findCrew(this.prisma, { rank: q.rank });
    const rosters = await this.rosters(crew, q.from, q.to);
    const pairings = await this.pairings({
      from: q.from,
      to: q.to,
      open: false,
    });
    const count = (v: LegalityVerdict) =>
      rosters.filter((r) => r.verdict === v).length;
    return {
      from: q.from,
      to: q.to,
      timeZone: HUB_TZ,
      crew: rosters,
      summary: {
        legal: count('LEGAL'),
        warning: count('WARNING'),
        illegal: count('ILLEGAL'),
        openPositions: pairings.reduce(
          (n, p) =>
            n +
            (q.rank
              ? p.open[q.rank]
              : CREW_RANKS.reduce((m, r) => m + p.open[r], 0)),
          0,
        ),
      },
    };
  }

  async pairings(q: PairingsQuery): Promise<PairingView[]> {
    const { start, end } = localRange(q.from, q.to);
    const rows = await findPairings(this.prisma, { from: start, to: end });
    const legs = await this.legMap(
      rows.flatMap((p) => p.legs.map((l) => l.legId)),
    );
    const views = rows.map((p) => pairingView(p, legs));
    return q.open
      ? views.filter((p) => CREW_RANKS.some((r) => p.open[r] > 0))
      : views;
  }

  /** Dry run: the roster as it would be with the proposed duty and what-if delays. */
  async check(req: RosterCheckRequest): Promise<RosterCheckResult> {
    const crew = await this.crewOr404(req.crewId);
    const proposed = await this.proposedRecord(crew, req);
    const windowFrom = new Date(
      (proposed?.startAt ?? this.clock.now()).getTime() - LOOKBACK_MS,
    );
    const windowTo = new Date(
      (proposed?.endAt ?? this.clock.now()).getTime() + LOOKAHEAD_MS,
    );
    const existing = await findAssignments(this.prisma, {
      crewIds: [crew.id],
      from: windowFrom,
      to: windowTo,
    });
    const ctx = await this.context(
      [crew],
      [...existing, ...(proposed ? [proposed] : [])],
    );
    const before = this.evaluate(crew, existing, ctx);
    const after = this.evaluate(
      crew,
      [...existing, ...(proposed ? [proposed] : [])],
      ctx,
      req.delays,
    );
    const proposedView = proposed
      ? (after.duties.get(proposed.id) ?? null)
      : null;
    const visibleFrom = proposed?.startAt ?? this.clock.now();
    const duties = [...after.duties.values()].filter(
      (d) => Date.parse(d.endAt) > visibleFrom.getTime() - DAY_MS,
    );
    return {
      crewId: crew.id,
      verdict: worstOf(duties.map((d) => d.verdict)),
      proposed: proposedView,
      duties,
      changed: diff(before.duties, after.duties),
    };
  }

  // ─── Writes ─────────────────────────────────────────────────────────

  /** Puts a pairing, standby or a day off on a roster. Refuses anything illegal, with reasons. */
  async assign(
    req: AssignRequest,
    actorId: string | null,
  ): Promise<AssignmentResult> {
    const crew = await this.crewOr404(req.crewId);
    const proposed = await this.proposedRecord(crew, req);
    if (!proposed)
      throw conflict('Nothing to assign', 'Send a pairing or a duty and date.');

    const result = await this.prisma.$transaction(async (tx) => {
      // Lock order everywhere: pairing, then crew member.
      if (proposed.pairing) {
        await tx.$queryRaw`SELECT id FROM crew_pairings WHERE id = ${proposed.pairing.id}::uuid FOR UPDATE`;
        const [pairing] = await findPairings(tx, {
          ids: [proposed.pairing.id],
        });
        if (pairing) {
          assertOpenPosition(
            pairingView(pairing, await this.legMap(proposed.pairing.legIds)),
            crew,
          );
        }
      }
      await tx.$queryRaw`SELECT id FROM crew_members WHERE id = ${crew.id}::uuid FOR UPDATE`;

      const existing = await findAssignments(tx, {
        crewIds: [crew.id],
        from: new Date(proposed.startAt.getTime() - LOOKBACK_MS),
        to: new Date(proposed.endAt.getTime() + LOOKAHEAD_MS),
      });
      const duplicate = existing.find(
        (a) =>
          a.dutyType === proposed.dutyType &&
          a.startAt < proposed.endAt &&
          a.endAt > proposed.startAt &&
          (a.pairing?.id ?? null) === (proposed.pairing?.id ?? null),
      );
      if (duplicate) {
        throw conflict(
          'Already rostered',
          `${crewName(crew)} already has this on their roster.`,
        );
      }

      const ctx = await this.context([crew], [...existing, proposed]);
      const before = this.evaluate(crew, existing, ctx);
      const after = this.evaluate(crew, [...existing, proposed], ctx);
      const duty = after.duties.get(proposed.id) as RosterDutyView;
      if (duty.verdict === 'ILLEGAL') {
        throw conflict(
          'Not legal',
          `${crewName(crew)} can't take ${duty.label}: ${duty.findings[0]?.message ?? 'a rule would be broken.'}`,
          { findings: duty.findings },
        );
      }
      const changed = diff(before.duties, after.duties);
      const broken = changed.find((c) => c.to === 'ILLEGAL');
      if (broken) {
        const v = after.duties.get(broken.assignmentId);
        throw conflict(
          'Would make another duty illegal',
          `With this, ${v?.label ?? 'a later duty'} becomes illegal: ${v?.findings[0]?.message ?? ''}`,
          { findings: v?.findings ?? [] },
        );
      }

      const now = this.clock.now();
      await tx.rosterAssignment.create({
        data: {
          id: proposed.id,
          crewId: crew.id,
          pairingId: proposed.pairing?.id ?? null,
          dutyType: proposed.dutyType,
          startAt: proposed.startAt,
          endAt: proposed.endAt,
          legality: duty.verdict,
          findings: storedFindings(duty),
          checkedAt: now,
        },
      });
      await this.storeChanges(tx, after.duties, changed, now);
      await recordAudit(tx, {
        actorId,
        action: 'roster.assigned',
        entity: 'crew_member',
        entityId: crew.id,
        after: {
          assignmentId: proposed.id,
          label: duty.label,
          verdict: duty.verdict,
        },
        at: now,
      });
      await enqueueEvent(tx, {
        type: 'roster.changed',
        payload: {
          crewId: crew.id,
          assignmentId: proposed.id,
          change: 'assigned',
        },
        at: now,
      });
      return {
        duty,
        affected: changed
          .map((c) => after.duties.get(c.assignmentId))
          .filter((d): d is RosterDutyView => d !== undefined),
      };
    });
    return result;
  }

  /** Takes an assignment off a roster. */
  async unassign(assignmentId: string, actorId: string | null): Promise<void> {
    const a = await findAssignment(this.prisma, assignmentId);
    if (!a)
      throw new NotFoundException({ status: 404, title: 'No such assignment' });
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.rosterAssignment.delete({ where: { id: a.id } });
      await recordAudit(tx, {
        actorId,
        action: 'roster.unassigned',
        entity: 'crew_member',
        entityId: a.crewId,
        before: {
          assignmentId: a.id,
          type: a.dutyType,
          pairing: a.pairing?.code ?? null,
        },
        at: now,
      });
      await enqueueEvent(tx, {
        type: 'roster.changed',
        payload: { crewId: a.crewId, assignmentId: a.id, change: 'unassigned' },
        at: now,
      });
    });
    await this.refresh([a.crewId]);
  }

  /**
   * Re-runs legality for these crew members and stores any verdict that changed (from now − 28
   * days on). Used after roster changes and when a delay moves a leg.
   */
  async refresh(
    crewIds: string[],
    db: Db = this.prisma,
  ): Promise<LegalityChange[]> {
    if (crewIds.length === 0) return [];
    const now = this.clock.now();
    const crew = await findCrew(db, { ids: crewIds });
    const assignments = await findAssignments(db, {
      crewIds,
      from: new Date(now.getTime() - LOOKBACK_MS),
      to: new Date(now.getTime() + 2 * LOOKAHEAD_MS),
    });
    const ctx = await this.context(crew, assignments);
    const stored = new Map(
      (
        await db.rosterAssignment.findMany({
          where: { id: { in: assignments.map((a) => a.id) } },
          select: { id: true, legality: true, findings: true },
        })
      ).map((r) => [r.id, r]),
    );
    const changes: LegalityChange[] = [];
    for (const c of crew) {
      const mine = assignments.filter((a) => a.crewId === c.id);
      const evaluation = this.evaluate(c, mine, ctx);
      for (const [id, view] of evaluation.duties) {
        const row = stored.get(id);
        const findings = storedFindings(view);
        if (!row) continue;
        if (row.legality === view.verdict && sameJson(row.findings, findings))
          continue;
        await db.rosterAssignment.update({
          where: { id },
          data: { legality: view.verdict, findings, checkedAt: now },
        });
        if (row.legality !== view.verdict) {
          changes.push({
            assignmentId: id,
            crewId: c.id,
            from: row.legality,
            to: view.verdict,
          });
        }
      }
    }
    return changes;
  }

  /** A leg's times changed (a delay): re-check everyone rostered on it. */
  async recheckLegs(legIds: string[]): Promise<LegalityChange[]> {
    const crewIds = await crewOnLegs(this.prisma, legIds);
    const changes = await this.refresh(crewIds);
    const newlyIllegal = changes.filter((c) => c.to === 'ILLEGAL');
    if (newlyIllegal.length > 0) {
      await this.prisma.$transaction(async (tx) => {
        await enqueueEvent(tx, {
          type: 'crew.legality_changed',
          payload: { legIds, changes: newlyIllegal.map((c) => ({ ...c })) },
          at: this.clock.now(),
        });
      });
    }
    return changes;
  }

  /** Worst stored crew legality and crew count per leg (for the ops board). */
  legalityByLeg(legIds: string[]) {
    return legalityOnLegs(this.prisma, legIds);
  }

  /** Plans and stores pairings for newly generated legs (idempotent). */
  buildPairings(legs: LegSummary[]): Promise<number> {
    return savePairings(this.prisma, legs);
  }

  // ─── Helpers shared with swaps ──────────────────────────────────────

  async crewOr404(id: string): Promise<CrewRecord> {
    const [crew] = await findCrew(this.prisma, { ids: [id] });
    if (!crew)
      throw new NotFoundException({
        status: 404,
        title: 'No such crew member',
      });
    return crew;
  }

  /** Rules, base time zones and leg times needed to evaluate these crew and assignments. */
  async context(
    crew: CrewRecord[],
    assignments: AssignmentRecord[],
  ): Promise<{
    rules: ActiveRules;
    timeZones: Map<string, string>;
    legs: Map<string, LegSummary>;
  }> {
    const [rules, timeZones, legs] = await Promise.all([
      loadActiveRules(this.prisma),
      this.legs.timeZones(crew.map((c) => c.baseIata)),
      this.legMap(assignments.flatMap((a) => a.pairing?.legIds ?? [])),
    ]);
    return { rules, timeZones, legs };
  }

  evaluate(
    crew: CrewRecord,
    assignments: AssignmentRecord[],
    ctx: {
      rules: ActiveRules;
      timeZones: Map<string, string>;
      legs: Map<string, LegSummary>;
    },
    delays: WhatIfDelay[] = [],
  ) {
    return evaluateRoster({
      crew,
      timeZone: ctx.timeZones.get(crew.baseIata) ?? HUB_TZ,
      rules: ctx.rules,
      assignments: assignments.filter((a) => a.crewId === crew.id),
      legs: applyDelays(ctx.legs, delays),
    });
  }

  /** Writes the new verdicts of duties a change affected. */
  async storeChanges(
    tx: Tx,
    duties: Map<string, RosterDutyView>,
    changed: Array<{ assignmentId: string }>,
    now: Date,
  ): Promise<void> {
    for (const c of changed) {
      const v = duties.get(c.assignmentId);
      if (!v) continue;
      await tx.rosterAssignment.updateMany({
        where: { id: c.assignmentId },
        data: {
          legality: v.verdict,
          findings: storedFindings(v),
          checkedAt: now,
        },
      });
    }
  }

  async legMap(ids: string[]): Promise<Map<string, LegSummary>> {
    const legs = await this.legs.get([...new Set(ids)]);
    return new Map(legs.map((l) => [l.id, l]));
  }

  // ─── Internals ──────────────────────────────────────────────────────

  private async rosters(
    crew: CrewRecord[],
    from: string,
    to: string,
  ): Promise<CrewRosterView[]> {
    const { start, end } = localRange(from, to);
    const assignments = await findAssignments(this.prisma, {
      crewIds: crew.map((c) => c.id),
      from: new Date(start.getTime() - LOOKBACK_MS),
      to: end,
    });
    const ctx = await this.context(crew, assignments);
    return crew.map((c) => {
      const evaluation = this.evaluate(c, assignments, ctx);
      const all = [...evaluation.duties.values()];
      const visible = all.filter(
        (d) =>
          Date.parse(d.startAt) < end.getTime() &&
          Date.parse(d.endAt) > start.getTime(),
      );
      const flightMinutes28d = all
        .filter(
          (d) =>
            Date.parse(d.startAt) >= end.getTime() - LOOKBACK_MS &&
            Date.parse(d.startAt) < end.getTime(),
        )
        .reduce((s, d) => s + d.flightMinutes, 0);
      return {
        crew: crewView(c, ctx.rules),
        verdict: worstOf(visible.map((d) => d.verdict)),
        duties: visible,
        flightMinutes28d,
      };
    });
  }

  /** The proposed duty as an (unsaved) assignment, or null when nothing is proposed. */
  private async proposedRecord(
    crew: CrewRecord,
    req: { pairingId?: string; dutyType?: 'STANDBY' | 'OFF'; date?: string },
  ): Promise<AssignmentRecord | null> {
    const id = crypto.randomUUID();
    if (req.pairingId) {
      const [p] = await findPairings(this.prisma, { ids: [req.pairingId] });
      if (!p)
        throw new NotFoundException({ status: 404, title: 'No such pairing' });
      if (p.baseIata !== crew.baseIata) {
        throw conflict(
          'Different base',
          `${p.code} starts and ends at ${p.baseIata}; ${crewName(crew)} is based at ${crew.baseIata}.`,
        );
      }
      return {
        id,
        crewId: crew.id,
        dutyType: 'FLIGHT',
        startAt: p.startAt,
        endAt: p.endAt,
        acknowledgedAt: null,
        pairing: { id: p.id, code: p.code, legIds: p.legs.map((l) => l.legId) },
      };
    }
    if (req.dutyType && req.date) {
      const tz =
        (await this.legs.timeZones([crew.baseIata])).get(crew.baseIata) ??
        HUB_TZ;
      const window =
        req.dutyType === 'OFF'
          ? localRange(req.date, req.date, tz)
          : {
              start: zonedTimeToUtc(req.date, STANDBY_WINDOW.from, tz),
              end: zonedTimeToUtc(req.date, STANDBY_WINDOW.to, tz),
            };
      return {
        id,
        crewId: crew.id,
        dutyType: req.dutyType,
        startAt: window.start,
        endAt: window.end,
        acknowledgedAt: null,
        pairing: null,
      };
    }
    return null;
  }
}

/** Refuses a crew member already on the pairing, or a rank it has no room for. */
export function assertOpenPosition(p: PairingView, crew: CrewRecord): void {
  if (p.assigned.some((a) => a.crewId === crew.id)) {
    throw conflict(
      'Already rostered',
      `${crewName(crew)} is already on ${p.code}.`,
    );
  }
  if (p.open[crew.rank] <= 0) {
    throw conflict(
      'No open position',
      `${p.code} already has every ${RANK_LABEL[crew.rank].toLowerCase()} it needs.`,
    );
  }
}

/** Assignments whose verdict differs between two evaluations. */
function diff(
  before: Map<string, RosterDutyView>,
  after: Map<string, RosterDutyView>,
): RosterCheckResult['changed'] {
  const out: RosterCheckResult['changed'] = [];
  for (const [id, b] of before) {
    const a = after.get(id);
    if (a && a.verdict !== b.verdict) {
      out.push({
        assignmentId: id,
        label: a.label,
        from: b.verdict,
        to: a.verdict,
      });
    }
  }
  return out;
}

const sameJson = (a: Prisma.JsonValue, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export function pairingView(
  p: PairingRow,
  legs: Map<string, LegSummary>,
): PairingView {
  const pLegs = p.legs
    .map((l) => legs.get(l.legId))
    .filter((l): l is LegSummary => !!l);
  const aircraftTypes = [...new Set(pLegs.map((l) => l.aircraftType))];
  const complement = crewComplement(aircraftTypes);
  const assigned = p.assignments
    .filter((a) => a.dutyType === 'FLIGHT')
    .map((a) => ({
      crewId: a.crew.id,
      name: crewName(a.crew),
      rank: a.crew.rank,
      assignmentId: a.id,
    }));
  const open = Object.fromEntries(
    CREW_RANKS.map((r) => [
      r,
      Math.max(0, complement[r] - assigned.filter((a) => a.rank === r).length),
    ]),
  ) as Record<CrewRank, number>;
  const first = pLegs[0];
  return {
    id: p.id,
    code: p.code,
    base: p.baseIata,
    startAt: p.startAt.toISOString(),
    endAt: p.endAt.toISOString(),
    date: localDate(first?.std ?? p.startAt, first?.originTimeZone ?? HUB_TZ),
    aircraftTypes,
    legs: pLegs.map(legView),
    complement,
    assigned,
    open,
  };
}
