import { Module } from '@nestjs/common';

/**
 * Disruption engine: crew, passenger and gate checks, recovery plans, approval, apply, rollback, rebooking offers (Phase 4).
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({})
export class DisruptionModule {}
