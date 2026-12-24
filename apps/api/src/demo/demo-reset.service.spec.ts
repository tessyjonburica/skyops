import type { Clock } from '@skyops/domain';
import { loadEnv } from '../config/env.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { OpsService } from '../modules/ops/index.js';
import { DemoResetService } from './demo-reset.service.js';

describe('daily demo reset', () => {
  afterEach(() => vi.useRealTimers());

  /** Resets between starting at `from` and `hours` later (Lagos is UTC+1). */
  const resets = async (from: string, hours: number) => {
    vi.useFakeTimers({ now: new Date(from) });
    const service = new DemoResetService(
      loadEnv({ DATABASE_URL: 'postgresql://x' }),
      {} as Clock,
      {} as PrismaService,
      {} as OpsService,
    );
    const reset = vi
      .spyOn(service, 'reset')
      .mockRejectedValue(new Error('no database here'));
    service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(hours * 60 * 60 * 1000);
    service.onApplicationShutdown();
    return reset.mock.calls.length;
  };

  it('runs once after the morning wake-up', async () => {
    expect(await resets('2027-01-15T06:30:00Z', 0.5)).toBe(0);
    expect(await resets('2027-01-15T06:30:00Z', 15)).toBe(1);
  });

  it('does not run again when the API restarts later in the day', async () => {
    expect(await resets('2027-01-15T13:00:00Z', 9)).toBe(0);
  });

  it('runs the next day when the API stays up', async () => {
    expect(await resets('2027-01-15T13:00:00Z', 24)).toBe(1);
  });
});
