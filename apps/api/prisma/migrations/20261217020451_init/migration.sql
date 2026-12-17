-- CreateEnum
CREATE TYPE "Role" AS ENUM ('PASSENGER', 'AGENT', 'CREW_SCHEDULER', 'OPS_CONTROLLER', 'ADMIN');

-- CreateEnum
CREATE TYPE "GateSize" AS ENUM ('NARROW_BODY', 'WIDE_BODY');

-- CreateEnum
CREATE TYPE "AircraftStatus" AS ENUM ('ACTIVE', 'MAINTENANCE', 'AOG');

-- CreateEnum
CREATE TYPE "LegStatus" AS ENUM ('SCHEDULED', 'DELAYED', 'BOARDING', 'DEPARTED', 'AIRBORNE', 'DIVERTED', 'LANDED', 'ARRIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SeatStatus" AS ENUM ('OPEN', 'HELD', 'SOLD', 'BLOCKED');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('HELD', 'CONFIRMED', 'TICKETED', 'CHECKED_IN', 'DISRUPTED', 'CANCELLED', 'REFUNDED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PassengerType" AS ENUM ('ADT', 'CHD', 'INF');

-- CreateEnum
CREATE TYPE "LoyaltyTier" AS ENUM ('NONE', 'SILVER', 'GOLD');

-- CreateEnum
CREATE TYPE "SegmentStatus" AS ENUM ('CONFIRMED', 'CHECKED_IN', 'BOARDED', 'FLOWN', 'DISRUPTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('OPEN', 'USED', 'EXCHANGED', 'REFUNDED', 'VOID');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "CompensationType" AS ENUM ('REFUND', 'VOUCHER');

-- CreateEnum
CREATE TYPE "CrewRank" AS ENUM ('CAPTAIN', 'FIRST_OFFICER', 'PURSER', 'CABIN_CREW');

-- CreateEnum
CREATE TYPE "DutyType" AS ENUM ('FLIGHT', 'STANDBY', 'DEADHEAD', 'OFF');

-- CreateEnum
CREATE TYPE "LegalityVerdict" AS ENUM ('LEGAL', 'WARNING', 'ILLEGAL');

-- CreateEnum
CREATE TYPE "TurnaroundTaskType" AS ENUM ('DEBOARD', 'CLEAN', 'CATER', 'FUEL', 'BOARD');

-- CreateEnum
CREATE TYPE "DisruptionType" AS ENUM ('DELAY', 'CANCEL', 'DIVERT');

-- CreateEnum
CREATE TYPE "DisruptionSource" AS ENUM ('MANUAL', 'DETECTED');

-- CreateEnum
CREATE TYPE "RecoveryPlanStatus" AS ENUM ('PROPOSED', 'APPROVED', 'APPLIED', 'ROLLED_BACK', 'STALE', 'DISCARDED');

-- CreateEnum
CREATE TYPE "OfferChoice" AS ENUM ('ACCEPT_PROPOSED', 'ALTERNATIVE', 'REFUND', 'VOUCHER');

-- CreateTable
CREATE TABLE "schedule_airports" (
    "iata" CHAR(3) NOT NULL,
    "icao" CHAR(4) NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "schedule_airports_pkey" PRIMARY KEY ("iata")
);

-- CreateTable
CREATE TABLE "schedule_gates" (
    "id" UUID NOT NULL,
    "airportIata" CHAR(3) NOT NULL,
    "code" TEXT NOT NULL,
    "size" "GateSize" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "schedule_gates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_aircraft_types" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "seatsTotal" INTEGER NOT NULL,
    "minTurnaroundMin" INTEGER NOT NULL,
    "seatMap" JSONB NOT NULL,

    CONSTRAINT "schedule_aircraft_types_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "schedule_aircraft" (
    "tail" TEXT NOT NULL,
    "typeCode" TEXT NOT NULL,
    "icao24" TEXT,
    "status" "AircraftStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "schedule_aircraft_pkey" PRIMARY KEY ("tail")
);

-- CreateTable
CREATE TABLE "schedule_routes" (
    "id" UUID NOT NULL,
    "originIata" CHAR(3) NOT NULL,
    "destinationIata" CHAR(3) NOT NULL,
    "blockMinutes" INTEGER NOT NULL,

    CONSTRAINT "schedule_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_entries" (
    "id" UUID NOT NULL,
    "flightNo" TEXT NOT NULL,
    "routeId" UUID NOT NULL,
    "daysOfWeek" INTEGER[],
    "departureLocal" TEXT NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE NOT NULL,

    CONSTRAINT "schedule_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_flight_legs" (
    "id" UUID NOT NULL,
    "flightNo" TEXT NOT NULL,
    "serviceDate" DATE NOT NULL,
    "routeId" UUID NOT NULL,
    "tail" TEXT,
    "gateId" UUID,
    "status" "LegStatus" NOT NULL DEFAULT 'SCHEDULED',
    "std" TIMESTAMPTZ(3) NOT NULL,
    "sta" TIMESTAMPTZ(3) NOT NULL,
    "etd" TIMESTAMPTZ(3),
    "eta" TIMESTAMPTZ(3),
    "atd" TIMESTAMPTZ(3),
    "ata" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "schedule_flight_legs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "res_fare_buckets" (
    "id" UUID NOT NULL,
    "legId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "priceMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "capacity" INTEGER NOT NULL,
    "sold" INTEGER NOT NULL DEFAULT 0,
    "refundable" BOOLEAN NOT NULL DEFAULT false,
    "changeFeeMinor" INTEGER NOT NULL DEFAULT 0,
    "baggageKg" INTEGER NOT NULL DEFAULT 23,

    CONSTRAINT "res_fare_buckets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "res_seat_inventory" (
    "legId" UUID NOT NULL,
    "seatNo" TEXT NOT NULL,
    "status" "SeatStatus" NOT NULL DEFAULT 'OPEN',
    "heldUntil" TIMESTAMPTZ(3),
    "segmentId" UUID,

    CONSTRAINT "res_seat_inventory_pkey" PRIMARY KEY ("legId","seatNo")
);

-- CreateTable
CREATE TABLE "res_bookings" (
    "id" UUID NOT NULL,
    "locator" CHAR(6) NOT NULL,
    "userId" UUID,
    "contactEmail" TEXT NOT NULL,
    "contactLastName" TEXT NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'HELD',
    "totalMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "res_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "res_passengers" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "type" "PassengerType" NOT NULL DEFAULT 'ADT',
    "loyaltyTier" "LoyaltyTier" NOT NULL DEFAULT 'NONE',
    "ssrCodes" TEXT[],
    "infantOfId" UUID,

    CONSTRAINT "res_passengers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "res_segments" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "passengerId" UUID NOT NULL,
    "legId" UUID NOT NULL,
    "fareBucketId" UUID NOT NULL,
    "status" "SegmentStatus" NOT NULL DEFAULT 'CONFIRMED',
    "connectsToId" UUID,

    CONSTRAINT "res_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "res_tickets" (
    "number" CHAR(13) NOT NULL,
    "passengerId" UUID NOT NULL,
    "segmentId" UUID NOT NULL,
    "status" "TicketStatus" NOT NULL DEFAULT 'OPEN',
    "issuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "res_tickets_pkey" PRIMARY KEY ("number")
);

-- CreateTable
CREATE TABLE "res_payments" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "providerRef" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "res_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "res_compensations" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "type" "CompensationType" NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "recoveryPlanId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "res_compensations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "res_rebooking_offers" (
    "id" UUID NOT NULL,
    "segmentId" UUID NOT NULL,
    "recoveryPlanId" UUID NOT NULL,
    "options" JSONB NOT NULL,
    "deadline" TIMESTAMPTZ(3) NOT NULL,
    "choice" "OfferChoice",
    "chosenLegId" UUID,
    "respondedAt" TIMESTAMPTZ(3),

    CONSTRAINT "res_rebooking_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crew_members" (
    "id" UUID NOT NULL,
    "staffNo" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "rank" "CrewRank" NOT NULL,
    "baseIata" CHAR(3) NOT NULL,
    "qualifications" TEXT[],
    "licenceExpiry" DATE NOT NULL,
    "userId" UUID,

    CONSTRAINT "crew_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crew_pairings" (
    "id" UUID NOT NULL,
    "baseIata" CHAR(3) NOT NULL,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "endAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crew_pairings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crew_pairing_legs" (
    "pairingId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "legId" UUID NOT NULL,

    CONSTRAINT "crew_pairing_legs_pkey" PRIMARY KEY ("pairingId","position")
);

-- CreateTable
CREATE TABLE "crew_roster_assignments" (
    "id" UUID NOT NULL,
    "crewId" UUID NOT NULL,
    "pairingId" UUID,
    "dutyType" "DutyType" NOT NULL,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "endAt" TIMESTAMPTZ(3) NOT NULL,
    "legality" "LegalityVerdict" NOT NULL DEFAULT 'LEGAL',
    "acknowledgedAt" TIMESTAMPTZ(3),

    CONSTRAINT "crew_roster_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crew_rule_sets" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "rules" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "crew_rule_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ops_positions" (
    "id" BIGSERIAL NOT NULL,
    "icao24" TEXT NOT NULL,
    "callsign" TEXT,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "altitudeM" DOUBLE PRECISION,
    "speedMs" DOUBLE PRECISION,
    "heading" DOUBLE PRECISION,
    "onGround" BOOLEAN NOT NULL DEFAULT false,
    "observedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ops_positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ops_turnaround_tasks" (
    "id" UUID NOT NULL,
    "legId" UUID NOT NULL,
    "task" "TurnaroundTaskType" NOT NULL,
    "plannedStart" TIMESTAMPTZ(3) NOT NULL,
    "plannedEnd" TIMESTAMPTZ(3) NOT NULL,
    "actualStart" TIMESTAMPTZ(3),
    "actualEnd" TIMESTAMPTZ(3),

    CONSTRAINT "ops_turnaround_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ops_disruptions" (
    "id" UUID NOT NULL,
    "legId" UUID NOT NULL,
    "type" "DisruptionType" NOT NULL,
    "minutes" INTEGER,
    "divertTo" CHAR(3),
    "cause" TEXT NOT NULL,
    "source" "DisruptionSource" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ops_disruptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ops_recovery_plans" (
    "id" UUID NOT NULL,
    "disruptionId" UUID NOT NULL,
    "status" "RecoveryPlanStatus" NOT NULL DEFAULT 'PROPOSED',
    "actions" JSONB NOT NULL,
    "beforeState" JSONB,
    "basedOnVersion" INTEGER NOT NULL,
    "lockedById" UUID,
    "approvedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ops_recovery_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_outbox_events" (
    "id" BIGSERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "platform_outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_audit_log" (
    "id" BIGSERIAL NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_notifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "platform_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "schedule_airports_icao_key" ON "schedule_airports"("icao");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_gates_airportIata_code_key" ON "schedule_gates"("airportIata", "code");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_aircraft_icao24_key" ON "schedule_aircraft"("icao24");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_routes_originIata_destinationIata_key" ON "schedule_routes"("originIata", "destinationIata");

-- CreateIndex
CREATE INDEX "schedule_flight_legs_serviceDate_status_idx" ON "schedule_flight_legs"("serviceDate", "status");

-- CreateIndex
CREATE INDEX "schedule_flight_legs_tail_std_idx" ON "schedule_flight_legs"("tail", "std");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_flight_legs_flightNo_serviceDate_key" ON "schedule_flight_legs"("flightNo", "serviceDate");

-- CreateIndex
CREATE UNIQUE INDEX "res_fare_buckets_legId_code_key" ON "res_fare_buckets"("legId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "res_seat_inventory_segmentId_key" ON "res_seat_inventory"("segmentId");

-- CreateIndex
CREATE INDEX "res_seat_inventory_legId_status_idx" ON "res_seat_inventory"("legId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "res_bookings_locator_key" ON "res_bookings"("locator");

-- CreateIndex
CREATE INDEX "res_bookings_contactLastName_locator_idx" ON "res_bookings"("contactLastName", "locator");

-- CreateIndex
CREATE UNIQUE INDEX "res_passengers_infantOfId_key" ON "res_passengers"("infantOfId");

-- CreateIndex
CREATE UNIQUE INDEX "res_segments_connectsToId_key" ON "res_segments"("connectsToId");

-- CreateIndex
CREATE INDEX "res_segments_legId_status_idx" ON "res_segments"("legId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "res_tickets_segmentId_key" ON "res_tickets"("segmentId");

-- CreateIndex
CREATE UNIQUE INDEX "res_payments_idempotencyKey_key" ON "res_payments"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "crew_members_staffNo_key" ON "crew_members"("staffNo");

-- CreateIndex
CREATE UNIQUE INDEX "crew_members_userId_key" ON "crew_members"("userId");

-- CreateIndex
CREATE INDEX "crew_roster_assignments_crewId_startAt_idx" ON "crew_roster_assignments"("crewId", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "crew_rule_sets_key_version_key" ON "crew_rule_sets"("key", "version");

-- CreateIndex
CREATE INDEX "ops_positions_icao24_observedAt_idx" ON "ops_positions"("icao24", "observedAt");

-- CreateIndex
CREATE INDEX "ops_positions_observedAt_idx" ON "ops_positions"("observedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ops_turnaround_tasks_legId_task_key" ON "ops_turnaround_tasks"("legId", "task");

-- CreateIndex
CREATE UNIQUE INDEX "platform_users_email_key" ON "platform_users"("email");

-- CreateIndex
CREATE INDEX "platform_outbox_events_publishedAt_id_idx" ON "platform_outbox_events"("publishedAt", "id");

-- CreateIndex
CREATE INDEX "platform_audit_log_entity_entityId_idx" ON "platform_audit_log"("entity", "entityId");

-- CreateIndex
CREATE INDEX "platform_notifications_userId_readAt_idx" ON "platform_notifications"("userId", "readAt");

-- AddForeignKey
ALTER TABLE "schedule_gates" ADD CONSTRAINT "schedule_gates_airportIata_fkey" FOREIGN KEY ("airportIata") REFERENCES "schedule_airports"("iata") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_aircraft" ADD CONSTRAINT "schedule_aircraft_typeCode_fkey" FOREIGN KEY ("typeCode") REFERENCES "schedule_aircraft_types"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_routes" ADD CONSTRAINT "schedule_routes_originIata_fkey" FOREIGN KEY ("originIata") REFERENCES "schedule_airports"("iata") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_routes" ADD CONSTRAINT "schedule_routes_destinationIata_fkey" FOREIGN KEY ("destinationIata") REFERENCES "schedule_airports"("iata") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_entries" ADD CONSTRAINT "schedule_entries_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "schedule_routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_flight_legs" ADD CONSTRAINT "schedule_flight_legs_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "schedule_routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_flight_legs" ADD CONSTRAINT "schedule_flight_legs_tail_fkey" FOREIGN KEY ("tail") REFERENCES "schedule_aircraft"("tail") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_flight_legs" ADD CONSTRAINT "schedule_flight_legs_gateId_fkey" FOREIGN KEY ("gateId") REFERENCES "schedule_gates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_fare_buckets" ADD CONSTRAINT "res_fare_buckets_legId_fkey" FOREIGN KEY ("legId") REFERENCES "schedule_flight_legs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_seat_inventory" ADD CONSTRAINT "res_seat_inventory_legId_fkey" FOREIGN KEY ("legId") REFERENCES "schedule_flight_legs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_seat_inventory" ADD CONSTRAINT "res_seat_inventory_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "res_segments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_bookings" ADD CONSTRAINT "res_bookings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_passengers" ADD CONSTRAINT "res_passengers_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "res_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_passengers" ADD CONSTRAINT "res_passengers_infantOfId_fkey" FOREIGN KEY ("infantOfId") REFERENCES "res_passengers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_segments" ADD CONSTRAINT "res_segments_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "res_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_segments" ADD CONSTRAINT "res_segments_passengerId_fkey" FOREIGN KEY ("passengerId") REFERENCES "res_passengers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_segments" ADD CONSTRAINT "res_segments_legId_fkey" FOREIGN KEY ("legId") REFERENCES "schedule_flight_legs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_segments" ADD CONSTRAINT "res_segments_fareBucketId_fkey" FOREIGN KEY ("fareBucketId") REFERENCES "res_fare_buckets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_segments" ADD CONSTRAINT "res_segments_connectsToId_fkey" FOREIGN KEY ("connectsToId") REFERENCES "res_segments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_tickets" ADD CONSTRAINT "res_tickets_passengerId_fkey" FOREIGN KEY ("passengerId") REFERENCES "res_passengers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_tickets" ADD CONSTRAINT "res_tickets_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "res_segments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_payments" ADD CONSTRAINT "res_payments_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "res_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_compensations" ADD CONSTRAINT "res_compensations_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "res_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_compensations" ADD CONSTRAINT "res_compensations_recoveryPlanId_fkey" FOREIGN KEY ("recoveryPlanId") REFERENCES "ops_recovery_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_rebooking_offers" ADD CONSTRAINT "res_rebooking_offers_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "res_segments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "res_rebooking_offers" ADD CONSTRAINT "res_rebooking_offers_recoveryPlanId_fkey" FOREIGN KEY ("recoveryPlanId") REFERENCES "ops_recovery_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_members" ADD CONSTRAINT "crew_members_baseIata_fkey" FOREIGN KEY ("baseIata") REFERENCES "schedule_airports"("iata") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_members" ADD CONSTRAINT "crew_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_pairings" ADD CONSTRAINT "crew_pairings_baseIata_fkey" FOREIGN KEY ("baseIata") REFERENCES "schedule_airports"("iata") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_pairing_legs" ADD CONSTRAINT "crew_pairing_legs_pairingId_fkey" FOREIGN KEY ("pairingId") REFERENCES "crew_pairings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_pairing_legs" ADD CONSTRAINT "crew_pairing_legs_legId_fkey" FOREIGN KEY ("legId") REFERENCES "schedule_flight_legs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_roster_assignments" ADD CONSTRAINT "crew_roster_assignments_crewId_fkey" FOREIGN KEY ("crewId") REFERENCES "crew_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_roster_assignments" ADD CONSTRAINT "crew_roster_assignments_pairingId_fkey" FOREIGN KEY ("pairingId") REFERENCES "crew_pairings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ops_turnaround_tasks" ADD CONSTRAINT "ops_turnaround_tasks_legId_fkey" FOREIGN KEY ("legId") REFERENCES "schedule_flight_legs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ops_disruptions" ADD CONSTRAINT "ops_disruptions_legId_fkey" FOREIGN KEY ("legId") REFERENCES "schedule_flight_legs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ops_recovery_plans" ADD CONSTRAINT "ops_recovery_plans_disruptionId_fkey" FOREIGN KEY ("disruptionId") REFERENCES "ops_disruptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ops_recovery_plans" ADD CONSTRAINT "ops_recovery_plans_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ops_recovery_plans" ADD CONSTRAINT "ops_recovery_plans_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_notifications" ADD CONSTRAINT "platform_notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guard (build rule): a fare bucket can never be oversold or go negative.
ALTER TABLE "res_fare_buckets" ADD CONSTRAINT "res_fare_buckets_sold_within_capacity" CHECK ("sold" >= 0 AND "sold" <= "capacity");
