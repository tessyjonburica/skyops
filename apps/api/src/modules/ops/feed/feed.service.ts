import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  systemClock,
  type Clock,
  type FeedMode,
  type FeedStatus,
  type PositionsUpdate,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { ENV, type Env } from '../../../config/env.js';
import { OpsService } from '../ops.service.js';
import {
  OpenSkyClient,
  OpenSkyRateLimited,
  parseBbox,
  type Bbox,
  type RawPosition,
} from './opensky-client.js';
import { mapPositions } from './positions.js';
import { DEFAULT_REPLAY_FILE, Replay } from './replay.js';

/** Replay costs nothing, so it refreshes the map more often than OpenSky polls. */
const REPLAY_EVERY_MS = 5_000;
/** Old positions are pruned this often while polling. */
const PRUNE_EVERY_MS = 10 * 60_000;

/**
 * The live feed behind the ops map. Poll only when watched: it starts when the first controller
 * joins the ops room and stops when the last one leaves. Each cycle moves the ops clock along,
 * reads OpenSky (one bounding box around the hub) or the replay, matches SkyOps flights,
 * simulates the rest, checks for delays and broadcasts `positions.updated`.
 * OpenSky errors or a 429 fall back to replay (with the reason in the feed status) and back off
 * for as long as OpenSky asks.
 */
@Injectable()
export class FeedService implements OnApplicationShutdown {
  private readonly logger = new Logger(FeedService.name);
  private readonly client: OpenSkyClient;
  private readonly box: Bbox;
  private replay: Replay | null = null;
  private modeValue: FeedMode;
  private watchers = 0;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private listeners = new Set<(u: PositionsUpdate) => void>();
  private source: FeedStatus['source'] = 'idle';
  private lastPollAt: Date | null = null;
  private lastError: string | null = null;
  private creditsRemaining: number | null = null;
  private creditsUsed = 0;
  private backoffUntil: Date | null = null;
  private aircraft = 0;
  private lastPrune = 0;
  private last: PositionsUpdate | null = null;
  /** Wall time, for polling and back-off only (never business time). */
  private readonly wall: Clock = systemClock;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(OpsService) private readonly ops: OpsService,
  ) {
    this.client = new OpenSkyClient(
      env.OPENSKY_CLIENT_ID && env.OPENSKY_CLIENT_SECRET
        ? {
            clientId: env.OPENSKY_CLIENT_ID,
            clientSecret: env.OPENSKY_CLIENT_SECRET,
          }
        : null,
    );
    this.box = parseBbox(env.OPENSKY_BBOX);
    this.modeValue = env.OPS_FEED;
  }

  onApplicationShutdown(): void {
    this.stop();
  }

  /** Subscribe to map updates; returns an unsubscribe. */
  onUpdate(listener: (u: PositionsUpdate) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The latest update, for a controller who just joined. */
  latest(): PositionsUpdate | null {
    return this.last;
  }

  watch(): void {
    this.watchers += 1;
    if (this.watchers === 1) this.start();
  }

  unwatch(): void {
    this.watchers = Math.max(0, this.watchers - 1);
    if (this.watchers === 0) this.stop();
  }

  get mode(): FeedMode {
    return this.modeValue;
  }

  setMode(mode: FeedMode): FeedStatus {
    this.modeValue = mode;
    if (this.timer) {
      this.stop();
      this.start();
    }
    return this.status();
  }

  status(): FeedStatus {
    return {
      mode: this.modeValue,
      source: this.source,
      authenticated: this.client.authenticated,
      watchers: this.watchers,
      lastPollAt: this.lastPollAt?.toISOString() ?? null,
      lastError: this.lastError,
      creditsRemaining: this.creditsRemaining,
      creditsUsed: this.creditsUsed,
      backoffUntil: this.backoffUntil?.toISOString() ?? null,
      aircraft: this.aircraft,
      replaySynthetic: this.replayFile().synthetic,
    };
  }

  /** One cycle now (also used by tests and the e2e check); cycles never overlap. */
  cycle(): Promise<void> {
    this.running ??= this.runCycle().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private start(): void {
    const every =
      this.modeValue === 'live'
        ? this.env.OPENSKY_POLL_SECONDS * 1000
        : REPLAY_EVERY_MS;
    void this.cycle();
    this.timer = setInterval(() => void this.cycle(), every);
    this.timer.unref();
    this.logger.log(
      `Ops feed started (${this.modeValue}, every ${every / 1000}s)`,
    );
  }

  private stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    this.source = 'idle';
    this.logger.log('Ops feed stopped: nobody is watching');
  }

  private replayFile(): Replay {
    this.replay ??= Replay.load(
      this.env.OPENSKY_REPLAY_FILE || DEFAULT_REPLAY_FILE,
    );
    return this.replay;
  }

  private async realPositions(): Promise<{
    positions: RawPosition[];
    source: 'opensky' | 'replay';
  }> {
    const replay = () => ({
      positions: this.replayFile().at(this.clock.now()),
      source: 'replay' as const,
    });
    if (this.modeValue === 'replay') return replay();
    const wallNow = this.wall.now();
    if (this.backoffUntil && wallNow < this.backoffUntil) return replay();
    try {
      const r = await this.client.states(this.box);
      this.creditsUsed += 1; // One credit for a box under 25 square degrees.
      this.creditsRemaining = r.creditsRemaining;
      this.lastPollAt = wallNow;
      this.lastError = null;
      this.backoffUntil = null;
      return { positions: r.positions, source: 'opensky' };
    } catch (error) {
      if (error instanceof OpenSkyRateLimited) {
        this.backoffUntil = new Date(
          wallNow.getTime() + error.retryAfterSeconds * 1000,
        );
        this.lastError = `OpenSky is out of credits or rate-limited; replay until ${this.backoffUntil.toISOString().slice(11, 16)}Z`;
        this.creditsRemaining = 0;
      } else {
        // Try again in a minute rather than every cycle.
        this.backoffUntil = new Date(wallNow.getTime() + 60_000);
        this.lastError = `OpenSky unavailable: ${error instanceof Error ? error.message : String(error)}`;
      }
      this.logger.warn(this.lastError);
      return replay();
    }
  }

  private async runCycle(): Promise<void> {
    try {
      await this.ops.tick();
      const legs = await this.ops.mapLegs();
      const real = await this.realPositions();
      this.source = real.source;
      this.aircraft = real.positions.length;
      const positions = mapPositions(
        real.positions,
        real.source,
        legs,
        this.clock.now(),
      );
      if (real.source === 'opensky') {
        await this.ops.storePositions(positions);
        const wallNow = this.wall.now().getTime();
        if (wallNow - this.lastPrune > PRUNE_EVERY_MS) {
          this.lastPrune = wallNow;
          await this.ops.prunePositions(this.wall.now());
        }
      }
      await this.ops.detectDelays(positions, legs);
      this.last = {
        at: this.clock.now().toISOString(),
        feed: this.status(),
        positions,
      };
      for (const l of this.listeners) l(this.last);
    } catch (error) {
      this.logger.error(
        `Ops feed cycle failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
