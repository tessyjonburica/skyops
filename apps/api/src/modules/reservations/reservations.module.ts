import { Module } from '@nestjs/common';

/**
 * Reservations: search, fare buckets and fare rules, seat holds, bookings (PNRs), payments, tickets, check-in, manage booking (Phase 1).
 *
 * Boundary rule: this module owns its own tables and never reads another module's tables.
 * Talk to other modules through their exported services or outbox events.
 */
@Module({})
export class ReservationsModule {}
