import { type ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { DEMO_ACCOUNTS } from '@skyops/domain';

/** Sign-ins, registrations or password changes one address may try per minute. */
export const SIGN_IN_LIMIT = 10;

const demoEmails = new Set(DEMO_ACCOUNTS.map((a) => a.email));

/**
 * Limits password guessing per address. The shared demo accounts are left out: their password is
 * public, checking it is cheap, and visitors switch between them all the time.
 */
@Injectable()
export class SignInThrottle extends ThrottlerGuard {
  protected override shouldSkip(context: ExecutionContext): Promise<boolean> {
    const { path, body } = context
      .switchToHttp()
      .getRequest<{ path: string; body?: { email?: unknown } }>();
    const email = body?.email;
    return Promise.resolve(
      path.endsWith('/login') &&
        typeof email === 'string' &&
        demoEmails.has(email.trim().toLowerCase()),
    );
  }

  protected override getErrorMessage(): Promise<string> {
    return Promise.resolve(
      'Too many sign-in attempts. Wait a minute and try again.',
    );
  }
}
