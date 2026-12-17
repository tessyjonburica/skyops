-- AlterTable
ALTER TABLE "res_bookings" ADD COLUMN     "expiresAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "res_segments" ADD COLUMN     "fareMinor" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "res_bookings_status_expiresAt_idx" ON "res_bookings"("status", "expiresAt");
