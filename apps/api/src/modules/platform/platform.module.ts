import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { TokenService } from './auth/tokens.js';
import { OutboxRelay } from './events/outbox-relay.js';
import { NotificationsController } from './notifications/notifications.controller.js';

/**
 * Platform: users and auth (JWT + roles), audit log, outbox publisher, notifications, demo reset (Phase 1).
 *
 * Global so any module can put `@Auth()` on a route without importing it.
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Global()
@Module({
  controllers: [AuthController, NotificationsController],
  providers: [TokenService, AuthService, AuthGuard, OutboxRelay],
  exports: [TokenService, AuthGuard, OutboxRelay],
})
export class PlatformModule {}
