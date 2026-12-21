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

  /** Seats sold per leg (load), for ops KPIs. Legs with none sold are left out. */
  async soldByLeg(legIds: string[]): Promise<Map<string, number>> {
    if (legIds.length === 0) return new Map();
    const rows = await this.prisma.seatInventory.groupBy({
      by: ['legId'],
      where: { legId: { in: legIds }, status: 'SOLD' },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.legId, r._count._all]));
  }
}
