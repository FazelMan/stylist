-- M3.5 (ADR 0033): /v2 API sandbox keys, usage metering, White Label.

ALTER TABLE "shops" ADD COLUMN "whiteLabel" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "shops" ADD COLUMN "whiteLabelTermsUrl" TEXT;
ALTER TABLE "shops" ADD COLUMN "whiteLabelPrivacyUrl" TEXT;
ALTER TABLE "shops" ADD COLUMN "slaTier" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "shops" ADD CONSTRAINT "shops_sla_tier_check" CHECK ("slaTier" IN ('NONE','STANDARD','PREMIUM'));

ALTER TABLE "api_keys" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'LIVE';
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_mode_check" CHECK ("mode" IN ('LIVE','TEST'));

CREATE TABLE "api_usage" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "product" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "api_usage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "api_usage_keyId_day_product_key" ON "api_usage"("keyId", "day", "product");
CREATE INDEX "api_usage_shopId_day_idx" ON "api_usage"("shopId", "day");
ALTER TABLE "api_usage" ADD CONSTRAINT "api_usage_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "api_usage" ADD CONSTRAINT "api_usage_keyId_shopId_fkey" FOREIGN KEY ("keyId", "shopId") REFERENCES "api_keys"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "api_usage" ADD CONSTRAINT "api_usage_product_check" CHECK ("product" IN ('STUDIO','TRYON','SIZE','SEARCH','STYLIST','CATALOG'));
ALTER TABLE "api_usage" ADD CONSTRAINT "api_usage_calls_check" CHECK ("calls" >= 0);

ALTER TABLE "api_usage" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "api_usage" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
