import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Clock } from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';

export interface OutboxMessage {
  id: bigint;
  type: string;
  payload: unknown;
}

type Handler = (event: OutboxMessage) => Promise<void>;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Events read at a time. */
const BATCH = 50;

/**
 * Publishes the transactional outbox in-process: handlers subscribe by event type, and a drain
 * hands each unpublished event to them in order, then marks it published. Writers call
 * `nudge()` after committing so handlers run at once; a slow poll (jobs) catches anything missed.
 * A failing handler leaves its event unpublished, to be retried on the next drain; the events
 * after it still go out, so one bad event never blocks the rest.
 * (Moves to pg-boss with the OCC in Phase 3; the contract stays the same.)
 */
@Injectable()
export class OutboxRelay {
  private readonly logger = new Logger(OutboxRelay.name);
  private readonly handlers = new Map<string, Handler[]>();
  private draining: Promise<number> | null = null;
  private again = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  on(type: string, handler: Handler): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }

  /** Something was just written: drain soon (does not wait). */
  nudge(): void {
    this.drain().catch((error: unknown) => {
      this.logger.error(`Outbox drain failed: ${messageOf(error)}`);
    });
  }

  /** Handles every unpublished event; concurrent calls share one run. Returns events published. */
  drain(): Promise<number> {
    if (this.draining) {
      this.again = true;
      return this.draining;
    }
    this.draining = this.run().finally(() => {
      this.draining = null;
      if (this.again) {
        this.again = false;
        this.nudge();
      }
    });
    return this.draining;
  }

  private async run(): Promise<number> {
    let published = 0;
    const failed: bigint[] = [];
    for (;;) {
      const events = await this.prisma.outboxEvent.findMany({
        where: { publishedAt: null, id: { notIn: failed } },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      if (events.length === 0) return published;
      for (const e of events) {
        try {
          for (const h of this.handlers.get(e.type) ?? []) await h(e);
        } catch (error) {
          this.logger.error(
            `Outbox ${e.type} #${e.id} failed, will retry: ${messageOf(error)}`,
          );
          failed.push(e.id);
          continue;
        }
        await this.prisma.outboxEvent.update({
          where: { id: e.id },
          data: { publishedAt: this.clock.now() },
        });
        published += 1;
      }
      if (events.length < BATCH) return published;
    }
  }
}
