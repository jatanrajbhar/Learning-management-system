-- AlterTable
ALTER TABLE "CreditNote" ADD COLUMN     "emailedAt" TIMESTAMP(3),
ADD COLUMN     "isSpecimen" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "isSpecimen" BOOLEAN NOT NULL DEFAULT false;
