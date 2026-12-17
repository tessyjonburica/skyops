import { Module } from '@nestjs/common';
import { FlightLegsService } from './flight-legs.service.js';

/**
 * Schedule: airports, gates, aircraft types, fleet, routes, schedule entries and daily flight-leg generation (Phase 1).
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({
  providers: [FlightLegsService],
  exports: [FlightLegsService],
})
export class ScheduleModule {}
