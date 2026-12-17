import { Module } from '@nestjs/common';

/**
 * Platform: users and auth (JWT + roles), audit log, outbox publisher, notifications, demo reset (Phase 1).
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({})
export class PlatformModule {}
