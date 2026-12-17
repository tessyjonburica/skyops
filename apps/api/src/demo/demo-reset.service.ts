import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { localDate, localTime, systemClock, type Clock } from '@skyops/domain';
import { CLOCK } from '../clock/clock.token.js';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { resetDemo, type ResetSummary } from './demo-seed.js';

const CHECK_EVERY_MS = 15 * 60 * 1000;
const HUB_TZ = 'Africa/Lagos';
/** Resets run once a night, after this hub-local hour. */
const NIGHTLY_AFTER = '03:00';

/**
 * Returns the shared demo to the seed: on demand (admin) and once a night.
 *
 * The nightly schedule uses real time on purpose: it is housekeeping, not airline business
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
  private lastNight = '';

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.JOBS === 'off' || this.env.DEMO_RESET === 'off') return;
    // Starting up is not a reset: the first one is tonight.
    this.lastNight = localDate(systemClock.now(), HUB_TZ);
    this.timer = setInterval(() => void this.nightly(), CHECK_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Resets now. Concurrent calls share one run. */
  reset(): Promise<ResetSummary> {
    this.running ??= resetDemo(this.prisma, this.clock.now()).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async nightly(): Promise<void> {
    const real = systemClock.now();
    const night = localDate(real, HUB_TZ);
    if (night === this.lastNight || localTime(real, HUB_TZ) < NIGHTLY_AFTER) {
      return;
    }
    this.lastNight = night;
    try {
      const r = await this.reset();
      this.logger.log(
        `Nightly demo reset: ${r.bookingsRemoved} bookings and ${r.usersRemoved} accounts removed, legs ${r.firstDate} to ${r.lastDate}`,
      );
    } catch (error) {
      this.logger.error(
        `Nightly demo reset failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
