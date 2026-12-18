import { Module } from '@nestjs/common';
import { ScheduleModule } from '../schedule/index.js';
import { LegDelayController } from './legs/leg-delay.controller.js';

/**
 * Operations control: OpenSky poller, live map feed, leg status, gate assignment, turnarounds, delay detection, KPIs (Phase 3).
 * Phase 2 adds the first action, delaying a flight, so crew legality can react to it.
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({
  imports: [ScheduleModule],
  controllers: [LegDelayController],
})
export class OpsModule {}
