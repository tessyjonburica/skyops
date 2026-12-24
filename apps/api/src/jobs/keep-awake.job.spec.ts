import { loadEnv, type Env } from '../config/env.js';
import { isAwakeTime, KeepAwakeJob } from './keep-awake.job.js';

const env = (over: Partial<Env> = {}): Env => ({
  ...loadEnv({ DATABASE_URL: 'postgresql://x' }),
  RENDER_EXTERNAL_URL: 'https://api.example.test',
  ...over,
});

describe('keep awake', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('covers the start of the window but not its end', () => {
    expect(isAwakeTime('07:00-23:00', '06:59')).toBe(false);
    expect(isAwakeTime('07:00-23:00', '07:00')).toBe(true);
    expect(isAwakeTime('07:00-23:00', '23:00')).toBe(false);
    expect(isAwakeTime('off', '12:00')).toBe(false);
  });

  it('refuses hours that run backwards or make no sense', () => {
    for (const KEEP_AWAKE of ['23:00-07:00', 'always', '7-23']) {
      expect(() =>
        loadEnv({ DATABASE_URL: 'postgresql://x', KEEP_AWAKE }),
      ).toThrow('KEEP_AWAKE');
    }
  });

  const visits = async (at: string, over: Partial<Env> = {}) => {
    vi.useFakeTimers({ now: new Date(at) });
    const fetched = vi.fn().mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetched);
    const job = new KeepAwakeJob(env(over));
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    job.onApplicationShutdown();
    return fetched.mock.calls.map(([url]) => String(url));
  };

  it('visits its public address every ten minutes by day', async () => {
    const seen = await visits('2027-01-15T10:00:00Z');
    expect(seen).toEqual(Array(3).fill('https://api.example.test/health'));
  });

  it('lets the server sleep at night, elsewhere, or when switched off', async () => {
    expect(await visits('2027-01-15T23:30:00Z')).toEqual([]);
    const day = '2027-01-15T10:00:00Z';
    expect(await visits(day, { RENDER_EXTERNAL_URL: '' })).toEqual([]);
    expect(await visits(day, { KEEP_AWAKE: 'off' })).toEqual([]);
  });
});
