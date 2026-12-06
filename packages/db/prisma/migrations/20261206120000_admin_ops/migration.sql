-- AlterTable
ALTER TABLE "abuse_reports" ADD COLUMN     "action" TEXT,
ADD COLUMN     "details" TEXT,
ADD COLUMN     "reporterSessionId" TEXT,
ADD COLUMN     "reporterUserId" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedById" TEXT,
ADD COLUMN     "shopId" TEXT;

-- CreateTable
CREATE TABLE "eval_labels" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eval_labels_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "eval_labels_shopId_idx" ON "eval_labels"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "eval_labels_jobId_reviewerId_key" ON "eval_labels"("jobId", "reviewerId");

-- CreateIndex
CREATE INDEX "abuse_reports_status_createdAt_idx" ON "abuse_reports"("status", "createdAt");

-- CreateIndex
CREATE INDEX "abuse_reports_shopId_idx" ON "abuse_reports"("shopId");

-- AddForeignKey
ALTER TABLE "abuse_reports" ADD CONSTRAINT "abuse_reports_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eval_labels" ADD CONSTRAINT "eval_labels_jobId_shopId_fkey" FOREIGN KEY ("jobId", "shopId") REFERENCES "jobs"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-Level Security (CLAUDE.md rule 3): same policy as the other tenant tables. The console
-- reads both tables with the owner role; a tenant transaction never sees another shop's rows.
ALTER TABLE "eval_labels" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "eval_labels" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

-- A report without a shop is never visible to a tenant (same rule as feedback, Q85).
ALTER TABLE "abuse_reports" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "abuse_reports" TO stylist_app
  USING ("shopId" IS NOT NULL AND "shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" IS NOT NULL AND "shopId" = current_setting('app.shop_id', true));
