import { Module } from '@nestjs/common';
import { LegalityController } from './legality.controller.js';

/**
 * Crew: crew members, pairings, rosters, rule sets and the legality engine (Phase 2).
 * The engine itself lives in @skyops/legality and has no framework code.
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({
  controllers: [LegalityController],
})
export class CrewModule {}
