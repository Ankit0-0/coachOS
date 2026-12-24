-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Plan_createdById_type_archivedAt_idx" ON "Plan"("createdById", "type", "archivedAt");
