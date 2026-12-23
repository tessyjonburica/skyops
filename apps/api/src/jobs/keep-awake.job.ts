import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { localTime, systemClock } from '@skyops/domain';
import { ENV, type Env } from '../config/env.js';

/** Render's free plan sleeps after 15 minutes without a request. */
const EVERY_MS = 10 * 60 * 1000;
const HUB_TZ = 'Africa/Lagos';

/** Whether `time` ("14:35") falls in `hours` ("07:00-23:00", or "off"). */
export function isAwakeTime(hours: string, time: string): boolean {
  const [from, to] = hours.split('-');
  return !!from && !!to && time >= from && time < to;
}

/**
 * Keeps the free Render service from sleeping during the day by visiting its own public address.
 * It stops at night because the free plan's 750 hours a month are shared by every service in the
 * workspace, and using them up suspends all of them. Vercel wakes the API each morning (see
 * apps/web/vercel.json). `/health` never touches the database, so Neon still sleeps. ADR 10.
 *
 * Uses real time on purpose: this is hosting, not airline business time.
 */
@Injectable()
export class KeepAwakeJob
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(KeepAwakeJob.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(ENV) private readonly env: Env) {}

  onApplicationBootstrap(): void {
    const { JOBS, KEEP_AWAKE, RENDER_EXTERNAL_URL } = this.env;
    if (JOBS === 'off' || KEEP_AWAKE === 'off' || !RENDER_EXTERNAL_URL) return;
    this.logger.log(`Staying awake ${KEEP_AWAKE} Lagos time`);
    this.timer = setInterval(() => void this.visit(), EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async visit(): Promise<void> {
    const time = localTime(systemClock.now(), HUB_TZ);
    if (!isAwakeTime(this.env.KEEP_AWAKE, time)) return;
    try {
      const res = await fetch(new URL('/health', this.env.RENDER_EXTERNAL_URL));
      await res.body?.cancel();
      if (!res.ok) this.logger.warn(`Keep-awake visit got ${res.status}`);
    } catch (error) {
      this.logger.warn(`Keep-awake visit failed: ${String(error)}`);
    }
  }
}
