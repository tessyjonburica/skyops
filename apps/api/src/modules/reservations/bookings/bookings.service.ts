import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BookingQuote,
  BookingQuoteRequest,
  BookingView,
  Clock,
  CreateBookingRequest,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { FlightLegsService, type LegSummary } from '../../schedule/index.js';
import { bucketAvailability } from '../fares/fare-buckets.js';
import { isConnection, SEARCH_RULES } from '../search/itineraries.js';
import {
  BookingRejected,
  createBooking,
  expireDueBookings,
} from './booking-store.js';
import {
  findBookingRow,
  lastNameMatches,
  toBookingView,
  type BookingRow,
} from './booking-view.js';
import { quoteTrip, SoldOutError } from './pricing.js';

/** Unknown locator and wrong last name get the same answer, so PNRs can't be enumerated. */
export const bookingNotFound = () =>
  new NotFoundException({
    status: 404,
    title: 'Booking not found',
    detail: 'Check the booking reference and the last name on the booking.',
  });

@Injectable()
export class BookingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
  ) {}

  async quote(request: BookingQuoteRequest): Promise<BookingQuote> {
    const now = this.clock.now();
    const legs = await this.bookableLegs(request.legIds, now);
    try {
      return quoteTrip(
        legs,
        await bucketAvailability(this.prisma, request.legIds),
        request.party,
      );
    } catch (error) {
      if (error instanceof SoldOutError) {
        throw new ConflictException({
          status: 409,
          title: 'Sold out',
          detail: `${error.leg.flightNo} has no fare left for the whole party.`,
        });
      }
      throw error;
    }
  }

  async create(
    request: CreateBookingRequest,
    userId: string | null,
  ): Promise<BookingView> {
    const now = this.clock.now();
    const legs = await this.bookableLegs(request.legIds, now);
    await expireDueBookings(this.prisma, now);
    try {
      const { locator } = await createBooking(this.prisma, request, {
        now,
        userId,
        connects: legs.map((leg, i) => {
          const next = legs[i + 1];
          return next !== undefined && isConnection(leg, next);
        }),
      });
      return this.view(locator);
    } catch (error) {
      if (!(error instanceof BookingRejected)) throw error;
      const f = error.failure;
      throw new ConflictException(
        f.kind === 'hold'
          ? {
              status: 409,
              title: 'Seat hold expired',
              detail: f.detail,
              legId: f.legId,
            }
          : f.kind === 'soldOut'
            ? {
                status: 409,
                title: 'Sold out',
                detail:
                  'The last seats at any fare on this flight have just gone.',
                legId: f.legId,
              }
            : {
                status: 409,
                title: 'Fare changed',
                detail:
                  'The fare went up while you were booking. Review the new total.',
                totalMinor: f.totalMinor,
              },
      );
    }
  }

  /** Expires every unpaid booking past its payment window (background tidy-up). */
  expireDue(): Promise<number> {
    return expireDueBookings(this.prisma, this.clock.now());
  }

  /** Public lookup by locator and last name. */
  async lookup(locator: string, lastName: string): Promise<BookingView> {
    const row = await this.findRow(locator);
    if (!row || !lastNameMatches(row, lastName)) throw bookingNotFound();
    return this.toView(row);
  }

  /** For staff and the booking's own flows: no last-name check. */
  async view(locator: string): Promise<BookingView> {
    const row = await this.findRow(locator);
    if (!row) throw bookingNotFound();
    return this.toView(row);
  }

  /** Finds a booking, first expiring it if its payment window has passed. */
  private async findRow(locator: string): Promise<BookingRow | null> {
    await expireDueBookings(this.prisma, this.clock.now(), { locator });
    return findBookingRow(this.prisma, locator);
  }

  private async toView(row: BookingRow): Promise<BookingView> {
    const legs = await this.legs.get([
      ...new Set(row.segments.map((s) => s.legId)),
    ]);
    return toBookingView(row, legs, this.clock.now());
  }

  /** The legs in the given order; every one must exist and still be on sale. */
  private async bookableLegs(
    legIds: string[],
    now: Date,
  ): Promise<LegSummary[]> {
    const found = new Map((await this.legs.get(legIds)).map((l) => [l.id, l]));
    const legs = legIds.map((id) => {
      const leg = found.get(id);
      if (!leg) {
        throw new NotFoundException({
          status: 404,
          title: 'Flight not found',
          detail: `No flight leg ${id}.`,
        });
      }
      const open =
        leg.status !== 'CANCELLED' &&
        leg.std.getTime() - now.getTime() >=
          SEARCH_RULES.salesCutoffMinutes * 60_000;
      if (!open) {
        throw new ConflictException({
          status: 409,
          title: 'Sales closed',
          detail: `${leg.flightNo} on ${leg.serviceDate} can no longer be booked online.`,
          legId: id,
        });
      }
      return leg;
    });
    for (const [i, leg] of legs.entries()) {
      const before = legs[i - 1];
      if (before && leg.std < before.sta) {
        throw new ConflictException({
          status: 409,
          title: 'Flights overlap',
          detail: `${leg.flightNo} leaves before ${before.flightNo} arrives. Pick a later flight.`,
          legId: leg.id,
        });
      }
    }
    return legs;
  }
}
