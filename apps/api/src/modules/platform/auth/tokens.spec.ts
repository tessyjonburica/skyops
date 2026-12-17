import { loadEnv } from '../../../config/env.js';
import { TokenService } from './tokens.js';

const env = (access: string, refresh: string) =>
  loadEnv({
    DATABASE_URL: 'postgresql://x',
    JWT_ACCESS_SECRET: access,
    JWT_REFRESH_SECRET: refresh,
  });

describe('TokenService', () => {
  const tokens = new TokenService(
    env('access-secret-1234', 'refresh-secret-1234'),
  );
  const user = {
    id: '0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f',
    role: 'AGENT' as const,
  };

  it('round-trips an access token with the role', async () => {
    const token = await tokens.signAccess(user);
    expect(await tokens.verifyAccess(token)).toEqual({
      sub: user.id,
      role: 'AGENT',
    });
  });

  it('rejects tokens signed with another secret, and refresh tokens used as access', async () => {
    const other = new TokenService(
      env('another-secret-99', 'refresh-secret-1234'),
    );
    expect(await tokens.verifyAccess(await other.signAccess(user))).toBeNull();
    expect(
      await tokens.verifyAccess(await tokens.signRefresh(user.id)),
    ).toBeNull();
    expect(
      await tokens.verifyRefresh(await tokens.signAccess(user)),
    ).toBeNull();
    expect(await tokens.verifyRefresh(await tokens.signRefresh(user.id))).toBe(
      user.id,
    );
  });

  it('rejects garbage', async () => {
    expect(await tokens.verifyAccess('not.a.jwt')).toBeNull();
  });
});
