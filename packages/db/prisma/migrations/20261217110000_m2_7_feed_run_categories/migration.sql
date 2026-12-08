-- M2.7: the feed categories a run saw (for the seller's category mapping).
ALTER TABLE "feed_runs" ADD COLUMN "categories" JSONB;
