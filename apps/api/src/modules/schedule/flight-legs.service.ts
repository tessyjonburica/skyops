import { Inject, Injectable } from '@nestjs/common';
import type { Clock } from '@skyops/domain';
import { CLOCK } from '../../clock/clock.token.js';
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
