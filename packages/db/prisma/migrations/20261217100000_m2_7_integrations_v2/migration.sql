-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ProductSource" ADD VALUE 'FEED';
ALTER TYPE "ProductSource" ADD VALUE 'API';

-- AlterTable
ALTER TABLE "shops" ADD COLUMN     "feedExportEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "feed_sources" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'AUTO',
    "currency" TEXT NOT NULL DEFAULT 'IRR',
    "intervalHours" INTEGER NOT NULL DEFAULT 6,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "etag" TEXT,
    "lastModified" TEXT,
    "lastFetchAt" TIMESTAMP(3),
    "nextFetchAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_runs" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "feedId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "counts" JSONB NOT NULL,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "feed_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_category_maps" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "feedId" TEXT NOT NULL,
    "feedCategory" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,

    CONSTRAINT "feed_category_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "scopes" TEXT[],
    "createdByUserId" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_endpoints" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "events" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responseStatus" INTEGER,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_outbox" (
    "id" BIGSERIAL NOT NULL,
    "shopId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_sites" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "publicKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_sites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "feed_sources_shopId_key" ON "feed_sources"("shopId");

-- CreateIndex
CREATE INDEX "feed_sources_status_nextFetchAt_idx" ON "feed_sources"("status", "nextFetchAt");

-- CreateIndex
CREATE UNIQUE INDEX "feed_sources_id_shopId_key" ON "feed_sources"("id", "shopId");

-- CreateIndex
CREATE INDEX "feed_runs_feedId_startedAt_idx" ON "feed_runs"("feedId", "startedAt");

-- CreateIndex
CREATE INDEX "feed_runs_shopId_idx" ON "feed_runs"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "feed_runs_id_shopId_key" ON "feed_runs"("id", "shopId");

-- CreateIndex
CREATE INDEX "feed_category_maps_shopId_idx" ON "feed_category_maps"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "feed_category_maps_id_shopId_key" ON "feed_category_maps"("id", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "feed_category_maps_feedId_feedCategory_key" ON "feed_category_maps"("feedId", "feedCategory");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_hash_key" ON "api_keys"("hash");

-- CreateIndex
CREATE INDEX "api_keys_shopId_idx" ON "api_keys"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_id_shopId_key" ON "api_keys"("id", "shopId");

-- CreateIndex
CREATE INDEX "webhook_endpoints_shopId_idx" ON "webhook_endpoints"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_endpoints_id_shopId_key" ON "webhook_endpoints"("id", "shopId");

-- CreateIndex
CREATE INDEX "webhook_deliveries_status_nextAttemptAt_idx" ON "webhook_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "webhook_deliveries_endpointId_createdAt_idx" ON "webhook_deliveries"("endpointId", "createdAt");

-- CreateIndex
CREATE INDEX "webhook_deliveries_shopId_idx" ON "webhook_deliveries"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_deliveries_id_shopId_key" ON "webhook_deliveries"("id", "shopId");

-- CreateIndex
CREATE INDEX "webhook_outbox_shopId_idx" ON "webhook_outbox"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "shop_sites_publicKey_key" ON "shop_sites"("publicKey");

-- CreateIndex
CREATE UNIQUE INDEX "shop_sites_id_shopId_key" ON "shop_sites"("id", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "shop_sites_shopId_origin_key" ON "shop_sites"("shopId", "origin");

-- AddForeignKey
ALTER TABLE "feed_sources" ADD CONSTRAINT "feed_sources_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_runs" ADD CONSTRAINT "feed_runs_feedId_shopId_fkey" FOREIGN KEY ("feedId", "shopId") REFERENCES "feed_sources"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_runs" ADD CONSTRAINT "feed_runs_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_category_maps" ADD CONSTRAINT "feed_category_maps_feedId_shopId_fkey" FOREIGN KEY ("feedId", "shopId") REFERENCES "feed_sources"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_category_maps" ADD CONSTRAINT "feed_category_maps_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_endpointId_shopId_fkey" FOREIGN KEY ("endpointId", "shopId") REFERENCES "webhook_endpoints"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_outbox" ADD CONSTRAINT "webhook_outbox_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_sites" ADD CONSTRAINT "shop_sites_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------- M2.7: outbound webhook change feed (ADR 0026) ----------
-- A change that a subscribed endpoint wants writes (shopId, event, resourceId) to webhook_outbox
-- in the same transaction; the API dispatcher turns rows into signed deliveries. SECURITY
-- DEFINER: the tenant role never writes the outbox directly, and the subscription check reads
-- webhook_endpoints of that shop only.
CREATE FUNCTION webhook_subscribed(shop TEXT, ev TEXT) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM webhook_endpoints e
    WHERE e."shopId" = shop AND e."active" AND ev = ANY (e."events")
  );
$$;

CREATE FUNCTION webhook_enqueue_product() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  shop TEXT;
  product TEXT;
BEGIN
  IF TG_TABLE_NAME = 'products' THEN
    shop := NEW."shopId";
    product := NEW."id";
  ELSIF TG_OP = 'DELETE' THEN
    shop := OLD."shopId";
    product := OLD."productId";
  ELSE
    shop := NEW."shopId";
    product := NEW."productId";
  END IF;
  IF webhook_subscribed(shop, 'product.updated') THEN
    INSERT INTO webhook_outbox ("shopId", "event", "resourceId")
      VALUES (shop, 'product.updated', product);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER webhook_outbox_products AFTER INSERT OR UPDATE ON "products"
  FOR EACH ROW EXECUTE FUNCTION webhook_enqueue_product();
CREATE TRIGGER webhook_outbox_variants AFTER INSERT OR UPDATE OR DELETE ON "variants"
  FOR EACH ROW EXECUTE FUNCTION webhook_enqueue_product();

-- A seller's AI job (studio, photoshoot, identity pack) reached a final status.
CREATE FUNCTION webhook_enqueue_job() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW."shopId" IS NOT NULL
     AND NEW."status" IN ('SUCCEEDED', 'NEEDS_REVIEW', 'FAILED', 'CANCELED')
     AND NEW."status" IS DISTINCT FROM OLD."status"
     AND (NEW."type"::text LIKE 'STUDIO\_%' OR NEW."type"::text IN ('PHOTOSHOOT_SHOT', 'IDENTITY_PACK_CREATE'))
     AND webhook_subscribed(NEW."shopId", 'job.completed') THEN
    INSERT INTO webhook_outbox ("shopId", "event", "resourceId")
      VALUES (NEW."shopId", 'job.completed', NEW."id");
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER webhook_outbox_jobs AFTER UPDATE OF "status" ON "jobs"
  FOR EACH ROW EXECUTE FUNCTION webhook_enqueue_job();

REVOKE ALL ON FUNCTION webhook_subscribed(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION webhook_enqueue_product() FROM PUBLIC;
REVOKE ALL ON FUNCTION webhook_enqueue_job() FROM PUBLIC;

-- Row-Level Security (CLAUDE.md rule 3) on the new tables with shopId.
ALTER TABLE "feed_sources" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "feed_sources" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "feed_runs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "feed_runs" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "feed_category_maps" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "feed_category_maps" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "api_keys" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "api_keys" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "webhook_endpoints" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "webhook_endpoints" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "webhook_deliveries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "webhook_deliveries" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "webhook_outbox" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "webhook_outbox" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "shop_sites" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "shop_sites" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
