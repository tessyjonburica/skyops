import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  addDays,
  localDate,
  localTime,
  systemClock,
  type Clock,
} from '@skyops/domain';
import { CLOCK } from '../clock/clock.token.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { OpsService } from '../modules/ops/index.js';
import { resetDemo, type ResetSummary } from './demo-seed.js';

const CHECK_EVERY_MS = 15 * 60 * 1000;
const HUB_TZ = 'Africa/Lagos';
/**
 * Resets run once a day, after this hub-local time. The free host sleeps at night; Vercel wakes it
 * between 07:00 and 07:59 (apps/web/vercel.json), so it is up by now and few people are around.
 */
const RESET_AFTER = '08:15';

/**
 * The last day that needs no reset when the API starts at `now`. Before the reset time that is
 * yesterday, so today's still runs. After it, today counts as done: a deploy or a wake-up in the
 * afternoon must not wipe visitors' bookings.
 */
export function settledDay(now: Date): string {
  const today = localDate(now, HUB_TZ);
  return localTime(now, HUB_TZ) < RESET_AFTER ? addDays(today, -1) : today;
}

/**
 * Returns the shared demo to the seed: on demand (admin) and once a day.
 *
 * The daily schedule uses real time on purpose: it is housekeeping, not airline business
 * time, and a 60x sim clock must not wipe visitors' bookings every 24 minutes. The seed itself
 * follows the injected clock, so legs start at the demo's "today".
 */
@Injectable()
export class DemoResetService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(DemoResetService.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<ResetSummary> | null = null;
  private lastDay = '';

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OpsService) private readonly ops: OpsService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.JOBS === 'off' || this.env.DEMO_RESET === 'off') return;
    this.lastDay = settledDay(systemClock.now());
    this.timer = setInterval(() => void this.daily(), CHECK_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Resets now. Concurrent calls share one run. */
  reset(): Promise<ResetSummary> {
    this.running ??= this.resetAndPlanGates().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /**
   * A reset clears every gate, and the flight-legs job may be hours away, so plan today's and
   * tomorrow's gates now: otherwise the ops board opens on a wall of "needs a gate" alerts.
   */
  private async resetAndPlanGates(): Promise<ResetSummary> {
    const summary = await resetDemo(this.prisma, this.clock.now());
    for (const date of [summary.firstDate, addDays(summary.firstDate, 1)]) {
      await this.ops.autoAssignGates(date, undefined, null);
    }
    return summary;
  }

  private async daily(): Promise<void> {
    const real = systemClock.now();
    const day = localDate(real, HUB_TZ);
    if (day === this.lastDay || localTime(real, HUB_TZ) < RESET_AFTER) {
      return;
    }
    this.lastDay = day;
    try {
      const r = await this.reset();
      this.logger.log(
        `Daily demo reset: ${r.bookingsRemoved} bookings and ${r.usersRemoved} accounts removed, legs ${r.firstDate} to ${r.lastDate}`,
      );
    } catch (error) {
      this.logger.error(
        `Daily demo reset failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
