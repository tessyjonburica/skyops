import type { PrismaService } from '../../src/database/prisma.service.js';
import { loadEnv } from '../../src/config/env.js';
import { AuthService } from '../../src/modules/platform/auth/auth.service.js';
import { TokenService } from '../../src/modules/platform/index.js';
import { testPrisma } from './prisma.js';

describe('auth (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const tokens = new TokenService(loadEnv({ DATABASE_URL: 'postgresql://x' }));
  const auth = new AuthService(prisma, tokens);
  const email = 'auth-db-spec@example.test';

  beforeAll(() => prisma.user.deleteMany({ where: { email } }));
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it('registers a passenger, signs in, refreshes and reads me', async () => {
    const reg = await auth.register({
      email,
      password: 'long-enough-pw',
      displayName: 'Ada',
    });
    expect(reg.user).toMatchObject({ email, role: 'PASSENGER', isDemo: false });
    await expect(
      auth.register({ email, password: 'long-enough-pw', displayName: 'Ada' }),
    ).rejects.toMatchObject({ response: { status: 409 } });

    const login = await auth.login({ email, password: 'long-enough-pw' });
    expect(await tokens.verifyAccess(login.accessToken)).toMatchObject({
      role: 'PASSENGER',
    });
    const refreshed = await auth.refresh(login.refreshToken);
    expect(refreshed.user.id).toBe(reg.user.id);
    expect((await auth.me(reg.user.id)).displayName).toBe('Ada');
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = auth.login({ email, password: 'wrong-password' });
    const unknown = auth.login({
      email: 'nobody@example.test',
      password: 'whatever',
    });
    await expect(wrong).rejects.toMatchObject({
      response: { title: 'Wrong email or password' },
    });
    await expect(unknown).rejects.toMatchObject({
      response: { title: 'Wrong email or password' },
    });
  });

  it("changes a password, but never a demo account's", async () => {
    const { user } = await auth.login({ email, password: 'long-enough-pw' });
    await auth.changePassword(user.id, {
      currentPassword: 'long-enough-pw',
      newPassword: 'another-long-pw',
    });
    await expect(
      auth.login({ email, password: 'another-long-pw' }),
    ).resolves.toBeDefined();
    await auth.changePassword(user.id, {
      currentPassword: 'another-long-pw',
      newPassword: 'long-enough-pw',
    });

    const demo = await prisma.user.upsert({
      where: { email: 'demo-pw@demo.skyops.test' },
      update: {},
      create: {
        email: 'demo-pw@demo.skyops.test',
        displayName: 'Demo',
        role: 'PASSENGER',
        isDemo: true,
        passwordHash: 'x',
      },
    });
    try {
      await expect(
        auth.changePassword(demo.id, {
          currentPassword: 'x',
          newPassword: 'long-enough-pw',
        }),
      ).rejects.toMatchObject({
        response: { status: 403, title: 'Demo account' },
      });
    } finally {
      await prisma.user.delete({ where: { id: demo.id } });
    }
  });
});
