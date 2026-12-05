-- CreateEnum
CREATE TYPE "FeedbackActor" AS ENUM ('SHOPPER', 'MERCHANT', 'ADMIN');

-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "traceparent" TEXT;

-- CreateTable
CREATE TABLE "generation_traces" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "adapter" TEXT NOT NULL,
    "providerModel" TEXT NOT NULL,
    "routerConfigVersion" TEXT NOT NULL,
    "promptVersion" TEXT,
    "qcConfigVersion" TEXT NOT NULL,
    "workerVersion" TEXT NOT NULL,
    "inputHashes" TEXT[],
    "structuredInput" JSONB NOT NULL,
    "qcResults" JSONB NOT NULL,
    "finalVerdict" TEXT NOT NULL,
    "fallbackReason" TEXT,
    "queueMs" INTEGER NOT NULL,
    "runMs" INTEGER NOT NULL,
    "providerMs" INTEGER,
    "providerCost" DECIMAL(10,4),
    "providerCostUnit" TEXT,
    "outputKey" TEXT,
    "experimentKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generation_traces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback" (
    "id" TEXT NOT NULL,
    "actor" "FeedbackActor" NOT NULL,
    "shopId" TEXT,
    "jobId" TEXT,
    "productId" TEXT,
    "target" TEXT NOT NULL,
    "rating" INTEGER,
    "reasons" TEXT[],
    "comment" TEXT,
    "retainConsent" BOOLEAN NOT NULL DEFAULT false,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "generation_traces_jobId_idx" ON "generation_traces"("jobId");

-- CreateIndex
CREATE INDEX "generation_traces_adapter_createdAt_idx" ON "generation_traces"("adapter", "createdAt");

-- CreateIndex
CREATE INDEX "generation_traces_promptVersion_createdAt_idx" ON "generation_traces"("promptVersion", "createdAt");

-- CreateIndex
CREATE INDEX "feedback_target_createdAt_idx" ON "feedback"("target", "createdAt");

-- CreateIndex
CREATE INDEX "feedback_jobId_idx" ON "feedback"("jobId");

-- CreateIndex
CREATE INDEX "jobs_status_lockedUntil_idx" ON "jobs"("status", "lockedUntil");

-- AddForeignKey
ALTER TABLE "generation_traces" ADD CONSTRAINT "generation_traces_jobId_shopId_fkey" FOREIGN KEY ("jobId", "shopId") REFERENCES "jobs"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_jobId_shopId_fkey" FOREIGN KEY ("jobId", "shopId") REFERENCES "jobs"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-Level Security (CLAUDE.md rule 3, Decision Q52): same policy as the other tenant tables.
ALTER TABLE "generation_traces" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "generation_traces" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

-- Feedback without a shop (e.g. general NPS) is never visible to a tenant (Q85).
ALTER TABLE "feedback" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "feedback" TO stylist_app
  USING ("shopId" IS NOT NULL AND "shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" IS NOT NULL AND "shopId" = current_setting('app.shop_id', true));

-- M1.5 task 7: tell the API when a job reaches a final status. Payload is the job id only.
CREATE FUNCTION notify_jobs_done() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('SUCCEEDED', 'NEEDS_REVIEW', 'FAILED', 'CANCELED')
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM pg_notify('jobs_done', NEW.id);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER jobs_done_notify
  AFTER UPDATE OF status ON "jobs"
  FOR EACH ROW EXECUTE FUNCTION notify_jobs_done();
