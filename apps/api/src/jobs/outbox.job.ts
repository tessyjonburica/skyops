import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { z } from 'zod';
import { ENV, type Env } from '../config/env.js';
import { Activity } from '../http/activity.js';
import { RosterService } from '../modules/crew/index.js';
import { RecoveryService } from '../modules/disruption/index.js';
import { OutboxRelay } from '../modules/platform/index.js';
import { RecoveryBookingsService } from '../modules/reservations/index.js';

/**
 * Safety-net poll; writers nudge the relay right after committing, so this is rarely needed. It
 * only runs after someone used the API: an idle poll would never let Neon's free compute suspend.
 */
const POLL_MS = 5 * 60 * 1000;

const LegDelayed = z.object({ legId: z.uuid() });
const DisruptionRaised = z.object({ disruptionId: z.uuid() });

/**
 * Wires outbox events to the modules that react to them, and polls for any that a crash left
 * behind. `leg.delayed` → crew re-checks the legality of everyone on that leg;
 * `disruption.raised` → the disruption engine builds a recovery plan. (The ops gateway
 * subscribes itself to leg, gate and crew events to push them to the ops centre.)
 */
@Injectable()
export class OutboxJob
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OutboxJob.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(OutboxRelay) private readonly relay: OutboxRelay,
    @Inject(RosterService) private readonly roster: RosterService,
    @Inject(RecoveryService) private readonly recovery: RecoveryService,
    @Inject(RecoveryBookingsService)
    private readonly offers: RecoveryBookingsService,
    @Inject(Activity) private readonly activity: Activity,
  ) {
    this.relay.on('leg.delayed', async (e) => {
      const { legId } = LegDelayed.parse(e.payload);
      const changes = await this.roster.recheckLegs([legId]);
      if (changes.length > 0) {
        this.logger.log(
          `Delay on ${legId}: ${changes.length} roster verdicts changed (${changes.filter((c) => c.to === 'ILLEGAL').length} now illegal)`,
        );
      }
    });
    this.wireRecovery();
  }

  /** Raised after the leg events it follows, so crew legality is already fresh. */
  private wireRecovery(): void {
    this.relay.on('disruption.raised', async (e) => {
      const { disruptionId } = DisruptionRaised.parse(e.payload);
      await this.recovery.propose(disruptionId);
    });
  }

  onApplicationBootstrap(): void {
    if (this.env.JOBS === 'off') return;
    void this.relay.drain();
    this.timer = setInterval(() => {
      if (!this.activity.takeRecent()) return;
      void this.relay.drain();
      // Unanswered rebooking offers past their deadline keep the proposed flight.
      void this.offers
        .expireDue()
        .catch((error: unknown) =>
          this.logger.error(`Offer expiry failed: ${String(error)}`),
        );
    }, POLL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
