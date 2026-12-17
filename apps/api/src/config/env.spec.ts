import { loadEnv } from './env.js';

describe('loadEnv', () => {
  const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

  it('applies safe defaults', () => {
    const env = loadEnv(base);
    expect(env.PORT).toBe(3001);
    expect(env.CLOCK_MODE).toBe('live');
  });

  it('fails fast without a database URL', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it('refuses development JWT secrets in production', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });
});
