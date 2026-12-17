import { Module } from '@nestjs/common';

/**
 * Operations control: OpenSky poller, live map feed, leg status, gate assignment, turnarounds, delay detection, KPIs (Phase 3).
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({})
export class OpsModule {}
