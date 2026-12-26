import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  addDays,
  changeableOnline,
  FareClass,
  localTime,
  type BookingHistoryEntry,
  type CancelRequest,
  type CancelResult,
  type ChangeOption,
  type ChangeOptionsQuery,
  type ChangeRequest,
  type ChangeResult,
  type Clock,
  type RefundQuote,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { auditHistory } from '../../platform/index.js';
import { FlightLegsService, type LegSummary } from '../../schedule/index.js';
import {
  bookingNotFound,
  BookingsService,
} from '../bookings/bookings.service.js';
import { findBookingRow } from '../bookings/booking-view.js';
import { bucketAvailability } from '../fares/fare-buckets.js';
import { cheapestBucket, SEARCH_RULES } from '../search/itineraries.js';
import {
  cancelBooking,
  changeFlight,
  ManageRejected,
  priceChange,
  quoteCancellation,
  segmentsToChange,
  type ManageFailure,
} from './manage-store.js';

/** How many days either side of the booked date we offer as alternatives. */
const CHANGE_WINDOW_DAYS = 3;

@Injectable()
export class ManageBookingService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
  ) {}

  /** The booking's status history, oldest first, from the audit log. */
  async history(
    locator: string,
    lastName: string,
  ): Promise<BookingHistoryEntry[]> {
    await this.bookings.lookup(locator, lastName);
    const row = await findBookingRow(this.prisma, locator);
    if (!row) throw bookingNotFound();
    const entries = await auditHistory(this.prisma, 'Booking', row.id);
    return entries.map((e) => ({ action: e.action, at: e.at.toISOString() }));
  }

  async cancelQuote(locator: string, lastName: string): Promise<RefundQuote> {
    await this.bookings.lookup(locator, lastName);
    return this.run(async () =>
      quoteCancellation(this.prisma, {
        locator,
        legs: await this.bookingLegs(locator),
        now: this.clock.now(),
      }),
    );
  }

  async cancel(
    locator: string,
    request: CancelRequest,
    actorId: string | null,
  ): Promise<CancelResult> {
    await this.bookings.lookup(locator, request.lastName);
    const legs = await this.bookingLegs(locator);
    const refund = await this.run(() =>
      cancelBooking(this.prisma, {
        locator,
        legs,
        now: this.clock.now(),
        actorId,
        expectedRefundMinor: request.expectedRefundMinor,
      }),
    );
    return { booking: await this.bookings.view(locator), refund };
  }

  /** Other flights on the same route within a few days, each priced with the fare rules. */
  async changeOptions(
    locator: string,
    query: ChangeOptionsQuery,
  ): Promise<ChangeOption[]> {
    await this.bookings.lookup(locator, query.lastName);
    const now = this.clock.now();
    const fromLeg = await this.leg(query.legId);
    const { segments, reason } = await this.run(() =>
      segmentsToChange(this.prisma, { locator, fromLeg, now }),
    );
    const seated = segments.filter((s) => s.passenger.type !== 'INF').length;
    const candidates = (
      await this.legs.find({
        pairs: [{ origin: fromLeg.origin, destination: fromLeg.destination }],
        fromDate: addDays(fromLeg.serviceDate, -CHANGE_WINDOW_DAYS),
        toDate: addDays(fromLeg.serviceDate, CHANGE_WINDOW_DAYS),
      })
    ).filter((l) => l.id !== fromLeg.id && this.onSale(l, now));
    const buckets = await bucketAvailability(
      this.prisma,
      candidates.map((l) => l.id),
    );
    return candidates.flatMap((leg) => {
      const bucket = cheapestBucket(
        buckets.filter((b) => b.legId === leg.id),
        seated,
      );
      if (!bucket) return [];
      return [
        {
          legId: leg.id,
          flightNo: leg.flightNo,
          serviceDate: leg.serviceDate,
          departureUtc: leg.std.toISOString(),
          departureLocal: localTime(leg.std, leg.originTimeZone),
          arrivalLocal: localTime(leg.sta, leg.destinationTimeZone),
          fareClass: FareClass.parse(bucket.code),
          quote: priceChange(segments, fromLeg, bucket.priceMinor, reason),
        },
      ];
    });
  }

  async change(
    locator: string,
    request: ChangeRequest,
    actorId: string | null,
  ): Promise<ChangeResult> {
    await this.bookings.lookup(locator, request.lastName);
    const now = this.clock.now();
    const [fromLeg, toLeg] = await Promise.all([
      this.leg(request.fromLegId),
      this.leg(request.toLegId),
    ]);
    if (
      toLeg.id === fromLeg.id ||
      toLeg.origin !== fromLeg.origin ||
      toLeg.destination !== fromLeg.destination
    ) {
      throw new ConflictException({
        status: 409,
        title: 'Different route',
        detail: `Pick another ${fromLeg.origin}→${fromLeg.destination} flight.`,
      });
    }
    if (!this.onSale(toLeg, now)) {
      throw new ConflictException({
        status: 409,
        title: 'Sales closed',
        detail: `${toLeg.flightNo} on ${toLeg.serviceDate} can no longer be booked online.`,
      });
    }
    const quote = await this.run(() =>
      changeFlight(this.prisma, {
        locator,
        fromLeg,
        toLeg,
        expectedDueMinor: request.expectedDueMinor,
        card: request.card,
        now,
        actorId,
      }),
    );
    return { booking: await this.bookings.view(locator), quote };
  }

  private onSale(leg: LegSummary, now: Date): boolean {
    return (
      leg.status !== 'CANCELLED' &&
      changeableOnline(now, leg.std) &&
      leg.std.getTime() - now.getTime() >=
        SEARCH_RULES.salesCutoffMinutes * 60_000
    );
  }

  private async leg(id: string): Promise<LegSummary> {
    const [leg] = await this.legs.get([id]);
    if (!leg) {
      throw new NotFoundException({
        status: 404,
        title: 'Flight not found',
        detail: `No flight leg ${id}.`,
      });
    }
    return leg;
  }

  private async bookingLegs(locator: string): Promise<LegSummary[]> {
    const row = await findBookingRow(this.prisma, locator);
    if (!row) throw bookingNotFound();
    return this.legs.get([...new Set(row.segments.map((s) => s.legId))]);
  }

  /** Runs a store call and turns its rejections into problem details. */
  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof ManageRejected) throw toProblem(error.failure);
      throw error;
    }
  }
}

function toProblem(f: ManageFailure): HttpException {
  const conflict = (title: string, detail: string, extra = {}) =>
    new ConflictException({ status: 409, title, detail, ...extra });
  switch (f.kind) {
    case 'notFound':
      return bookingNotFound();
    case 'flightNotOnBooking':
      return new NotFoundException({
        status: 404,
        title: 'Flight not on this booking',
        detail: 'Nobody on this booking is flying on that flight.',
      });
    case 'notManageable':
      return conflict(
        f.status === 'HELD' ? 'Pay first' : 'Booking closed',
        f.status === 'HELD'
          ? 'Pay for the booking before changing it, or cancel it.'
          : `This booking is ${f.status.toLowerCase().replace('_', ' ')}.`,
        { bookingStatus: f.status },
      );
    case 'tooLate':
      return conflict(
        'Too close to departure',
        `${f.flightNo} leaves within the hour or has already left. Please see an agent at the airport.`,
      );
    case 'alreadyCheckedIn':
      return conflict(
        'Already checked in',
        'Passengers on this flight are checked in. Please see an agent to change it.',
      );
    case 'connection':
      return conflict(
        'Connecting flight',
        'Connecting flights can only be changed by an agent for now.',
      );
    case 'soldOut':
      return conflict(
        'Sold out',
        'That flight has no seats left for everyone.',
      );
    case 'quoteChanged':
      return conflict(
        'Price changed',
        'The amount changed since you looked. Review the new amount.',
        { quote: f.quote },
      );
    case 'cardRequired':
      return new HttpException(
        {
          status: 402,
          title: 'Payment needed',
          detail: 'This change costs money. Add a card.',
          dueMinor: f.dueMinor,
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    case 'declined':
      return new HttpException(
        {
          status: 402,
          title: 'Payment declined',
          detail: `${f.reason} Nothing was changed.`,
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
  }
}
