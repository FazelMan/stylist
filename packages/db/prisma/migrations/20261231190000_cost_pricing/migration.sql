-- ADR 0080: platform cost in rial. Dollar rate snapshots (bonbast.com or manual), the rial value
-- of one credit and the USD price per image of each provider model. Platform tables: no shopId,
-- read only by the SUPER_ADMIN console. Append-only (history decides the cost of each moment).
CREATE TYPE "UsdRateSource" AS ENUM ('BONBAST', 'MANUAL');

CREATE TABLE "usd_rates" (
    "id" TEXT NOT NULL,
    "rialPerUsd" BIGINT NOT NULL,
    "source" "UsdRateSource" NOT NULL,
    "actorUserId" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "usd_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "usd_rates_positive" CHECK ("rialPerUsd" > 0)
);
CREATE INDEX "usd_rates_fetchedAt_idx" ON "usd_rates"("fetchedAt");

CREATE TABLE "credit_prices" (
    "id" TEXT NOT NULL,
    "rialPerCredit" BIGINT NOT NULL,
    "actorUserId" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "credit_prices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "credit_prices_positive" CHECK ("rialPerCredit" > 0)
);
CREATE INDEX "credit_prices_effectiveFrom_idx" ON "credit_prices"("effectiveFrom");

CREATE TABLE "model_prices" (
    "id" TEXT NOT NULL,
    "adapter" TEXT NOT NULL,
    "providerModel" TEXT NOT NULL,
    "usdMicrosPerImage" BIGINT NOT NULL,
    "actorUserId" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "model_prices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "model_prices_not_negative" CHECK ("usdMicrosPerImage" >= 0)
);
CREATE INDEX "model_prices_adapter_providerModel_effectiveFrom_idx"
    ON "model_prices"("adapter", "providerModel", "effectiveFrom");

-- The owner's price on 2026-12-21: one credit = 2,500 toman = 25,000 rial.
INSERT INTO "credit_prices" ("id", "rialPerCredit", "effectiveFrom")
VALUES ('credit-price-initial', 25000, '2026-01-01T00:00:00Z');

-- History is never rewritten (like the credit ledger).
CREATE FUNCTION cost_pricing_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER usd_rates_append_only BEFORE UPDATE OR DELETE ON "usd_rates"
  FOR EACH ROW EXECUTE FUNCTION cost_pricing_append_only();
CREATE TRIGGER credit_prices_append_only BEFORE UPDATE OR DELETE ON "credit_prices"
  FOR EACH ROW EXECUTE FUNCTION cost_pricing_append_only();
CREATE TRIGGER model_prices_append_only BEFORE UPDATE OR DELETE ON "model_prices"
  FOR EACH ROW EXECUTE FUNCTION cost_pricing_append_only();
