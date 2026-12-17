import { z } from 'zod';

/**
 * Every part of SkyOps reads the time from a Clock, never from `new Date()` directly.
 * That makes the simulation clock (10x, 60x, jump to a time) and replay mode possible,
 * and makes time-based rules easy to test.
 */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** A clock that starts at `start` and runs `speed` times faster than real time. */
export class SimulationClock implements Clock {
  private anchorReal: number;
  private anchorSim: number;

  constructor(
    start: Date,
    private speed = 1,
    private readonly realNow: () => number = Date.now,
  ) {
    this.anchorReal = realNow();
    this.anchorSim = start.getTime();
  }

  now(): Date {
    const elapsed = this.realNow() - this.anchorReal;
    return new Date(this.anchorSim + elapsed * this.speed);
  }

  get currentSpeed(): number {
    return this.speed;
  }

  setSpeed(speed: number): void {
    if (!(speed > 0)) throw new RangeError('Speed must be greater than 0');
    this.rebase();
    this.speed = speed;
  }

  jumpTo(time: Date): void {
    this.anchorReal = this.realNow();
    this.anchorSim = time.getTime();
  }

  private rebase(): void {
    const current = this.now().getTime();
    this.anchorReal = this.realNow();
    this.anchorSim = current;
  }
}

/** A clock frozen at a fixed instant, for tests. */
export class FixedClock implements Clock {
  constructor(private instant: Date) {}
  now(): Date {
    return new Date(this.instant.getTime());
  }
  set(instant: Date): void {
    this.instant = instant;
  }
}

/** Speeds the demo offers: live pace, 10x and 60x (an hour a minute). */
export const CLOCK_SPEEDS = [1, 10, 60] as const;

export const ClockMode = z.enum(['live', 'sim']);
export type ClockMode = z.infer<typeof ClockMode>;

/** GET /api/v1/clock */
export const ClockState = z.object({
  now: z.iso.datetime(),
  mode: ClockMode,
  speed: z.number().positive(),
});
export type ClockState = z.infer<typeof ClockState>;

/** POST /api/v1/clock: any combination; speed or jumpTo switch to sim. */
export const ClockChange = z
  .object({
    mode: ClockMode.optional(),
    speed: z
      .union([z.literal(1), z.literal(10), z.literal(60)], {
        error: 'Speed is 1, 10 or 60',
      })
      .optional(),
    jumpTo: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((v) => v.mode !== undefined || v.speed !== undefined || v.jumpTo !== undefined, {
    error: 'Give mode, speed, jumpTo or a mix',
  })
  .refine((v) => !(v.mode === 'live' && (v.speed !== undefined || v.jumpTo !== undefined)), {
    error: 'Live time runs at 1x from now; speed and jumpTo need sim mode',
  });
export type ClockChange = z.infer<typeof ClockChange>;

/**
 * The API's clock: live (wall time) or sim (a SimulationClock), switchable at run time.
 * Switching to sim starts from the current instant, so time never jumps unless asked to.
 */
export class SwitchableClock implements Clock {
  private sim: SimulationClock | null;

  constructor(
    initial: { mode: 'live' } | { mode: 'sim'; start: Date; speed: number },
    private readonly realNow: () => number = Date.now,
  ) {
    this.sim =
      initial.mode === 'sim' ? new SimulationClock(initial.start, initial.speed, realNow) : null;
  }

  now(): Date {
    return this.sim ? this.sim.now() : new Date(this.realNow());
  }

  get mode(): ClockMode {
    return this.sim ? 'sim' : 'live';
  }

  get speed(): number {
    return this.sim?.currentSpeed ?? 1;
  }

  state(): ClockState {
    return { now: this.now().toISOString(), mode: this.mode, speed: this.speed };
  }

  /** Applies a change: mode first, then jump, then speed. */
  apply(change: ClockChange): ClockState {
    if (change.mode === 'live') {
      this.sim = null;
      return this.state();
    }
    if (!this.sim && (change.mode === 'sim' || change.speed || change.jumpTo)) {
      this.sim = new SimulationClock(this.now(), 1, this.realNow);
    }
    if (change.jumpTo) this.sim?.jumpTo(new Date(change.jumpTo));
    if (change.speed) this.sim?.setSpeed(change.speed);
    return this.state();
  }
}
