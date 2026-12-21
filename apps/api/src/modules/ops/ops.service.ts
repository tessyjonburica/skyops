import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  addDays,
  localDate,
  type AircraftDayView,
  type Clock,
  type GateAutoAssignResult,
  type GatePlanView,
  type GateSlotView,
  type LegStatusChange,
  type OpsAlert,
  type OpsKpis,
  type OpsLegView,
  type PositionView,
  type TurnaroundBoardView,
} from '@skyops/domain';
import { CLOCK } from '../../clock/clock.token.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RosterService } from '../crew/index.js';
import { OutboxRelay } from '../platform/index.js';
import { SeatInventoryService } from '../reservations/index.js';
import {
  FlightLegsService,
  type GateRow,
  type OpsLegRow,
} from '../schedule/index.js';
import { dueSteps } from './board/lifecycle.js';
import { alerts, kpis, legView } from './board/ops-day.js';
import { detectArrivalDelay, type MapLeg } from './feed/positions.js';
import {
  allocateGates,
  gateIssues,
  gateSlots,
  type GateSlot,
} from './gates/gate-plan.js';
import {
  aircraftDays,
  dueActuals,
  type StoredActuals,
} from './turnarounds/turnaround-board.js';
import { propagateDelays } from './turnarounds/turnaround-plan.js';
import {
  findDisruptions,
  recordDisruptions,
  type DisruptionRow,
  type NewDisruption,
} from './disruptions/disruption-store.js';

const HUB_TZ = 'Africa/Lagos';
const HOUR = 3_600_000;
/** The ops clock runs at most this often (real time), however many callers ask. */
const TICK_EVERY_MS = 5_000;
/** Departures without a gate are flagged this long before they leave. */
const NO_GATE_ALERT_HOURS = 3;
const LEFT = new Set(['DEPARTED', 'AIRBORNE', 'DIVERTED', 'LANDED', 'ARRIVED']);

/**
 * Operations control: the day-of-operations board, KPIs and alerts, gates, turnarounds,
 * knock-on delays and the ops clock that moves flights along. Owns the ops tables
 * (disruptions, turnaround tasks, positions); everything else goes through other modules'
 * services.
 */
@Injectable()
export class OpsService {
  private readonly logger = new Logger(OpsService.name);
  private ticking: Promise<void> | null = null;
  private lastTick = 0;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
    @Inject(SeatInventoryService) private readonly seats: SeatInventoryService,
    @Inject(RosterService) private readonly roster: RosterService,
    @Inject(OutboxRelay) private readonly relay: OutboxRelay,
  ) {}

  /** Today's service date at the hub, on the business clock. */
  today(): string {
    return localDate(this.clock.now(), HUB_TZ);
  }

  // ─── Board, KPIs, alerts ────────────────────────────────────────────

  async board(q: {
    date: string;
    status?: string[];
    airport?: string;
  }): Promise<OpsLegView[]> {
    await this.tick();
    const rows = await this.legs.opsLegs({
      fromDate: q.date,
      toDate: q.date,
      ...(q.airport && { airport: q.airport }),
      ...(q.status && { statuses: q.status as OpsLegRow['status'][] }),
    });
    return this.views(rows);
  }

  async kpis(date: string, airport?: string): Promise<OpsKpis> {
    return kpis(date, await this.board({ date, ...(airport && { airport }) }));
  }

  async alerts(date: string, airport?: string): Promise<OpsAlert[]> {
    const board = await this.board({ date, ...(airport && { airport }) });
    const rows = await this.legs.opsLegs({
      fromDate: addDays(date, -1),
      toDate: date,
    });
    const gates = await this.legs.gates();
    const now = this.clock.now().getTime();
    const issues = [];
    const noGate: string[] = [];
    for (const airport of new Set(gates.map((g) => g.airport))) {
      const { slots } = this.slotsAt(airport, date, rows);
      const atAirport = gates.filter((g) => g.airport === airport);
      issues.push(...gateIssues(atAirport, slots));
      for (const s of slots) {
        if (
          !s.gateId &&
          !s.locked &&
          s.to.getTime() - now < NO_GATE_ALERT_HOURS * HOUR
        ) {
          noGate.push(s.legId);
        }
      }
    }
    const shortTurns = (await this.turnarounds(date)).aircraft.flatMap((a) =>
      a.turnarounds
        .filter((t) => t.short && !LEFT.has(t.outbound.status))
        .map((t) => ({
          legId: t.outbound.legId,
          groundMin: t.groundMin,
          minMin: t.minTurnaroundMin,
        })),
    );
    const inBoard = new Set(board.map((l) => l.id));
    return alerts({
      legs: board,
      gateIssues: issues.filter((i) => inBoard.has(i.legId)),
      noGate: noGate.filter((id) => inBoard.has(id)),
      shortTurns: shortTurns.filter((s) => inBoard.has(s.legId)),
    });
  }

  private async views(rows: OpsLegRow[]): Promise<OpsLegView[]> {
    const ids = rows.map((r) => r.id);
    const [sold, crew] = await Promise.all([
      this.seats.soldByLeg(ids),
      this.roster.legalityByLeg(ids),
    ]);
    return rows.map((r) => legView(r, sold.get(r.id) ?? 0, crew.get(r.id)));
  }

  // ─── Flight actions ─────────────────────────────────────────────────

  /** Delays a flight, records the disruption, and knocks the delay on down its aircraft's day. */
  async delay(
    legId: string,
    minutes: number,
    cause: string,
    actorId: string | null,
    opts: { raise?: boolean } = {},
  ) {
    const result = await this.legs.delay({ legId, minutes, cause, actorId });
    const leg = await this.legs.opsLeg(legId);
    // Knock-ons first, so the plan built from `disruption.raised` sees the whole rotation.
    const knockOns = leg.tail ? await this.propagate([leg.tail]) : 0;
    // The bad-day scenario raises its disruptions itself, as one incident.
    const [disruptionId] =
      opts.raise === false
        ? ['']
        : await this.raise([
            { legId, type: 'DELAY', minutes, cause, source: 'MANUAL' },
          ]);
    return { ...result, disruptionId: disruptionId ?? '', knockOns };
  }

  /** A controller moves a flight along, cancels or diverts it. */
  async changeStatus(
    legId: string,
    req: LegStatusChange,
    actorId: string | null,
    opts: { raise?: boolean } = {},
  ) {
    if (req.divertTo) {
      const leg = await this.legs.opsLeg(legId);
      if (req.divertTo === leg.destination || req.divertTo === leg.origin) {
        throw new BadRequestException({
          status: 400,
          title: 'Invalid alternate',
          detail: 'Divert to an airport other than the origin and destination.',
        });
      }
    }
    const leg = await this.legs.changeStatus({
      legId,
      to: req.status,
      actorId,
      source: 'MANUAL',
      ...(req.version !== undefined && { version: req.version }),
      ...(req.cause && { cause: req.cause }),
      ...(req.divertTo && { divertTo: req.divertTo }),
    });
    if (
      opts.raise !== false &&
      (req.status === 'CANCELLED' || req.status === 'DIVERTED')
    ) {
      await this.raise([
        {
          legId,
          type: req.status === 'CANCELLED' ? 'CANCEL' : 'DIVERT',
          cause: req.cause ?? '',
          divertTo: req.divertTo ?? null,
          source: 'MANUAL',
        },
      ]);
    }
    return (await this.views([leg]))[0];
  }

  /** Sets (or clears) a flight's departure gate by code, refusing a gate that would clash. */
  async changeGate(
    legId: string,
    code: string | null,
    version: number | undefined,
    actorId: string | null,
  ) {
    const leg = await this.legs.opsLeg(legId);
    let gateId: string | null = null;
    if (code) {
      const gates = await this.legs.gates(leg.origin);
      const gate = gates.find((g) => g.code === code);
      if (!gate) {
        throw new BadRequestException({
          status: 400,
          title: 'No such gate',
          detail: `${leg.origin} has no gate ${code}.`,
        });
      }
      const rows = await this.legs.opsLegs({
        fromDate: addDays(leg.serviceDate, -1),
        toDate: leg.serviceDate,
      });
      const { slots } = this.slotsAt(leg.origin, leg.serviceDate, rows);
      const moved = slots.map((s) =>
        s.legId === legId ? { ...s, gateId: gate.id } : s,
      );
      const problems = gateIssues(gates, moved).filter(
        (i) => i.legId === legId || i.otherLegId === legId,
      );
      if (problems.length > 0) {
        throw new ConflictException({
          status: 409,
          title: 'Gate not free',
          detail: problems.map((p) => p.message).join(' '),
        });
      }
      gateId = gate.id;
    }
    await this.legs.setGates(
      [{ legId, gateId, ...(version !== undefined && { version }) }],
      actorId,
      'Changed by controller',
    );
    return (await this.views([await this.legs.opsLeg(legId)]))[0];
  }

  // ─── Disruptions (read by the disruption engine) ────────────────────

  /**
   * Records root-cause disruptions and raises them (`disruption.raised`), so the disruption
   * engine builds a recovery plan. Disruptions raised together share an incident and one plan.
   */
  async raise(rows: NewDisruption[], incidentId?: string): Promise<string[]> {
    const ids = await recordDisruptions(this.prisma, rows, {
      at: this.clock.now(),
      raise: true,
      ...(incidentId && { incidentId }),
    });
    // Crew re-checks (leg.delayed) and recovery planning (disruption.raised) start now.
    this.relay.nudge();
    return ids;
  }

  /** Disruptions by id, or every disruption of an incident, oldest first. */
  disruptions(where: {
    ids?: string[];
    incidentId?: string;
    since?: Date;
  }): Promise<DisruptionRow[]> {
    return findDisruptions(this.prisma, where);
  }

  /**
   * Gate changes the given legs now need: a cancelled leg gives its gate back, and a departure
   * whose new times clash at its gate (or that has none) gets the gate auto-assignment would
   * give it. Nothing is written; the recovery plan applies the changes.
   */
  async gateProposals(legIds: string[]): Promise<
    Array<{
      legId: string;
      flightNo: string;
      airport: string;
      fromGate: string | null;
      toGate: string | null;
      toGateId: string | null;
      reason: string;
    }>
  > {
    if (legIds.length === 0) return [];
    const legs = await this.legs.opsLegs({ ids: legIds });
    const out: Awaited<ReturnType<OpsService['gateProposals']>> = [];
    for (const leg of legs.filter(
      (l) => l.status === 'CANCELLED' && l.gateId,
    )) {
      out.push({
        legId: leg.id,
        flightNo: leg.flightNo,
        airport: leg.origin,
        fromGate: leg.gate,
        toGate: null,
        toGateId: null,
        reason: 'Flight cancelled: gate released',
      });
    }
    const live = legs.filter(
      (l) =>
        l.status !== 'CANCELLED' &&
        !LEFT.has(l.status) &&
        l.status !== 'BOARDING',
    );
    const days = new Map<string, OpsLegRow[]>();
    for (const l of live) {
      const key = `${l.origin}|${l.serviceDate}`;
      days.set(key, [...(days.get(key) ?? []), l]);
    }
    for (const [key, mine] of days) {
      const [airport, date] = key.split('|') as [string, string];
      const gates = await this.legs.gates(airport);
      if (gates.length === 0) continue;
      const rows = await this.legs.opsLegs({
        fromDate: addDays(date, -1),
        toDate: date,
      });
      const { slots } = this.slotsAt(airport, date, rows);
      const ids = new Set(mine.map((l) => l.id));
      const issues = gateIssues(gates, slots).filter(
        (i) => ids.has(i.legId) || (i.otherLegId && ids.has(i.otherLegId)),
      );
      const needy = new Set(
        mine
          .filter(
            (l) =>
              !l.gateId ||
              issues.some((i) => i.legId === l.id || i.otherLegId === l.id),
          )
          .map((l) => l.id),
      );
      if (needy.size === 0) continue;
      // Re-allocate with the needy legs taken off their gates, everything else kept.
      const plan = allocateGates(
        gates,
        slots.map((s) => (needy.has(s.legId) ? { ...s, gateId: null } : s)),
      );
      for (const l of mine.filter((m) => needy.has(m.id))) {
        const toId = plan.changes.get(l.id) ?? null;
        if (toId === l.gateId) continue;
        const to = gates.find((g) => g.id === toId) ?? null;
        if (!to && !l.gateId) continue;
        const issue = issues.find(
          (i) => i.legId === l.id || i.otherLegId === l.id,
        );
        out.push({
          legId: l.id,
          flightNo: l.flightNo,
          airport,
          fromGate: l.gate,
          toGate: to?.code ?? null,
          toGateId: to?.id ?? null,
          reason: to
            ? issue
              ? `New times clash at ${l.gate ?? 'the gate'}: ${issue.message}`
              : 'Needs a gate for its new departure time'
            : 'No gate free for the new time: remote stand',
        });
      }
    }
    return out;
  }

  // ─── Gates ──────────────────────────────────────────────────────────

  /** Departure slots at an airport on a date (with the gates there). */
  private slotsAt(
    airport: string,
    date: string,
    rows: OpsLegRow[],
  ): { slots: GateSlot[]; departures: OpsLegRow[] } {
    const departures = rows.filter(
      (r) =>
        r.origin === airport &&
        r.serviceDate === date &&
        r.status !== 'CANCELLED',
    );
    const arrivals = rows
      .filter((r) => r.destination === airport && r.status !== 'CANCELLED')
      .map((r) => ({ tail: r.tail, arrival: r.ata ?? r.eta ?? r.sta }));
    const slots = gateSlots(
      departures.map((d) => ({
        id: d.id,
        flightNo: d.flightNo,
        aircraftType: d.aircraftType,
        tail: d.tail,
        departure: d.atd ?? d.etd ?? d.std,
        gateId: d.gateId,
        locked: d.status === 'BOARDING' || LEFT.has(d.status),
      })),
      arrivals,
    );
    return { slots, departures };
  }

  async gatePlan(airport: string, date: string): Promise<GatePlanView> {
    const gates = await this.legs.gates(airport);
    const rows = await this.legs.opsLegs({
      fromDate: addDays(date, -1),
      toDate: date,
    });
    const { slots, departures } = this.slotsAt(airport, date, rows);
    const byId = new Map(departures.map((d) => [d.id, d]));
    const view = (s: GateSlot): GateSlotView => {
      const d = byId.get(s.legId);
      return {
        legId: s.legId,
        flightNo: s.flightNo,
        destination: d?.destination ?? '',
        tail: d?.tail ?? null,
        aircraftType: s.aircraftType,
        status: d?.status ?? 'SCHEDULED',
        from: s.from.toISOString(),
        to: s.to.toISOString(),
      };
    };
    const tz = rows.find((r) => r.origin === airport)?.originTimeZone ?? HUB_TZ;
    return {
      airport,
      date,
      timeZone: tz,
      gates: gates.map((g: GateRow) => ({
        code: g.code,
        size: g.size,
        isActive: g.isActive,
        slots: slots.filter((s) => s.gateId === g.id).map(view),
      })),
      unassigned: slots.filter((s) => !s.gateId).map(view),
      issues: gateIssues(gates, slots),
    };
  }

  /** Runs gate allocation for a date at one airport, or every airport with gates. */
  async autoAssignGates(
    date: string,
    airport: string | undefined,
    actorId: string | null,
  ): Promise<GateAutoAssignResult[]> {
    const all = await this.legs.gates();
    const airports = airport
      ? [airport]
      : [...new Set(all.map((g) => g.airport))];
    const rows = await this.legs.opsLegs({
      fromDate: addDays(date, -1),
      toDate: date,
    });
    const results: GateAutoAssignResult[] = [];
    for (const a of airports) {
      const gates = all.filter((g) => g.airport === a);
      if (gates.length === 0) continue;
      const { slots } = this.slotsAt(a, date, rows);
      const plan = allocateGates(gates, slots);
      const changed = await this.legs.setGates(
        [...plan.changes].map(([legId, gateId]) => ({ legId, gateId })),
        actorId,
        actorId ? 'Auto-assign by controller' : 'Auto-assign',
      );
      results.push({ airport: a, date, changed, unassigned: plan.unassigned });
    }
    return results;
  }

  // ─── Turnarounds and knock-on delays ────────────────────────────────

  async turnarounds(
    date: string,
    airport?: string,
  ): Promise<TurnaroundBoardView> {
    const rows = await this.legs.opsLegs({ fromDate: date, toDate: date });
    const stored = await this.prisma.turnaroundTask.findMany({
      where: { legId: { in: rows.map((r) => r.id) } },
    });
    const actuals: StoredActuals = new Map(
      stored.map((t) => [
        `${t.legId}:${t.task}`,
        { actualStart: t.actualStart, actualEnd: t.actualEnd },
      ]),
    );
    let aircraft: AircraftDayView[] = aircraftDays(rows, actuals);
    if (airport) {
      aircraft = aircraft.filter((a) =>
        a.legs.some((l) => l.origin === airport || l.destination === airport),
      );
    }
    const times = rows.flatMap((r) => [r.std, r.ata ?? r.eta ?? r.sta]);
    const min = times.reduce(
      (a, b) => (b < a ? b : a),
      times[0] ?? this.clock.now(),
    );
    const max = times.reduce(
      (a, b) => (b > a ? b : a),
      times[0] ?? this.clock.now(),
    );
    return { date, from: min.toISOString(), to: max.toISOString(), aircraft };
  }

  /** The turn before one departure (for the leg drawer). */
  async turnaroundOf(legId: string) {
    const leg = await this.legs.opsLeg(legId);
    const board = await this.turnarounds(leg.serviceDate);
    const turn = board.aircraft
      .flatMap((a) => a.turnarounds)
      .find((t) => t.outbound.legId === legId);
    if (!turn) {
      throw new NotFoundException({
        status: 404,
        title: 'No turnaround',
        detail: `${leg.flightNo} has no aircraft assigned yet.`,
      });
    }
    return turn;
  }

  /**
   * Knock-on delays down each tail's rotation: a late inbound pushes the next departure to
   * arrival + minimum turnaround. Records a detected disruption per knocked-on flight.
   */
  async propagate(tails: string[]): Promise<number> {
    const now = this.clock.now().getTime();
    let total = 0;
    for (const tail of tails) {
      const rows = await this.legs.opsLegs({
        tails: [tail],
        stdFrom: new Date(now - 12 * HOUR),
        stdTo: new Date(now + 36 * HOUR),
      });
      const first = rows[0];
      if (!first) continue;
      const knockOns = propagateDelays(rows, first.minTurnaroundMin);
      const changed = await this.legs.setEstimates(
        knockOns.map((k) => ({
          legId: k.legId,
          etd: k.etd,
          eta: k.eta,
          cause: `Late inbound ${k.inboundFlightNo}`,
        })),
        null,
      );
      const byId = new Map(knockOns.map((k) => [k.legId, k]));
      // Logged, not raised: the root disruption's plan covers its knock-ons.
      await recordDisruptions(
        this.prisma,
        changed.map((legId) => ({
          legId,
          type: 'DELAY' as const,
          minutes: byId.get(legId)?.minutes ?? 0,
          cause:
            `Late inbound ${byId.get(legId)?.inboundFlightNo ?? ''}`.trim(),
          source: 'DETECTED' as const,
        })),
        { at: this.clock.now(), raise: false },
      );
      total += changed.length;
    }
    return total;
  }

  // ─── Live positions ─────────────────────────────────────────────────

  /** SkyOps flights that can be in the air now, for the map. */
  async mapLegs(): Promise<MapLeg[]> {
    const now = this.clock.now().getTime();
    const rows = await this.legs.opsLegs({
      stdFrom: new Date(now - 20 * HOUR),
      stdTo: new Date(now + HOUR),
      statuses: ['DEPARTED', 'AIRBORNE', 'DIVERTED', 'LANDED'],
    });
    return rows.map((r) => ({
      id: r.id,
      flightNo: r.flightNo,
      tail: r.tail,
      status: r.status,
      origin: { lat: r.originLat, lon: r.originLon },
      destination: { lat: r.destinationLat, lon: r.destinationLon },
      std: r.std,
      sta: r.sta,
      etd: r.etd,
      eta: r.eta,
      atd: r.atd,
    }));
  }

  /**
   * Delay detection from real positions matched to SkyOps flights: a new arrival estimate when
   * the aircraft cannot make its current one, then knock-on delays down its rotation.
   */
  async detectDelays(
    positions: PositionView[],
    legs: MapLeg[],
  ): Promise<number> {
    const now = this.clock.now();
    const byId = new Map(legs.map((l) => [l.id, l]));
    let detected = 0;
    for (const p of positions) {
      if (p.source === 'simulated' || !p.legId) continue;
      const leg = byId.get(p.legId);
      if (!leg) continue;
      const eta = detectArrivalDelay(leg, p, now);
      if (!eta) continue;
      const minutes = Math.round((eta.getTime() - leg.sta.getTime()) / 60_000);
      const cause = `Live position: arrival estimated ${minutes} min late`;
      if (!(await this.legs.setArrivalEstimate(leg.id, eta, cause))) continue;
      detected += 1;
      if (leg.tail) await this.propagate([leg.tail]);
      await this.raise([
        { legId: leg.id, type: 'DELAY', minutes, cause, source: 'DETECTED' },
      ]);
    }
    return detected;
  }

  /** Keeps two hours of real positions (spec: cap position history). */
  async storePositions(positions: PositionView[]): Promise<void> {
    const real = positions.filter((p) => p.source === 'opensky');
    if (real.length > 0) {
      await this.prisma.position.createMany({
        data: real.map((p) => ({
          icao24: p.icao24,
          callsign: p.callsign,
          latitude: p.lat,
          longitude: p.lon,
          altitudeM: p.altitudeM,
          speedMs: p.speedMs,
          heading: p.heading,
          onGround: p.onGround,
          observedAt: new Date(p.observedAt),
        })),
      });
    }
  }

  /** Deletes positions observed more than two hours before `now` (wall time, as OpenSky stamps them). */
  async prunePositions(wallNow: Date): Promise<number> {
    const { count } = await this.prisma.position.deleteMany({
      where: { observedAt: { lt: new Date(wallNow.getTime() - 2 * HOUR) } },
    });
    return count;
  }

  // ─── The ops clock ──────────────────────────────────────────────────

  /**
   * Moves flights along their lifecycle as business time passes and records turnaround task
   * actuals. Cheap and idempotent; runs at most every few seconds however many callers ask.
   */
  tick(force = false): Promise<void> {
    const wall = performance.now();
    if (!force && wall - this.lastTick < TICK_EVERY_MS)
      return this.ticking ?? Promise.resolve();
    this.ticking ??= this.runTick().finally(() => {
      this.lastTick = performance.now();
      this.ticking = null;
    });
    return this.ticking;
  }

  private async runTick(): Promise<void> {
    const now = this.clock.now();
    const rows = await this.legs.opsLegs({
      stdFrom: new Date(now.getTime() - 36 * HOUR),
      stdTo: new Date(now.getTime() + HOUR),
      statuses: [
        'SCHEDULED',
        'DELAYED',
        'BOARDING',
        'DEPARTED',
        'AIRBORNE',
        'DIVERTED',
        'LANDED',
      ],
    });
    let moved = 0;
    for (const leg of rows) {
      for (const step of dueSteps(leg, now)) {
        try {
          await this.legs.changeStatus({
            legId: leg.id,
            to: step.to,
            actorId: null,
            source: 'AUTO',
            happenedAt: step.at,
          });
          moved += 1;
        } catch (error) {
          // Someone changed it meanwhile; the next tick picks it up.
          this.logger.debug(
            `Ops clock skipped ${leg.flightNo}: ${String(error)}`,
          );
          break;
        }
      }
    }
    await this.recordTurnarounds(now);
    if (moved > 0) this.logger.log(`Ops clock moved ${moved} flight steps`);
  }

  /** Stores planned turnaround tasks near now and stamps actual starts and ends as time passes. */
  private async recordTurnarounds(now: Date): Promise<void> {
    const rows = await this.legs.opsLegs({
      stdFrom: new Date(now.getTime() - 3 * HOUR),
      stdTo: new Date(now.getTime() + 3 * HOUR),
    });
    const tails = [
      ...new Set(
        rows.map((r) => r.tail).filter((t): t is string => t !== null),
      ),
    ];
    if (tails.length === 0) return;
    const legs = await this.legs.opsLegs({
      tails,
      stdFrom: new Date(now.getTime() - 9 * HOUR),
      stdTo: new Date(now.getTime() + 3 * HOUR),
    });
    const near = new Set(rows.map((r) => r.id));
    const due = tails.flatMap((tail) => {
      const mine = legs.filter((l) => l.tail === tail);
      return dueActuals(mine, mine[0]?.minTurnaroundMin ?? 45, now).filter(
        (d) => near.has(d.legId),
      );
    });
    if (due.length === 0) return;
    await this.prisma.turnaroundTask.createMany({
      data: due.map((d) => ({
        legId: d.legId,
        task: d.task,
        plannedStart: d.plannedStart,
        plannedEnd: d.plannedEnd,
      })),
      skipDuplicates: true,
    });
    const stored = await this.prisma.turnaroundTask.findMany({
      where: { legId: { in: [...new Set(due.map((d) => d.legId))] } },
    });
    const byKey = new Map(stored.map((s) => [`${s.legId}:${s.task}`, s]));
    for (const d of due) {
      const s = byKey.get(`${d.legId}:${d.task}`);
      if (!s) continue;
      const data = {
        ...(d.started && !s.actualStart && { actualStart: d.start }),
        ...(d.ended && !s.actualEnd && { actualEnd: d.end }),
      };
      if (Object.keys(data).length > 0) {
        await this.prisma.turnaroundTask.update({ where: { id: s.id }, data });
      }
    }
  }
}
