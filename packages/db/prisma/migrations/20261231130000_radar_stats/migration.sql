-- ADR 0052: daily counts of radar items and search texts in the public search, for the brand
-- report of the central console. Counts only: no IP, session or user.
CREATE TABLE "radar_item_days" (
    "day" DATE NOT NULL,
    "itemId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "positionSum" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "radar_item_days_pkey" PRIMARY KEY ("day","itemId"),
    CONSTRAINT "radar_item_days_counts_check"
      CHECK ("impressions" >= 0 AND "positionSum" >= 0 AND "clicks" >= 0)
);

CREATE TABLE "radar_query_days" (
    "day" DATE NOT NULL,
    "sourceId" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "radar_query_days_pkey" PRIMARY KEY ("day","sourceId","query"),
    CONSTRAINT "radar_query_days_counts_check" CHECK ("impressions" >= 0 AND "clicks" >= 0),
    CONSTRAINT "radar_query_days_query_check" CHECK (length("query") BETWEEN 1 AND 200)
);

CREATE INDEX "radar_item_days_sourceId_day_idx" ON "radar_item_days"("sourceId", "day");
CREATE INDEX "radar_query_days_sourceId_day_idx" ON "radar_query_days"("sourceId", "day");

ALTER TABLE "radar_item_days" ADD CONSTRAINT "radar_item_days_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "radar_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radar_query_days" ADD CONSTRAINT "radar_query_days_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "radar_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
