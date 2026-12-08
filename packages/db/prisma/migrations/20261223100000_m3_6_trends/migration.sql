-- M3.6 (ADR 0034): trend index aggregates and seasonal reports. Platform tables: no shop id, no
-- person, no product, no query text.

CREATE TABLE "trend_daily" (
    "day" DATE NOT NULL,
    "signal" TEXT NOT NULL,
    "dimension" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "shops" INTEGER,
    CONSTRAINT "trend_daily_pkey" PRIMARY KEY ("day","signal","dimension","key")
);
CREATE INDEX "trend_daily_day_idx" ON "trend_daily"("day");
ALTER TABLE "trend_daily" ADD CONSTRAINT "trend_daily_signal_check" CHECK ("signal" IN ('SEARCH','TRYON','CLICK'));
ALTER TABLE "trend_daily" ADD CONSTRAINT "trend_daily_dimension_check" CHECK ("dimension" IN ('CATEGORY','COLOR'));
ALTER TABLE "trend_daily" ADD CONSTRAINT "trend_daily_count_check" CHECK ("count" >= 0 AND ("shops" IS NULL OR "shops" >= 0));
-- Searches are not tied to a shop; try-ons and clicks always carry their distinct-shop count.
ALTER TABLE "trend_daily" ADD CONSTRAINT "trend_daily_shops_check" CHECK (("signal" = 'SEARCH') = ("shops" IS NULL));

CREATE TABLE "trend_reports" (
    "season" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "payload" JSONB NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "publishedByUserId" TEXT,
    CONSTRAINT "trend_reports_pkey" PRIMARY KEY ("season")
);
ALTER TABLE "trend_reports" ADD CONSTRAINT "trend_reports_status_check" CHECK ("status" IN ('DRAFT','PUBLISHED'));
ALTER TABLE "trend_reports" ADD CONSTRAINT "trend_reports_season_check" CHECK ("season" ~ '^1[34][0-9]{2}-[1-4]$');
