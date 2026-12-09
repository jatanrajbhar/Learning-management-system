-- AlterTable
ALTER TABLE "UserSession" ADD COLUMN     "deviceHash" TEXT;

-- CreateIndex
CREATE INDEX "UserSession_userId_deviceHash_idx" ON "UserSession"("userId", "deviceHash");
