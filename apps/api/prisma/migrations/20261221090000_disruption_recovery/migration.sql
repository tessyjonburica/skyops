-- AlterTable
ALTER TABLE "ops_disruptions" ADD COLUMN     "incidentId" UUID;

-- AlterTable
ALTER TABLE "ops_recovery_plans" ADD COLUMN     "lockedAt" TIMESTAMPTZ(3),
ADD COLUMN     "rolledBackAt" TIMESTAMPTZ(3),
ADD COLUMN     "rolledBackById" UUID;

-- CreateIndex
CREATE INDEX "ops_disruptions_legId_idx" ON "ops_disruptions"("legId");

-- CreateIndex
CREATE INDEX "ops_disruptions_incidentId_idx" ON "ops_disruptions"("incidentId");

-- CreateIndex
CREATE INDEX "ops_disruptions_createdAt_idx" ON "ops_disruptions"("createdAt");

-- CreateIndex
CREATE INDEX "ops_recovery_plans_disruptionId_idx" ON "ops_recovery_plans"("disruptionId");

-- CreateIndex
CREATE INDEX "ops_recovery_plans_status_createdAt_idx" ON "ops_recovery_plans"("status", "createdAt");

-- CreateIndex
CREATE INDEX "res_rebooking_offers_segmentId_idx" ON "res_rebooking_offers"("segmentId");

-- CreateIndex
CREATE INDEX "res_rebooking_offers_recoveryPlanId_idx" ON "res_rebooking_offers"("recoveryPlanId");

-- CreateIndex
CREATE INDEX "res_rebooking_offers_choice_deadline_idx" ON "res_rebooking_offers"("choice", "deadline");

