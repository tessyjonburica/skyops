# 3. Transactional outbox for domain events

**Status:** accepted

**Context.** A delay must reliably trigger crew checks, rebooking and notifications. Free hosting can put the process to sleep mid-request.

**Decision.** Write each event to `platform_outbox_events` in the same transaction as the change. A worker publishes unpublished rows.

**Consequences.** No lost events if the process stops after commit. Consumers must be idempotent, because an event can be delivered twice.
