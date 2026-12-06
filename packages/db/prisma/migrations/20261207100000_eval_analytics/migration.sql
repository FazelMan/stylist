-- M1.13 (docs/06 §5–7): evaluation set and runs, product analytics (partitioned by month),
-- and the reporting views Grafana reads.

-- CreateTable
CREATE TABLE "eval_cases" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "jobId" TEXT,
    "manifest" JSONB NOT NULL,
    "tags" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "eval_cases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "eval_cases_source_check" CHECK ("source" IN ('GOLDEN', 'FROM_FEEDBACK', 'FROM_REJECT'))
);

-- CreateTable
CREATE TABLE "eval_runs" (
    "id" TEXT NOT NULL,
    "configSnapshot" JSONB NOT NULL,
    "caseCount" INTEGER NOT NULL,
    "metrics" JSONB NOT NULL,
    "passedGate" BOOLEAN NOT NULL,
    "reportKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "eval_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable: partitioned by month (docs/06 §1). The primary key carries the partition column (Q156).
CREATE TABLE "analytics_events" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "shopId" TEXT,
    "userId" TEXT,
    "sessionId" TEXT,
    "props" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "analytics_events_pkey" PRIMARY KEY ("id","createdAt")
) PARTITION BY RANGE ("createdAt");

-- Rows outside every monthly partition land here instead of failing the insert.
CREATE TABLE "analytics_events_default" PARTITION OF "analytics_events" DEFAULT;

-- The parent's policy guards queries through the parent; each partition gets the same policy, so
-- a partition read directly is guarded too (CLAUDE.md rule 3).
CREATE OR REPLACE FUNCTION analytics_protect_partition(part text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', part);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %I TO stylist_app '
    'USING ("shopId" IS NOT NULL AND "shopId" = current_setting(''app.shop_id'', true)) '
    'WITH CHECK ("shopId" IS NOT NULL AND "shopId" = current_setting(''app.shop_id'', true))',
    part);
END $$;

SELECT analytics_protect_partition('analytics_events_default');

-- CreateIndex
CREATE INDEX "eval_cases_active_createdAt_idx" ON "eval_cases"("active", "createdAt");
CREATE INDEX "eval_runs_createdAt_idx" ON "eval_runs"("createdAt");
CREATE INDEX "analytics_events_name_createdAt_idx" ON "analytics_events"("name", "createdAt");
CREATE INDEX "analytics_events_shopId_createdAt_idx" ON "analytics_events"("shopId", "createdAt");

-- Creates the monthly partitions from the current month to `months_ahead` months later
-- (idempotent). The API calls it daily; a month that already has rows in the default partition
-- is skipped (they would conflict) and stays there.
CREATE OR REPLACE FUNCTION analytics_ensure_partitions(months_ahead integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  m date := date_trunc('month', now())::date;
  last date := (date_trunc('month', now()) + make_interval(months => months_ahead))::date;
  part text;
  made integer := 0;
BEGIN
  WHILE m <= last LOOP
    part := format('analytics_events_%s', to_char(m, 'YYYYMM'));
    IF to_regclass(part) IS NULL AND NOT EXISTS (
      SELECT 1 FROM analytics_events_default
      WHERE "createdAt" >= m AND "createdAt" < (m + interval '1 month')
    ) THEN
      EXECUTE format(
        'CREATE TABLE %I PARTITION OF analytics_events FOR VALUES FROM (%L) TO (%L)',
        part, m, (m + interval '1 month')::date);
      PERFORM analytics_protect_partition(part);
      made := made + 1;
    END IF;
    m := (m + interval '1 month')::date;
  END LOOP;
  RETURN made;
END $$;

SELECT analytics_ensure_partitions(3);

-- Default privileges cover tables, not sequences: a tenant transaction inserts events too.
GRANT USAGE ON SEQUENCE "analytics_events_id_seq" TO stylist_app;

-- Row-Level Security (CLAUDE.md rule 3). An event without a shop is never visible to a tenant
-- (same rule as feedback, Q85). The policy on the parent applies to every partition.
ALTER TABLE "analytics_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "analytics_events" TO stylist_app
  USING ("shopId" IS NOT NULL AND "shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" IS NOT NULL AND "shopId" = current_setting('app.shop_id', true));

-- Reporting views for Grafana (docs/06 §7, Q162): aggregates and coded fields only. No phone,
-- no IP, no file key, no shopper input. The views run as their owner, so the reader role never
-- touches the base tables.
CREATE SCHEMA IF NOT EXISTS reporting;

CREATE VIEW reporting.ai_attempts AS
SELECT t."createdAt" AS created_at,
       t."shopId" AS shop_id,
       j."type"::text AS job_type,
       t."adapter",
       t."providerModel" AS provider_model,
       t."promptVersion" AS prompt_version,
       t."routerConfigVersion" AS router_config_version,
       t."qcConfigVersion" AS qc_config_version,
       t."experimentKey" AS experiment_key,
       t."structuredInput" -> 'structured' ->> 'category' AS category,
       t."finalVerdict" AS final_verdict,
       t."fallbackReason" AS fallback_reason,
       t."queueMs" AS queue_ms,
       t."runMs" AS run_ms,
       t."providerMs" AS provider_ms,
       t."providerCost" AS provider_cost,
       t."providerCostUnit" AS provider_cost_unit
FROM generation_traces t
JOIN jobs j ON j."id" = t."jobId";

CREATE VIEW reporting.jobs AS
SELECT "id" AS job_id, "shopId" AS shop_id, "type"::text AS job_type, "status"::text AS status,
       "errorCode" AS error_code, "costCredits" AS cost_credits, "createdAt" AS created_at,
       "startedAt" AS started_at, "finishedAt" AS finished_at
FROM jobs;

-- Comments are stored sanitized (FeedbackService, docs/06 §4).
CREATE VIEW reporting.feedback AS
SELECT "createdAt" AS created_at, "shopId" AS shop_id, "jobId" AS job_id, "actor"::text AS actor,
       "target", "rating", "reasons", "comment",
       "structuredInput" -> 'structured' ->> 'category' AS category
FROM feedback f
LEFT JOIN LATERAL (
  SELECT t."structuredInput" FROM generation_traces t
  WHERE t."jobId" = f."jobId" ORDER BY t."attempt" DESC LIMIT 1
) tr ON true;

CREATE VIEW reporting.eval_labels AS
SELECT "createdAt" AS created_at, "shopId" AS shop_id, "jobId" AS job_id, "answers"
FROM eval_labels;

CREATE VIEW reporting.events AS
SELECT "createdAt" AS created_at, "name", "shopId" AS shop_id, "userId" AS user_id,
       "sessionId" AS session_id, "props"
FROM analytics_events;

CREATE VIEW reporting.signups AS
SELECT date_trunc('day', "createdAt") AS day, count(*) AS users
FROM users GROUP BY 1;

-- Read-only reader for Grafana. NOLOGIN: the login user is created outside migrations (dev:
-- `st`, with the password in Vault; prod: M1.12) and granted this role.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stylist_grafana') THEN
    CREATE ROLE stylist_grafana NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA reporting TO stylist_grafana;
GRANT SELECT ON ALL TABLES IN SCHEMA reporting TO stylist_grafana;
