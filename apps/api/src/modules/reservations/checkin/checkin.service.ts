import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  localTime,
  utcTime,
  type BoardingPass,
  type CheckInRequest,
  type CheckInResult,
  type Clock,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { FlightLegsService, type LegSummary } from '../../schedule/index.js';
import {
  bookingNotFound,
  BookingsService,
} from '../bookings/bookings.service.js';
import { findBookingRow, type BookingRow } from '../bookings/booking-view.js';
import { boardingPasses } from './boarding-passes.js';
import { checkInBooking } from './checkin-store.js';

@Injectable()
export class CheckInService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
  ) {}

  async checkIn(
    locator: string,
    request: CheckInRequest,
    actorId: string | null,
  ): Promise<CheckInResult> {
    // Last-name check (and expiry) first, with the same 404 as lookup.
    await this.bookings.lookup(locator, request.lastName);
    const { legs } = await this.load(locator);
    const outcome = await checkInBooking(this.prisma, {
      locator,
      legs,
      legId: request.legId,
      now: this.clock.now(),
      actorId,
    });
    switch (outcome.kind) {
      case 'notFound':
        throw bookingNotFound();
      case 'flightNotOnBooking':
        throw new NotFoundException({
          status: 404,
          title: 'Flight not on this booking',
          detail: 'Nobody on this booking is flying on that flight.',
        });
      case 'notCheckable':
        throw new ConflictException({
          status: 409,
          title:
            outcome.status === 'HELD'
              ? 'Pay before checking in'
              : 'Check-in not available',
          detail:
            outcome.status === 'HELD'
              ? 'This booking is not paid yet.'
              : `This booking is ${outcome.status.toLowerCase().replace('_', ' ')}.`,
          bookingStatus: outcome.status,
        });
      case 'notOpen': {
        const leg = legs.find((l) => l.flightNo === outcome.flightNo);
        const lt = leg ? localTime(outcome.opensAt, leg.originTimeZone) : '';
        throw new ConflictException({
          status: 409,
          title: 'Check-in not open yet',
          detail: `Online check-in for ${outcome.flightNo} opens 24 hours before departure, at ${lt} LT · ${utcTime(outcome.opensAt)}Z on ${outcome.opensAt.toISOString().slice(0, 10)}.`,
          opensAt: outcome.opensAt.toISOString(),
        });
      }
      case 'closed':
        throw new ConflictException({
          status: 409,
          title: 'Check-in closed',
          detail: `Online check-in for ${outcome.flightNo} closed 1 hour before departure. Please see an agent at the airport.`,
        });
      case 'done': {
        const { row, legs: fresh } = await this.load(locator);
        return {
          booking: await this.bookings.view(locator),
          passes: boardingPasses(row, fresh, outcome.legIds),
          alreadyCheckedIn: outcome.alreadyCheckedIn,
        };
      }
    }
  }

  /** Boarding passes for everyone already checked in on the booking. */
  async passes(locator: string, lastName: string): Promise<BoardingPass[]> {
    await this.bookings.lookup(locator, lastName);
    const { row, legs } = await this.load(locator);
    return boardingPasses(row, legs);
  }

  private async load(
    locator: string,
  ): Promise<{ row: BookingRow; legs: LegSummary[] }> {
    const row = await findBookingRow(this.prisma, locator);
    if (!row) throw bookingNotFound();
    const legs = await this.legs.get([
      ...new Set(row.segments.map((s) => s.legId)),
    ]);
    return { row, legs };
  }
}
