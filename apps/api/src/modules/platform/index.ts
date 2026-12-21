// Public API of the platform module. Other modules import only from here.
export { PlatformModule } from './platform.module.js';
export {
  Auth,
  AuthGuard,
  CurrentUser,
  OptionalAuth,
} from './auth/auth.guard.js';
export { TokenService, type AccessClaims } from './auth/tokens.js';
export { hashPassword } from './auth/passwords.js';
export {
  auditHistory,
  enqueueEvent,
  notify,
  recordAudit,
  type AuditEntry,
  type Tx,
} from './events/audit-outbox.js';
export { OutboxRelay, type OutboxMessage } from './events/outbox-relay.js';
export { seedDemoUsers, wipePlatform } from './demo/demo-users.js';
export { displayNames, userIdByEmail } from './notifications/user-directory.js';
