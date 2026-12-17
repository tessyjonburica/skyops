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
