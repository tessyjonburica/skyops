-- CreateEnum
CREATE TYPE "SwapStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "crew_pairings" ADD COLUMN     "code" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "crew_roster_assignments" ADD COLUMN     "checkedAt" TIMESTAMPTZ(3),
ADD COLUMN     "findings" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "crew_swap_requests" (
    "id" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "fromCrewId" UUID NOT NULL,
    "toCrewId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "SwapStatus" NOT NULL DEFAULT 'PENDING',
    "legality" "LegalityVerdict" NOT NULL,
    "findings" JSONB NOT NULL DEFAULT '[]',
    "requestedBy" UUID,
    "decidedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "crew_swap_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crew_swap_requests_status_createdAt_idx" ON "crew_swap_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "crew_members_rank_baseIata_idx" ON "crew_members"("rank", "baseIata");

-- CreateIndex
CREATE UNIQUE INDEX "crew_pairings_code_key" ON "crew_pairings"("code");

-- CreateIndex
CREATE INDEX "crew_pairings_startAt_idx" ON "crew_pairings"("startAt");

-- CreateIndex
CREATE INDEX "crew_roster_assignments_pairingId_idx" ON "crew_roster_assignments"("pairingId");

-- CreateIndex
CREATE INDEX "crew_roster_assignments_startAt_idx" ON "crew_roster_assignments"("startAt");

-- AddForeignKey
ALTER TABLE "crew_swap_requests" ADD CONSTRAINT "crew_swap_requests_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "crew_roster_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_swap_requests" ADD CONSTRAINT "crew_swap_requests_fromCrewId_fkey" FOREIGN KEY ("fromCrewId") REFERENCES "crew_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_swap_requests" ADD CONSTRAINT "crew_swap_requests_toCrewId_fkey" FOREIGN KEY ("toCrewId") REFERENCES "crew_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guards Prisma can't express (added by hand before this migration was applied anywhere).
ALTER TABLE "crew_roster_assignments" ADD CONSTRAINT "crew_roster_assignments_window_check" CHECK ("endAt" > "startAt");
ALTER TABLE "crew_pairings" ADD CONSTRAINT "crew_pairings_window_check" CHECK ("endAt" > "startAt");
ALTER TABLE "crew_swap_requests" ADD CONSTRAINT "crew_swap_requests_distinct_crew_check" CHECK ("fromCrewId" <> "toCrewId");
