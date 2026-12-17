import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  SEAT_HOLD_MINUTES,
  type Clock,
  type SeatHold,
  type SeatHoldRequest,
  type SeatMap,
  type SeatMapRow,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { FlightLegsService, type LegSummary } from '../../schedule/index.js';
import { expireDueBookings } from '../bookings/booking-store.js';
import { SEARCH_RULES } from '../search/itineraries.js';
import {
  holdSeats,
  readSeats,
  releaseExpiredHolds,
  releaseHold,
} from './seat-inventory.js';
import { layoutColumns, splitSeat } from './seat-layout.js';

/** Seat maps and 10-minute seat holds. */
@Injectable()
export class SeatMapService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
  ) {}

  async seatMap(legId: string, holdId?: string): Promise<SeatMap> {
    const now = this.clock.now();
    const leg = await this.leg(legId);
    const [cabin] = await this.legs.cabins([leg.aircraftType]);
    if (!cabin) throw new Error(`No cabin layout for ${leg.aircraftType}`);
    const seats = await readSeats(this.prisma, legId, now);
    if (seats.length === 0) {
      throw new NotFoundException({
        status: 404,
        title: 'No seat map yet',
        detail: `Seats for ${leg.flightNo} on ${leg.serviceDate} are not on sale yet.`,
      });
    }
    const bySeat = new Map(seats.map((s) => [s.seatNo, s]));
    const columns = layoutColumns(cabin.layout);
    const exit = new Set(cabin.layout.exitRows);
    const legroom = new Set(cabin.layout.extraLegroomRows);
    const rows: SeatMapRow[] = [];
    for (let row = 1; row <= cabin.layout.rows; row++) {
      rows.push({
        row,
        exit: exit.has(row),
        extraLegroom: legroom.has(row),
        seats: columns.map((letter) => {
          if (!letter) return null;
          const s = bySeat.get(`${row}${letter}`);
          if (!s) return null;
          return {
            seatNo: s.seatNo,
            status: s.status,
            mine: !!holdId && s.status === 'HELD' && s.holdId === holdId,
          };
        }),
      });
    }
    const mine = seats.filter((s) => holdId && s.holdId === holdId);
    const salesOpen = this.salesOpen(leg, now);
    return {
      legId: leg.id,
      flightNo: leg.flightNo,
      serviceDate: leg.serviceDate,
      origin: leg.origin,
      destination: leg.destination,
      departureUtc: leg.std.toISOString(),
      aircraftType: leg.aircraftType,
      columns,
      rows,
      available: salesOpen
        ? seats.filter((s) => s.status === 'OPEN').length
        : 0,
      hold:
        holdId && mine.length > 0 && mine[0]?.heldUntil
          ? {
              holdId,
              legId: leg.id,
              seats: mine.map((s) => s.seatNo).sort(bySeatOrder),
              heldUntil: mine[0].heldUntil.toISOString(),
            }
          : null,
    };
  }

  async hold(legId: string, request: SeatHoldRequest): Promise<SeatHold> {
    const now = this.clock.now();
    const leg = await this.leg(legId);
    if (!this.salesOpen(leg, now)) {
      throw new ConflictException({
        status: 409,
        title: 'Sales closed',
        detail: `${leg.flightNo} on ${leg.serviceDate} can no longer be booked online.`,
        unavailable: request.seats,
      });
    }
    // Unpaid bookings past their window give their seats back before we look for free ones.
    await expireDueBookings(this.prisma, now);
    const holdId = request.holdId ?? randomUUID();
    const heldUntil = new Date(now.getTime() + SEAT_HOLD_MINUTES * 60_000);
    const outcome = await holdSeats(this.prisma, {
      legId,
      holdId,
      seats: request.seats,
      now,
      heldUntil,
    });
    if (!outcome.ok) {
      throw new ConflictException({
        status: 409,
        title: 'Seat no longer available',
        detail: `Someone else has ${outcome.unavailable.join(', ')}. Pick another seat.`,
        unavailable: outcome.unavailable,
      });
    }
    return {
      holdId,
      legId,
      seats: [...outcome.seats].sort(bySeatOrder),
      heldUntil: outcome.heldUntil.toISOString(),
    };
  }

  /** Gives the seats back. Idempotent: releasing nothing is fine. */
  async release(legId: string, holdId: string): Promise<{ released: number }> {
    await this.leg(legId);
    return { released: await releaseHold(this.prisma, legId, holdId) };
  }

  /** Tidies expired holds on every leg (reads already treat them as open). */
  releaseExpired(): Promise<number> {
    return releaseExpiredHolds(this.prisma, this.clock.now());
  }

  private async leg(legId: string): Promise<LegSummary> {
    const [leg] = await this.legs.get([legId]);
    if (!leg) {
      throw new NotFoundException({
        status: 404,
        title: 'Flight not found',
        detail: `No flight leg ${legId}.`,
      });
    }
    return leg;
  }

  private salesOpen(leg: LegSummary, now: Date): boolean {
    return (
      leg.status !== 'CANCELLED' &&
      leg.std.getTime() - now.getTime() >=
        SEARCH_RULES.salesCutoffMinutes * 60_000
    );
  }
}

function bySeatOrder(a: string, b: string): number {
  const [ra, la] = splitSeat(a);
  const [rb, lb] = splitSeat(b);
  return ra - rb || la.localeCompare(lb);
}
