-- M3.7 (ADR 0035): the shop's regional market. Its amounts are stored in the market currency's base
-- unit (Iran: rial, as before). Until a market's legal and payment review, its shops have no
-- online payment, no buyer try-on and no price feeds; the database refuses them too.

ALTER TABLE "shops" ADD COLUMN "market" TEXT NOT NULL DEFAULT 'IR';
ALTER TABLE "shops" ADD CONSTRAINT "shops_market_check" CHECK ("market" IN ('IR','AF','TJ','IQ','TR'));
ALTER TABLE "shops" ADD CONSTRAINT "shops_market_features_check"
  CHECK ("market" = 'IR' OR (NOT "checkoutEnabled" AND NOT "tryOnEnabled" AND NOT "feedExportEnabled"));
