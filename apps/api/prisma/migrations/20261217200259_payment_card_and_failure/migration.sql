-- AlterTable
ALTER TABLE "res_payments" ADD COLUMN     "cardLast4" CHAR(4),
ADD COLUMN     "failureReason" TEXT;
