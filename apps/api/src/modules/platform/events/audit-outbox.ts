import type { Prisma } from '../../../generated/prisma/client.js';

/** A Prisma client inside an interactive transaction, so audit and outbox rows commit with the change. */
export type Tx = Prisma.TransactionClient;

export interface AuditEntry {
  /** User who did it, or null for a guest or the system. */
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  at: Date;
}

/** Appends to the audit log inside the caller's transaction. */
export async function recordAudit(tx: Tx, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({ data: entry });
}

/** Queues a domain event in the transactional outbox (published later by a worker). */
export async function enqueueEvent(
  tx: Tx,
  event: { type: string; payload: Prisma.InputJsonValue; at: Date },
): Promise<void> {
  await tx.outboxEvent.create({
    data: { type: event.type, payload: event.payload, createdAt: event.at },
  });
}

/** Audit history of one entity, oldest first (for status timelines). */
export async function auditHistory(
  prisma: Pick<Tx, 'auditLog'>,
  entity: string,
  entityId: string,
): Promise<
  Array<{ action: string; actorId: string | null; at: Date; after: unknown }>
> {
  return prisma.auditLog.findMany({
    where: { entity, entityId },
    orderBy: { id: 'asc' },
    select: { action: true, actorId: true, at: true, after: true },
  });
}

/** Adds an in-app notification for a user inside the caller's transaction. */
export async function notify(
  tx: Tx,
  n: { userId: string; type: string; body: string; at: Date },
): Promise<void> {
  await tx.notification.create({
    data: { userId: n.userId, type: n.type, body: n.body, createdAt: n.at },
  });
}
