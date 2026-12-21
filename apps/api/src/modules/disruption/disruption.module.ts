import { Module } from '@nestjs/common';
import { CrewModule } from '../crew/index.js';
import { OpsModule } from '../ops/index.js';
import { ReservationsModule } from '../reservations/index.js';
import { ScheduleModule } from '../schedule/index.js';
import { BadDayService } from './bad-day.service.js';
import { DisruptionController } from './disruption.controller.js';
import { RecoveryService } from './recovery.service.js';

/**
 * Disruption engine (Phase 4): a raised disruption gets a recovery plan from three checks run in
 * parallel (crew legality and replacements, passenger rebooking, gates); a controller reviews,
 * edits and applies it in one transaction, and can roll it back. Rebooked passengers get offers.
 *
 * Boundary rule: this module owns its own table (recovery plans) and never reads another
 * module's tables. Disruptions and gates come from ops, legs from schedule, rosters from crew,
 * bookings and offers from reservations; their services take the plan's transaction.
 */
@Module({
  imports: [ScheduleModule, ReservationsModule, CrewModule, OpsModule],
  controllers: [DisruptionController],
  providers: [RecoveryService, BadDayService],
  exports: [RecoveryService],
})
export class DisruptionModule {}
