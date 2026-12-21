import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { z } from 'zod';
import { ENV, type Env } from '../config/env.js';
import { RosterService } from '../modules/crew/index.js';
import { OutboxRelay } from '../modules/platform/index.js';

/** Safety-net poll; writers nudge the relay right after committing, so this is rarely needed. */
const POLL_MS = 5 * 60 * 1000;

const LegDelayed = z.object({ legId: z.uuid() });

/**
 * Wires outbox events to the modules that react to them, and polls for any that a crash left
 * behind. `leg.delayed` → crew re-checks the legality of everyone on that leg. (The ops gateway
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
  }

  onApplicationBootstrap(): void {
    if (this.env.JOBS === 'off') return;
    void this.relay.drain();
    this.timer = setInterval(() => void this.relay.drain(), POLL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
