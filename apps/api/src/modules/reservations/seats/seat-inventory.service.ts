import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import { FlightLegsService, type LegSummary } from '../../schedule/index.js';
import { openSeatInventory } from './seat-inventory.js';

/** Reservations' public service for seat inventory. */
@Injectable()
export class SeatInventoryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
  ) {}

  /** Creates seat rows for any of these legs that have none yet. */
  async open(legs: LegSummary[]) {
    const cabins = await this.legs.cabins(legs.map((l) => l.aircraftType));
    return openSeatInventory(this.prisma, legs, cabins);
  }
}
