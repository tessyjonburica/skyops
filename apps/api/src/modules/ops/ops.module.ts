import { Module } from '@nestjs/common';
import { CrewModule } from '../crew/index.js';
import { ReservationsModule } from '../reservations/index.js';
import { ScheduleModule } from '../schedule/index.js';
import { FeedService } from './feed/feed.service.js';
import { OpsGateway } from './feed/ops.gateway.js';
import { OpsController } from './ops.controller.js';
import { OpsService } from './ops.service.js';

/**
 * Operations control (Phase 3): day-of-operations board, flight status lifecycle and the ops
 * clock, KPIs and alerts, gate assignment with conflict detection, turnarounds and knock-on
 * delays, and the live map feed (OpenSky when watched, replay otherwise) over Socket.IO.
 *
 * Boundary rule: this module owns its own tables (disruptions, turnaround tasks, positions)
 * and never reads another module's tables. Recovery plans belong to the disruption module. Legs and gates come from schedule's
 * FlightLegsService, loads from reservations, crew legality from crew.
 */
@Module({
  imports: [ScheduleModule, ReservationsModule, CrewModule],
  controllers: [OpsController],
  providers: [OpsService, FeedService, OpsGateway],
  exports: [OpsService],
})
export class OpsModule {}
