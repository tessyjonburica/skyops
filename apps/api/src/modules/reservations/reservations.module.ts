import { Module } from '@nestjs/common';
import { ScheduleModule } from '../schedule/index.js';
import { BookingsController } from './bookings/bookings.controller.js';
import { BookingsService } from './bookings/bookings.service.js';
import { CheckInController } from './checkin/checkin.controller.js';
import { CheckInService } from './checkin/checkin.service.js';
import { ManageBookingController } from './manage/manage.controller.js';
import { ManageBookingService } from './manage/manage.service.js';
import { PaymentsController } from './payments/payments.controller.js';
import { PaymentsService } from './payments/payments.service.js';
import { FareBucketsService } from './fares/fare-buckets.service.js';
import { SeatInventoryService } from './seats/seat-inventory.service.js';
import { SeatMapController } from './seats/seat-map.controller.js';
import { SeatMapService } from './seats/seat-map.service.js';
import { FlightSearchController } from './search/flight-search.controller.js';
import { FlightSearchService } from './search/flight-search.service.js';
import { OffersController } from './recovery/offers.controller.js';
import { RecoveryBookingsService } from './recovery/recovery-bookings.service.js';

/**
 * Reservations: search, fare buckets and fare rules, seat holds, bookings (PNRs), payments, tickets, check-in, manage booking (Phase 1).
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({
  imports: [ScheduleModule],
  controllers: [
    FlightSearchController,
    SeatMapController,
    BookingsController,
    PaymentsController,
    CheckInController,
    ManageBookingController,
    OffersController,
  ],
  providers: [
    FlightSearchService,
    FareBucketsService,
    SeatInventoryService,
    SeatMapService,
    BookingsService,
    PaymentsService,
    CheckInService,
    ManageBookingService,
    RecoveryBookingsService,
  ],
  exports: [
    FareBucketsService,
    SeatInventoryService,
    SeatMapService,
    BookingsService,
    RecoveryBookingsService,
  ],
})
export class ReservationsModule {}
