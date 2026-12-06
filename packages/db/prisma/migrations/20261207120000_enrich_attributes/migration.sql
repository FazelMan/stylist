-- M1.8: attribute enrichment (docs/phases/phase-1-mvp.md M1.8, SCP-0007).

-- A job is not claimed before "runAfter" (5-minute debounce of ENRICH_ATTRIBUTES).
ALTER TABLE "jobs" ADD COLUMN "runAfter" TIMESTAMP(3);

-- The queued enrichment job of a product is looked up per shop and type.
CREATE INDEX "jobs_shopId_type_status_idx" ON "jobs"("shopId", "type", "status");

-- Weekly accuracy of each AI attribute per category (docs/06 §8: a merchant correction is a free
-- correct label). Codes only: no value, no comment.
CREATE VIEW reporting.attribute_feedback AS
SELECT f."createdAt" AS created_at,
       f."shopId" AS shop_id,
       p."categoryId" AS category,
       f."meta" ->> 'key' AS attribute_key,
       f."meta" ->> 'outcome' AS outcome
FROM feedback f
LEFT JOIN products p ON p."id" = f."productId" AND p."shopId" = f."shopId"
WHERE f."target" = 'ATTRIBUTE';

GRANT SELECT ON reporting.attribute_feedback TO stylist_grafana;
