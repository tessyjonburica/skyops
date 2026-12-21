import { Inject, Injectable } from '@nestjs/common';
import type { Clock } from '@skyops/domain';
import { CLOCK } from '../../clock/clock.token.js';
import type { Tx } from '../platform/index.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  findAircraftCabins,
  findFlightLegs,
  getFlightLegs,
  generateFlightLegs,
  type LegQuery,
  type LegSummary,
} from './flight-legs.js';
import { delayLeg, type LegDelay } from './leg-delay.js';
import {
  assignHorizonTails,
  changeLegStatus,
  findOpsLegs,
  getOpsLeg,
  listFleet,
  listGates,
  setArrivalEstimate,
  setLegEstimates,
  setLegGates,
  setLegGatesIn,
  type EstimateChange,
  type GateAssignment,
  type OpsLegFilter,
  type OpsLegRow,
  type StatusChange,
} from './ops-legs.js';

/** Schedule's public service for dated flight legs. Other modules use this, never the table. */
@Injectable()
export class FlightLegsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Generates legs for the rolling horizon from the injected clock's "today". */
  generate() {
    return generateFlightLegs(this.prisma, this.clock.now());
  }

  find(query: LegQuery): Promise<LegSummary[]> {
    return findFlightLegs(this.prisma, query);
  }

  /** The legs with these ids, any status. */
  get(ids: string[]): Promise<LegSummary[]> {
    return getFlightLegs(this.prisma, ids);
  }

  /** Delays a leg (ops). Writes the audit row and a `leg.delayed` outbox event with it. */
  delay(d: Omit<LegDelay, 'at'>) {
    return delayLeg(this.prisma, { ...d, at: this.clock.now() });
  }

  // ─── Operations (Phase 3) ───────────────────────────────────────────

  /** Legs with tail, gate and version, for the ops board. */
  opsLegs(filter: OpsLegFilter): Promise<OpsLegRow[]> {
    return findOpsLegs(this.prisma, filter);
  }

  opsLeg(id: string): Promise<OpsLegRow> {
    return getOpsLeg(this.prisma, id);
  }

  gates(airport?: string) {
    return listGates(this.prisma, airport);
  }

  fleet() {
    return listFleet(this.prisma);
  }

  /** Tail rotations for legs without one, in the date range. */
  assignTails(fromDate: string, toDate: string) {
    return assignHorizonTails(this.prisma, fromDate, toDate);
  }

  /** Moves a leg through its lifecycle (time from the injected clock). */
  changeStatus(c: Omit<StatusChange, 'at'>): Promise<OpsLegRow> {
    return changeLegStatus(this.prisma, { ...c, at: this.clock.now() });
  }

  /** New estimated times on legs that have not left (knock-on delays). */
  setEstimates(
    changes: EstimateChange[],
    actorId: string | null,
  ): Promise<string[]> {
    return setLegEstimates(this.prisma, changes, actorId, this.clock.now());
  }

  /** New arrival estimate for a flight in the air (detected from its position). */
  setArrivalEstimate(legId: string, eta: Date, cause: string) {
    return setArrivalEstimate(this.prisma, legId, eta, cause, this.clock.now());
  }

  /** Sets departure gates; returns how many changed. */
  setGates(
    assignments: GateAssignment[],
    actorId: string | null,
    reason: string,
  ) {
    return setLegGates(
      this.prisma,
      assignments,
      actorId,
      this.clock.now(),
      reason,
    );
  }

  /** setGates inside the caller's transaction (a recovery plan applies in one transaction). */
  setGatesIn(
    tx: Tx,
    assignments: GateAssignment[],
    actorId: string | null,
    reason: string,
  ) {
    return setLegGatesIn(tx, assignments, actorId, this.clock.now(), reason);
  }

  /** IANA time zone of each airport, for local times (crew bases, for example). */
  async timeZones(iatas: string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.airport.findMany({
      where: { iata: { in: [...new Set(iatas)] } },
      select: { iata: true, timeZone: true },
    });
    return new Map(rows.map((a) => [a.iata, a.timeZone]));
  }

  /** Seat layouts of these aircraft types. */
  cabins(codes: string[]) {
    return findAircraftCabins(this.prisma, codes);
  }
}
