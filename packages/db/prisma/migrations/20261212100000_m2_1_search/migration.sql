-- CreateEnum
CREATE TYPE "ClusterCandidateStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "media" ADD COLUMN     "phash" TEXT;

-- CreateTable
CREATE TABLE "search_outbox" (
    "id" BIGSERIAL NOT NULL,
    "productId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_clusters" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_clusters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_cluster_members" (
    "clusterId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,

    CONSTRAINT "product_cluster_members_pkey" PRIMARY KEY ("clusterId","productId")
);

-- CreateTable
CREATE TABLE "product_cluster_candidates" (
    "id" TEXT NOT NULL,
    "productAId" TEXT NOT NULL,
    "productBId" TEXT NOT NULL,
    "hamming" INTEGER NOT NULL,
    "titleSimilarity" DOUBLE PRECISION NOT NULL,
    "status" "ClusterCandidateStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_cluster_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_logs" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "query" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "resultCount" INTEGER NOT NULL,
    "tookMs" INTEGER NOT NULL,
    "clickedProduct" TEXT,
    "clickedPosition" INTEGER,
    "clickedAt" TIMESTAMP(3),

    CONSTRAINT "search_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "search_outbox_at_idx" ON "search_outbox"("at");

-- CreateIndex
CREATE UNIQUE INDEX "product_cluster_members_productId_key" ON "product_cluster_members"("productId");

-- CreateIndex
CREATE INDEX "product_cluster_members_shopId_idx" ON "product_cluster_members"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "product_cluster_members_productId_shopId_key" ON "product_cluster_members"("productId", "shopId");

-- CreateIndex
CREATE INDEX "product_cluster_candidates_status_createdAt_idx" ON "product_cluster_candidates"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "product_cluster_candidates_productAId_productBId_key" ON "product_cluster_candidates"("productAId", "productBId");

-- CreateIndex
CREATE INDEX "search_logs_at_idx" ON "search_logs"("at");

-- AddForeignKey
ALTER TABLE "search_outbox" ADD CONSTRAINT "search_outbox_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_cluster_members" ADD CONSTRAINT "product_cluster_members_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "product_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_cluster_members" ADD CONSTRAINT "product_cluster_members_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_cluster_members" ADD CONSTRAINT "product_cluster_members_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------- M2.1: search index change feed ----------
-- Every change that can alter a product's search document writes (productId, shopId) to
-- search_outbox in the same transaction. The API indexer drains it (docs/phases M2.1, ADR 0020).
-- SECURITY DEFINER: the tenant role (stylist_app) never writes the outbox directly, and the
-- trigger still fires for its changes.
CREATE FUNCTION search_enqueue_product() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'products' THEN
    IF TG_OP = 'DELETE' THEN
      INSERT INTO search_outbox ("productId", "shopId") VALUES (OLD."id", OLD."shopId");
    ELSE
      INSERT INTO search_outbox ("productId", "shopId") VALUES (NEW."id", NEW."shopId");
    END IF;
  ELSE
    IF TG_OP <> 'INSERT' AND OLD."productId" IS NOT NULL THEN
      INSERT INTO search_outbox ("productId", "shopId") VALUES (OLD."productId", OLD."shopId");
    END IF;
    IF TG_OP <> 'DELETE' AND NEW."productId" IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW."productId" IS DISTINCT FROM OLD."productId") THEN
      INSERT INTO search_outbox ("productId", "shopId") VALUES (NEW."productId", NEW."shopId");
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER search_outbox_products AFTER INSERT OR UPDATE OR DELETE ON "products"
  FOR EACH ROW EXECUTE FUNCTION search_enqueue_product();
CREATE TRIGGER search_outbox_variants AFTER INSERT OR UPDATE OR DELETE ON "variants"
  FOR EACH ROW EXECUTE FUNCTION search_enqueue_product();
CREATE TRIGGER search_outbox_attributes AFTER INSERT OR UPDATE OR DELETE ON "product_attributes"
  FOR EACH ROW EXECUTE FUNCTION search_enqueue_product();
CREATE TRIGGER search_outbox_measurements AFTER INSERT OR UPDATE OR DELETE ON "garment_measurements"
  FOR EACH ROW EXECUTE FUNCTION search_enqueue_product();
CREATE TRIGGER search_outbox_media AFTER INSERT OR UPDATE OR DELETE ON "media"
  FOR EACH ROW EXECUTE FUNCTION search_enqueue_product();

-- A shop's status, name or slug is part of every product document of the shop.
CREATE FUNCTION search_enqueue_shop() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" OR NEW."name" IS DISTINCT FROM OLD."name"
     OR NEW."slug" IS DISTINCT FROM OLD."slug" OR NEW."city" IS DISTINCT FROM OLD."city" THEN
    INSERT INTO search_outbox ("productId", "shopId")
      SELECT p."id", p."shopId" FROM products p WHERE p."shopId" = NEW."id";
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER search_outbox_shops AFTER UPDATE ON "shops"
  FOR EACH ROW EXECUTE FUNCTION search_enqueue_shop();

REVOKE ALL ON FUNCTION search_enqueue_product() FROM PUBLIC;
REVOKE ALL ON FUNCTION search_enqueue_shop() FROM PUBLIC;

GRANT USAGE ON SEQUENCE "search_outbox_id_seq" TO stylist_app;
GRANT USAGE ON SEQUENCE "search_logs_id_seq" TO stylist_app;

-- Row-Level Security (CLAUDE.md rule 3) on the two new tables with shopId.
ALTER TABLE "search_outbox" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "search_outbox" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));

ALTER TABLE "product_cluster_members" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "product_cluster_members" TO stylist_app
  USING ("shopId" = current_setting('app.shop_id', true))
  WITH CHECK ("shopId" = current_setting('app.shop_id', true));
