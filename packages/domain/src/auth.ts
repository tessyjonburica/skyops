import { z } from 'zod';
import { Role } from './roles.js';

/** Email, trimmed and lower-cased so sign-in is case-insensitive. */
export const Email = z.string().trim().toLowerCase().pipe(z.email('A valid email address'));

export const Password = z
  .string()
  .min(10, 'At least 10 characters')
  .max(200, 'At most 200 characters');

/** POST /api/v1/auth/register: passengers sign themselves up; staff accounts are seeded. */
export const RegisterRequest = z.object({
  email: Email,
  password: Password,
  displayName: z.string().trim().min(1).max(80),
});
export type RegisterRequest = z.infer<typeof RegisterRequest>;

export const LoginRequest = z.object({
  email: Email,
  password: z.string().min(1, 'Enter your password'),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/** POST /api/v1/auth/password. Demo accounts are refused, so the shared logins keep working. */
export const ChangePasswordRequest = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: Password,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

export const RefreshRequest = z.object({ refreshToken: z.string().min(1) });
export type RefreshRequest = z.infer<typeof RefreshRequest>;

/** Who is signed in, as the API and the web app see it. */
export const AuthUser = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  role: Role,
  isDemo: z.boolean(),
});
export type AuthUser = z.infer<typeof AuthUser>;

export const AuthSession = z.object({
  user: AuthUser,
  accessToken: z.string(),
  /** Seconds until the access token expires. */
  expiresIn: z.number().int().positive(),
  refreshToken: z.string(),
});
export type AuthSession = z.infer<typeof AuthSession>;

/** Shared password of the public demo accounts, shown on the sign-in page. */
export const DEMO_PASSWORD = 'skyops-demo-2027';

/** One demo login per role, seeded and restored by the demo reset. */
export const DEMO_ACCOUNTS: ReadonlyArray<{
  email: string;
  displayName: string;
  role: Role;
}> = [
  { email: 'passenger@demo.skyops.test', displayName: 'Ada Passenger', role: 'PASSENGER' },
  { email: 'agent@demo.skyops.test', displayName: 'Tunde Agent', role: 'AGENT' },
  { email: 'scheduler@demo.skyops.test', displayName: 'Ngozi Scheduler', role: 'CREW_SCHEDULER' },
  { email: 'ops@demo.skyops.test', displayName: 'Emeka Controller', role: 'OPS_CONTROLLER' },
  { email: 'admin@demo.skyops.test', displayName: 'Bisi Admin', role: 'ADMIN' },
];
