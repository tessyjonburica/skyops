import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { FareBucketsService } from '../modules/reservations/index.js';
import {
  FlightLegsService,
  LEG_HORIZON_DAYS,
} from '../modules/schedule/index.js';
import { addDays } from '@skyops/domain';

/** Six hours of real time between runs; each run is idempotent and cheap when nothing is new. */
const INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Keeps the 30-day leg horizon filled: schedule generates dated legs from schedule entries,
 * then reservations opens fare buckets on new legs. Runs at start-up and every six hours.
 * (Becomes a pg-boss cron in Phase 3; Render's free tier sleeps, so start-up matters most.)
 */
@Injectable()
export class FlightLegsJob
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(FlightLegsJob.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
    @Inject(FareBucketsService) private readonly fares: FareBucketsService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.JOBS === 'off') return;
    void this.runSafely();
    this.timer = setInterval(() => void this.runSafely(), INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<{ legsCreated: number; bucketsCreated: number }> {
    const generated = await this.legs.generate();
    const horizon = await this.legs.find({
      fromDate: generated.firstDate,
      toDate: addDays(generated.firstDate, LEG_HORIZON_DAYS - 1),
    });
    const opened = await this.fares.open(horizon);
    return { legsCreated: generated.created, bucketsCreated: opened.created };
  }

  private async runSafely(): Promise<void> {
    try {
      const r = await this.run();
      this.logger.log(
        `Flight legs: ${r.legsCreated} new legs, ${r.bucketsCreated} new fare buckets`,
      );
    } catch (error) {
      this.logger.error(
        `Flight leg generation failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
