-- AlterTable
ALTER TABLE "res_seat_inventory" ADD COLUMN     "holdId" UUID;

-- CreateIndex
CREATE INDEX "res_seat_inventory_holdId_idx" ON "res_seat_inventory"("holdId");
