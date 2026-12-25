import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  BookingView,
  Clock,
  PayRequest,
  PaymentResult,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import {
  bookingNotFound,
  BookingsService,
} from '../bookings/bookings.service.js';
import { payBooking, type PaymentRow } from './payment-store.js';

export interface PayResponse {
  payment: PaymentResult;
  booking: BookingView;
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BookingsService) private readonly bookings: BookingsService,
  ) {}

  async pay(
    locator: string,
    key: string,
    request: PayRequest,
    actorId: string | null,
  ): Promise<PayResponse> {
    // Same rules as lookup: the last name must match, and an expired booking expires first.
    const booking = await this.bookings.lookup(locator, request.lastName);
    // Never take money for a flight we have cancelled. The unpaid booking then expires by itself.
    const cancelled = booking.segments.find(
      (s) => s.status !== 'CANCELLED' && s.legStatus === 'CANCELLED',
    );
    if (booking.status === 'HELD' && cancelled) {
      throw new ConflictException({
        status: 409,
        title: 'Flight cancelled',
        detail: `${cancelled.flightNo} on ${cancelled.serviceDate} has been cancelled. Nothing was charged; please book another flight.`,
        legId: cancelled.legId,
      });
    }
    const outcome = await payBooking(this.prisma, {
      locator,
      key,
      card: request.card,
      now: this.clock.now(),
      actorId,
    });
    switch (outcome.kind) {
      case 'notFound':
        throw bookingNotFound();
      case 'keyReused':
        throw new UnprocessableEntityException({
          status: 422,
          title: 'Idempotency-Key already used',
          detail:
            'That key belongs to another booking. Use a new key for each payment attempt.',
        });
      case 'notPayable':
        throw new ConflictException({
          status: 409,
          title:
            outcome.status === 'EXPIRED' ? 'Booking expired' : 'Nothing to pay',
          detail:
            outcome.status === 'EXPIRED'
              ? 'The payment window closed and the seats went back on sale. Book again.'
              : `This booking is ${outcome.status.toLowerCase().replace('_', ' ')}.`,
          bookingStatus: outcome.status,
        });
      case 'declined':
        throw new HttpException(
          {
            status: 402,
            title: 'Payment declined',
            detail: `${outcome.payment.failureReason ?? 'The card was declined.'} Try another card.`,
            payment: toResult(outcome.payment, outcome.replayed),
          },
          HttpStatus.PAYMENT_REQUIRED,
        );
      case 'paid':
        return {
          payment: toResult(outcome.payment, outcome.replayed),
          booking: await this.bookings.view(locator),
        };
    }
  }
}

const toResult = (p: PaymentRow, replayed: boolean): PaymentResult => ({
  id: p.id,
  status: p.status,
  amountMinor: p.amountMinor,
  currency: p.currency as PaymentResult['currency'],
  cardLast4: p.cardLast4,
  failureReason: p.failureReason,
  replayed,
});
