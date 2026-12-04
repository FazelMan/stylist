-- M1.2 / Decision Q52: Row-Level Security for tenant child tables.
--
-- Tenant queries run in a transaction that switches to the role "stylist_app" and sets
-- app.shop_id (SET LOCAL ROLE stylist_app; SELECT set_config('app.shop_id', <id>, true)).
-- "stylist_app" is subject to the policies below; the connecting (owner) role is not, because
-- RLS is enabled but not forced: system paths (job queue, admin) keep working across shops.
-- Without app.shop_id, current_setting(..., true) is NULL and no row matches.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stylist_app') THEN
    CREATE ROLE stylist_app NOLOGIN;
  END IF;
END
$$;

GRANT stylist_app TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO stylist_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stylist_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stylist_app;

ALTER TABLE "messenger_channels" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "messenger_channels" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "products" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "variants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "variants" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "product_attributes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "product_attributes" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "garment_measurements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "garment_measurements" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "media" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "media" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "garment_photos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "garment_photos" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "identity_packs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "identity_packs" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "brand_kits" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "brand_kits" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "photoshoot_batches" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "photoshoot_batches" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "jobs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "jobs" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "shopper_photos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "shopper_photos" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "order_intents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "order_intents" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "woo_connections" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "woo_connections" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "sync_runs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "sync_runs" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "webhook_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "webhook_events" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

-- Public personas (shopId NULL) are readable by every shop; only a shop's own can be written.
ALTER TABLE "model_personas" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON "model_personas" FOR SELECT TO stylist_app
  USING ("shopId" IS NULL OR "shopId" = current_setting('app.shop_id', true));
CREATE POLICY tenant_write ON "model_personas" FOR INSERT TO stylist_app
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
CREATE POLICY tenant_update ON "model_personas" FOR UPDATE TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
CREATE POLICY tenant_delete ON "model_personas" FOR DELETE TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true));
