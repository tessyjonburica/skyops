import { Module } from '@nestjs/common';
import { ScheduleModule } from '../schedule/index.js';
import { CrewController } from './http/crew.controller.js';
import { LegalityController } from './http/legality.controller.js';
import { CrewRecoveryService } from './recovery/crew-recovery.service.js';
import { RosterService } from './roster/roster.service.js';
import { SwapsService } from './swaps/swaps.service.js';

/**
 * Crew: crew members, pairings, rosters, swaps, rule sets and live legality (Phase 2).
 * The engine itself lives in @skyops/legality and has no framework code.
 *
 * Boundary rule: this module owns the crew_* tables and never reads another module's tables.
 * Leg times come from the schedule module's FlightLegsService.
 */
@Module({
  imports: [ScheduleModule],
  controllers: [CrewController, LegalityController],
  providers: [RosterService, SwapsService, CrewRecoveryService],
  exports: [RosterService, CrewRecoveryService],
})
export class CrewModule {}
