import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import {
  BookingsService,
  FareBucketsService,
  SeatInventoryService,
  SeatMapService,
} from '../modules/reservations/index.js';
import { RosterService } from '../modules/crew/index.js';
import { OpsService } from '../modules/ops/index.js';
import {
  FlightLegsService,
  LEG_HORIZON_DAYS,
} from '../modules/schedule/index.js';
import { addDays, localDate, type Clock } from '@skyops/domain';
import { CLOCK } from '../clock/clock.token.js';

/** Six hours of real time between runs; each run is idempotent and cheap when nothing is new. */
const INTERVAL_MS = 6 * 60 * 60 * 1000;
/** How often to look for a new business day (the sim clock at 60x or a jump moves it). */
const DAY_CHECK_MS = 60 * 1000;
const HUB_TZ = 'Africa/Lagos';

/**
 * Keeps the 30-day leg horizon filled: schedule generates dated legs from schedule entries,
 * then reservations opens fare buckets and seats on new legs and tidies expired seat holds.
 * Runs at start-up, every six hours, and as soon as the business clock reaches a new day
 * (so the horizon follows a 60x sim clock or a jump).
 * (Becomes a pg-boss cron in Phase 3; Render's free tier sleeps, so start-up matters most.)
 */
@Injectable()
export class FlightLegsJob
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(FlightLegsJob.name);
  private timer: NodeJS.Timeout | undefined;
  private dayTimer: NodeJS.Timeout | undefined;
  private lastDay = '';
  private running: Promise<void> | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
    @Inject(FareBucketsService) private readonly fares: FareBucketsService,
    @Inject(SeatInventoryService)
    private readonly seatInventory: SeatInventoryService,
    @Inject(SeatMapService) private readonly seatMaps: SeatMapService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(RosterService) private readonly roster: RosterService,
    @Inject(OpsService) private readonly ops: OpsService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.JOBS === 'off') return;
    void this.runSafely();
    this.timer = setInterval(() => void this.runSafely(), INTERVAL_MS);
    this.timer.unref();
    this.dayTimer = setInterval(() => {
      if (localDate(this.clock.now(), HUB_TZ) !== this.lastDay) {
        void this.runSafely();
      }
    }, DAY_CHECK_MS);
    this.dayTimer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.dayTimer) clearInterval(this.dayTimer);
  }

  async run(): Promise<{
    legsCreated: number;
    bucketsCreated: number;
    seatsCreated: number;
    holdsReleased: number;
    bookingsExpired: number;
    pairingsCreated: number;
    tailsAssigned: number;
    gatesAssigned: number;
  }> {
    const generated = await this.legs.generate();
    const lastDate = addDays(generated.firstDate, LEG_HORIZON_DAYS - 1);
    const tails = await this.legs.assignTails(generated.firstDate, lastDate);
    const horizon = await this.legs.find({
      fromDate: generated.firstDate,
      toDate: lastDate,
    });
    const opened = await this.fares.open(horizon);
    const seats = await this.seatInventory.open(horizon);
    const pairingsCreated = await this.roster.buildPairings(horizon);
    const holdsReleased = await this.seatMaps.releaseExpired();
    const bookingsExpired = await this.bookings.expireDue();
    // Gates for today and tomorrow; later days get theirs as they come closer.
    let gatesAssigned = 0;
    for (const date of [generated.firstDate, addDays(generated.firstDate, 1)]) {
      for (const r of await this.ops.autoAssignGates(date, undefined, null)) {
        gatesAssigned += r.changed;
      }
    }
    return {
      legsCreated: generated.created,
      bucketsCreated: opened.created,
      seatsCreated: seats.seats,
      holdsReleased,
      bookingsExpired,
      pairingsCreated,
      tailsAssigned: tails.assigned,
      gatesAssigned,
    };
  }

  /** One run at a time; overlapping triggers share it. */
  private runSafely(): Promise<void> {
    this.running ??= this.runOnce().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async runOnce(): Promise<void> {
    this.lastDay = localDate(this.clock.now(), HUB_TZ);
    try {
      const r = await this.run();
      this.logger.log(
        `Flight legs: ${r.legsCreated} new legs, ${r.bucketsCreated} new fare buckets, ` +
          `${r.seatsCreated} new seats, ${r.holdsReleased} expired holds released, ${r.bookingsExpired} unpaid bookings expired, ${r.pairingsCreated} new crew pairings, ${r.tailsAssigned} tails and ${r.gatesAssigned} gates assigned`,
      );
    } catch (error) {
      this.logger.error(
        `Flight leg generation failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
