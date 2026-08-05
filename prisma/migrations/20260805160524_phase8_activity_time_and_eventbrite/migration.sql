-- DropForeignKey
ALTER TABLE "Activity" DROP CONSTRAINT "Activity_organizerId_fkey";

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN     "defaultStartTime" TEXT,
ADD COLUMN     "externalId" TEXT,
ALTER COLUMN "organizerId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Activity_externalId_key" ON "Activity"("externalId");

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

