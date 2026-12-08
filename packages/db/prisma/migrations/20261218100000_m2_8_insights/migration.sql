-- M2.8 (ADR 0027): seller insights — the photo-order A/B switch of a shop and the group of an
-- order click. No personal data.
ALTER TABLE "shops" ADD COLUMN "imageAbTest" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "order_intents" ADD COLUMN "imageArm" TEXT;

-- The insights dashboard reads a shop's events of one kind over a period.
CREATE INDEX IF NOT EXISTS "analytics_events_shopId_name_createdAt_idx"
  ON "analytics_events" ("shopId", "name", "createdAt");
