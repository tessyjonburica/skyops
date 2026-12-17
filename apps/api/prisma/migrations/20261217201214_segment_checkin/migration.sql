-- AlterTable
ALTER TABLE "res_segments" ADD COLUMN     "boardingSeq" INTEGER,
ADD COLUMN     "checkedInAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "res_segments_legId_boardingSeq_key" ON "res_segments"("legId", "boardingSeq");
