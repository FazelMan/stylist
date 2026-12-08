-- M3.6 review (ADR 0034): the largest single shop of a try-on or click cell, so that no cell is
-- shown when one shop holds most of it; and a published report can never be changed or removed.

ALTER TABLE "trend_daily" ADD COLUMN "top" INTEGER;
UPDATE "trend_daily" SET "top" = "count" WHERE "signal" <> 'SEARCH';
ALTER TABLE "trend_daily" ADD CONSTRAINT "trend_daily_top_check"
  CHECK ((("signal" = 'SEARCH') = ("top" IS NULL)) AND ("top" IS NULL OR ("top" >= 0 AND "top" <= "count")));

CREATE FUNCTION trend_reports_published_guard() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'PUBLISHED' THEN
    RAISE EXCEPTION 'trend report % is published and cannot change', OLD."season";
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trend_reports_published_guard
  BEFORE UPDATE OR DELETE ON "trend_reports"
  FOR EACH ROW EXECUTE FUNCTION trend_reports_published_guard();
