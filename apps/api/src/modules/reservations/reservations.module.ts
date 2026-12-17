import { Module } from '@nestjs/common';
import { ScheduleModule } from '../schedule/index.js';
import { FareBucketsService } from './fares/fare-buckets.service.js';
import { FlightSearchController } from './search/flight-search.controller.js';
import { FlightSearchService } from './search/flight-search.service.js';

/**
 * Reservations: search, fare buckets and fare rules, seat holds, bookings (PNRs), payments, tickets, check-in, manage booking (Phase 1).
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({
  imports: [ScheduleModule],
  controllers: [FlightSearchController],
  providers: [FlightSearchService, FareBucketsService],
  exports: [FareBucketsService],
})
export class ReservationsModule {}
