-- ADR 0047: market radar of the central console. Platform data, not tenant data (no shopId):
-- public product data of other apparel shops, read politely (robots.txt, 1.5 s apart) and kept
-- 6 hours. Never part of the shoppers' catalog, public search or any public API.

-- CreateTable
CREATE TABLE "radar_sources" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "sitemapUrl" TEXT,
    "productPattern" TEXT,
    "priceUnit" TEXT NOT NULL DEFAULT 'RIAL',
    "noPrice" BOOLEAN NOT NULL DEFAULT false,
    "defaultGender" "Gender",
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "maxItems" INTEGER NOT NULL DEFAULT 300,
    "lastRunAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastError" TEXT,
    "lastItemCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "radar_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "radar_items" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleNorm" TEXT NOT NULL,
    "category" TEXT,
    "gender" "Gender",
    "colors" TEXT[],
    "sizes" TEXT[],
    "priceRial" BIGINT,
    "regularRial" BIGINT,
    "inStock" BOOLEAN,
    "imageUrl" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "radar_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "radar_runs" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "actorUserId" TEXT,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "pagesFetched" INTEGER NOT NULL DEFAULT 0,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "skippedByRobots" INTEGER NOT NULL DEFAULT 0,
    "failedPages" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "radar_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "radar_sources_domain_key" ON "radar_sources"("domain");

-- CreateIndex
CREATE INDEX "radar_items_expiresAt_idx" ON "radar_items"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "radar_items_sourceId_url_key" ON "radar_items"("sourceId", "url");

-- CreateIndex
CREATE INDEX "radar_runs_sourceId_startedAt_idx" ON "radar_runs"("sourceId", "startedAt");

-- AddForeignKey
ALTER TABLE "radar_items" ADD CONSTRAINT "radar_items_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "radar_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "radar_runs" ADD CONSTRAINT "radar_runs_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "radar_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "radar_sources" ADD CONSTRAINT "radar_sources_method_check"
  CHECK ("method" IN ('SITEMAP_JSONLD', 'WC_STORE_API'));
ALTER TABLE "radar_sources" ADD CONSTRAINT "radar_sources_price_unit_check"
  CHECK ("priceUnit" IN ('RIAL', 'TOMAN'));
ALTER TABLE "radar_sources" ADD CONSTRAINT "radar_sources_base_url_check"
  CHECK ("baseUrl" ~ '^https://[a-z0-9.-]+$');
ALTER TABLE "radar_sources" ADD CONSTRAINT "radar_sources_max_items_check"
  CHECK ("maxItems" BETWEEN 1 AND 2000);
ALTER TABLE "radar_runs" ADD CONSTRAINT "radar_runs_trigger_check"
  CHECK ("trigger" IN ('SCHEDULE', 'MANUAL'));
ALTER TABLE "radar_runs" ADD CONSTRAINT "radar_runs_status_check"
  CHECK ("status" IN ('RUNNING', 'OK', 'PARTIAL', 'FAILED', 'SKIPPED'));
ALTER TABLE "radar_items" ADD CONSTRAINT "radar_items_price_check"
  CHECK (("priceRial" IS NULL OR "priceRial" > 0) AND ("regularRial" IS NULL OR "regularRial" > 0));

-- The owner's list (1405/09/23). Each site was checked by hand on 2026-12-14 (ADR 0047 table):
-- method, product URL pattern, and what its JSON-LD «IRR» really means (compared with the price
-- shown on the page). Sites without readable public data stay listed, disabled, with the reason.
INSERT INTO "radar_sources"
  ("id", "name", "domain", "baseUrl", "method", "sitemapUrl", "productPattern", "priceUnit",
   "noPrice", "defaultGender", "enabled", "note", "updatedAt")
VALUES
  ('radar_celebon', 'سله‌بن', 'celebon.ir', 'https://www.celebon.ir', 'SITEMAP_JSONLD', NULL,
   '^/product/[^/]+/?$', 'RIAL', false, NULL, true, NULL, CURRENT_TIMESTAMP),
  ('radar_patanjameh', 'پاتن جامه', 'patanjameh.ir', 'https://patanjameh.ir', 'SITEMAP_JSONLD',
   NULL, '^/product/gi-[0-9]+/pi-[0-9]+', 'RIAL', false, NULL, true, NULL, CURRENT_TIMESTAMP),
  ('radar_lcman', 'ال‌سی‌من', 'lc-man.com', 'https://www.lc-man.com', 'SITEMAP_JSONLD', NULL,
   '^/product/[0-9]+/', 'TOMAN', false, 'MALE', true, NULL, CURRENT_TIMESTAMP),
  ('radar_serge', 'سرژه', 'sergestyle.com', 'https://www.sergestyle.com', 'SITEMAP_JSONLD',
   'https://www.sergestyle.com/sitemap/product.xml', '^/product/[^/]+$', 'TOMAN', false, 'FEMALE',
   true, NULL, CURRENT_TIMESTAMP),
  ('radar_nillmary', 'نیلماری', 'nillmary.ir', 'https://nillmary.ir', 'SITEMAP_JSONLD', NULL,
   '^/product\.php\?slug=', 'RIAL', false, 'FEMALE', true, NULL, CURRENT_TIMESTAMP),
  ('radar_bodyspinner', 'بادی اسپینر', 'bodyspinner.co', 'https://bodyspinner.co',
   'SITEMAP_JSONLD', NULL, '^/fa/[^/]+/[^/]+/[0-9]+$', 'RIAL', false, NULL, true, NULL,
   CURRENT_TIMESTAMP),
  ('radar_sarak', 'سارک', 'sarak-co.com', 'https://sarak-co.com', 'SITEMAP_JSONLD', NULL,
   '^/product/[^/]+$', 'RIAL', true, NULL, true,
   'قیمت JSON-LD این سایت به دلار و نادرست است؛ فقط موجودی و نام خوانده می‌شود.',
   CURRENT_TIMESTAMP),
  ('radar_narianco', 'ناریان', 'narianco.com', 'https://narianco.com', 'WC_STORE_API', NULL,
   NULL, 'RIAL', false, 'FEMALE', true, NULL, CURRENT_TIMESTAMP),
  ('radar_salian', 'سالیان', 'salian.com', 'https://www.salian.com', 'SITEMAP_JSONLD', NULL,
   NULL, 'RIAL', false, NULL, false,
   'سایت پشت صفحهٔ چالش ضدربات است؛ عبور از آن مجاز نیست.', CURRENT_TIMESTAMP),
  ('radar_siawood', 'سیاوود', 'siawood.ir', 'https://siawood.ir', 'SITEMAP_JSONLD', NULL, NULL,
   'RIAL', false, NULL, false, 'سایت به درخواست عمومی پاسخ 403 می‌دهد.', CURRENT_TIMESTAMP),
  ('radar_tanedorost', 'تن درست', 'tanedorost.com', 'https://www.tanedorost.com',
   'SITEMAP_JSONLD', NULL, NULL, 'RIAL', false, NULL, false,
   'گواهی TLS سایت معتبر نیست؛ بررسی TLS خاموش نمی‌شود.', CURRENT_TIMESTAMP),
  ('radar_webpoosh', 'وب‌پوش', 'webpoosh.com', 'https://www.webpoosh.com', 'SITEMAP_JSONLD',
   NULL, NULL, 'RIAL', false, 'MALE', false,
   'sitemap نشانی محصول ندارد و صفحهٔ محصول دادهٔ ساخت‌یافته ندارد.', CURRENT_TIMESTAMP),
  ('radar_sols', 'ثلث', 'solswear.com', 'https://solswear.com', 'SITEMAP_JSONLD', NULL,
   NULL, 'RIAL', false, 'MALE', false, 'دامنه در دسترس نبود.', CURRENT_TIMESTAMP),
  ('radar_ecut', 'ایکات', 'ecut.shop', 'https://ecut.shop', 'SITEMAP_JSONLD', NULL,
   '^/product/[^/]+$', 'RIAL', false, 'MALE', false,
   'صفحهٔ محصول JSON-LD ندارد (ecut.ir به ecut.shop می‌رود).', CURRENT_TIMESTAMP),
  ('radar_jamee', 'جامعه', 'jamee.co', 'https://jamee.co', 'SITEMAP_JSONLD', NULL, NULL, 'RIAL',
   false, 'MALE', false, 'محصولی روی سایت منتشر نشده است.', CURRENT_TIMESTAMP),
  ('radar_tulika', 'تولیکا', 'tulikamode.com', 'https://www.tulikamode.com', 'SITEMAP_JSONLD',
   NULL, '^/product/[0-9]+/', 'RIAL', false, 'FEMALE', false,
   'صفحهٔ محصول JSON-LD ندارد.', CURRENT_TIMESTAMP),
  ('radar_ziboo', 'زیبو', 'ziboo.com', 'https://www.ziboo.com', 'SITEMAP_JSONLD', NULL, NULL,
   'RIAL', false, 'FEMALE', false,
   'ziboo.com فروشگاهی کانادایی با قیمت دلار کانادا است؛ دامنهٔ ایرانی برند معلوم نیست.',
   CURRENT_TIMESTAMP);
