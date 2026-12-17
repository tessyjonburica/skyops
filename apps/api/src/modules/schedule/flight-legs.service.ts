import { Inject, Injectable } from '@nestjs/common';
import type { Clock } from '@skyops/domain';
import { CLOCK } from '../../clock/clock.token.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  findFlightLegs,
  generateFlightLegs,
  type LegQuery,
  type LegSummary,
} from './flight-legs.js';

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
}
