import { describe, expect, it } from 'vitest';
import { LoginRequest, RegisterRequest } from './auth.js';

describe('auth requests', () => {
  it('lower-cases and trims emails', () => {
    expect(LoginRequest.parse({ email: ' Ada@Example.COM ', password: 'x' }).email).toBe(
      'ada@example.com',
    );
  });

  it('needs a 10-character password to register', () => {
    const base = { email: 'ada@example.com', displayName: 'Ada' };
    expect(RegisterRequest.safeParse({ ...base, password: 'short' }).success).toBe(false);
    expect(RegisterRequest.safeParse({ ...base, password: 'long-enough-1' }).success).toBe(true);
  });
});
