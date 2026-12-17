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
