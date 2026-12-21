import { Inject, Logger } from '@nestjs/common';
import {
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import { OutboxRelay, TokenService } from '../../platform/index.js';
import { FeedService } from './feed.service.js';

/** Outbox events the ops centre hears about, passed through as they are. */
export const OPS_EVENTS = [
  'leg.status_changed',
  'leg.delayed',
  'gate.changed',
  'crew.legality_changed',
  'disruption.raised',
  'recovery.proposed',
  'recovery.applied',
  'recovery.rolled_back',
] as const;

const Handshake = z.object({ token: z.string().min(1) });
const OPS_ROOM = 'ops';

/**
 * Socket.IO namespace /ops (room "ops"): `positions.updated` every feed cycle, plus leg, gate and
 * crew events from the outbox so the board refreshes itself. Ops controllers and admins only:
 * the access token goes in the handshake (`auth: { token }`). Joining starts the feed, and the
 * last controller leaving stops it (poll only when watched).
 */
@WebSocketGateway({ namespace: 'ops' })
export class OpsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(OpsGateway.name);
  @WebSocketServer() private readonly server!: Namespace;
  private readonly watching = new Set<string>();

  constructor(
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(FeedService) private readonly feed: FeedService,
    @Inject(OutboxRelay) relay: OutboxRelay,
  ) {
    this.feed.onUpdate((update) =>
      this.server?.to(OPS_ROOM).emit('positions.updated', update),
    );
    for (const type of OPS_EVENTS) {
      relay.on(type, async (e) => {
        this.server?.to(OPS_ROOM).emit(type, e.payload);
      });
    }
  }

  async handleConnection(socket: Socket): Promise<void> {
    const auth = Handshake.safeParse(socket.handshake.auth);
    const claims = auth.success
      ? await this.tokens.verifyAccess(auth.data.token)
      : null;
    if (
      !claims ||
      (claims.role !== 'OPS_CONTROLLER' && claims.role !== 'ADMIN')
    ) {
      socket.emit('ops.error', {
        title: 'Sign in as an ops controller to watch the network.',
      });
      socket.disconnect(true);
      return;
    }
    await socket.join(OPS_ROOM);
    this.watching.add(socket.id);
    this.feed.watch();
    const latest = this.feed.latest();
    if (latest) socket.emit('positions.updated', latest);
    this.logger.log(`Ops watcher joined (${this.watching.size} watching)`);
  }

  handleDisconnect(socket: Socket): void {
    if (!this.watching.delete(socket.id)) return;
    this.feed.unwatch();
    this.logger.log(`Ops watcher left (${this.watching.size} watching)`);
  }
}
