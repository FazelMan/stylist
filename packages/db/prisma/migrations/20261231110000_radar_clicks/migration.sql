-- ADR 0050: outbound clicks from the public search to a radar shop, per day. No IP, session or user.
CREATE TABLE "radar_clicks" (
    "sourceId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "clicks" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "radar_clicks_pkey" PRIMARY KEY ("sourceId","day"),
    CONSTRAINT "radar_clicks_clicks_check" CHECK ("clicks" >= 0)
);

ALTER TABLE "radar_clicks" ADD CONSTRAINT "radar_clicks_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "radar_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
