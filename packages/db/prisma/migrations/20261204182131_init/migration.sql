-- CreateEnum
CREATE TYPE "ShopRole" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');

-- CreateEnum
CREATE TYPE "ShopStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "Messenger" AS ENUM ('WHATSAPP', 'TELEGRAM', 'BALE', 'EITAA', 'RUBIKA', 'PHONE', 'INSTAGRAM');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('FEMALE', 'MALE', 'UNISEX');

-- CreateEnum
CREATE TYPE "AgeGroup" AS ENUM ('ADULT', 'TEEN', 'KIDS');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProductSource" AS ENUM ('NATIVE', 'WOOCOMMERCE');

-- CreateEnum
CREATE TYPE "GarmentKind" AS ENUM ('TOP', 'BOTTOM', 'ONE_PIECE', 'OUTERWEAR', 'FULL_SET', 'ACCESSORY', 'OTHER');

-- CreateEnum
CREATE TYPE "DataSource" AS ENUM ('MERCHANT_MEASURED', 'MERCHANT_DECLARED', 'SIZE_CHART', 'AI_EXTRACTED', 'USER_FEEDBACK', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('ORIGINAL', 'GENERATED');

-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "PersonaSource" AS ENUM ('SYNTHETIC', 'UPLOADED_CONSENTED');

-- CreateEnum
CREATE TYPE "JobType" AS ENUM ('STUDIO_DRESS', 'STUDIO_PRODUCT_SHOT', 'STUDIO_MODEL_CREATE', 'CONSUMER_TRYON', 'ENRICH_ATTRIBUTES', 'PHOTOSHOOT_SHOT', 'IDENTITY_PACK_CREATE');

-- CreateEnum
CREATE TYPE "ShotType" AS ENUM ('FRONT_FULL', 'BACK_FULL', 'THREE_QUARTER', 'HALF_BODY', 'DETAIL_CLOSEUP');

-- CreateEnum
CREATE TYPE "GarmentPhotoRole" AS ENUM ('FRONT', 'BACK', 'DETAIL', 'COLOR_REFERENCE');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'NEEDS_REVIEW', 'SUCCEEDED', 'FAILED', 'CANCELED');

-- CreateEnum
CREATE TYPE "PhotoshootBatchStatus" AS ENUM ('DRAFT', 'CHECKED', 'RUNNING', 'REVIEW', 'DONE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "ConnStatus" AS ENUM ('PENDING', 'ACTIVE', 'ERROR', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('USER', 'SUPPORT', 'SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "WalletOwner" AS ENUM ('SHOP', 'USER');

-- CreateEnum
CREATE TYPE "LedgerKind" AS ENUM ('PURCHASE', 'PLAN_MONTHLY', 'AUTO_GRANT', 'ADMIN_GRANT', 'ADMIN_DEDUCT', 'RESERVE', 'CAPTURE', 'RELEASE', 'EXPIRE', 'REVERSAL');

-- CreateEnum
CREATE TYPE "LotSource" AS ENUM ('PURCHASE', 'PLAN_MONTHLY', 'AUTO_GRANT', 'ADMIN_GRANT');

-- CreateEnum
CREATE TYPE "GrantReason" AS ENUM ('PROMO', 'COMPENSATION', 'PARTNERSHIP', 'TEST', 'CORRECTION', 'OTHER');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('DRAFT', 'PREVIEWED', 'RUNNING', 'DONE', 'FAILED', 'REVERSED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT,
    "platformRole" "PlatformRole" NOT NULL DEFAULT 'USER',
    "totpSecretEnc" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "replacedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shops" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "logoKey" TEXT,
    "brandColor" TEXT,
    "bio" TEXT,
    "city" TEXT,
    "status" "ShopStatus" NOT NULL DEFAULT 'DRAFT',
    "tryOnEnabled" BOOLEAN NOT NULL DEFAULT false,
    "tryOnMonthlyCap" INTEGER NOT NULL DEFAULT 200,
    "showAiBadgeOnProductPhotos" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_members" (
    "shopId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "ShopRole" NOT NULL,

    CONSTRAINT "shop_members_pkey" PRIMARY KEY ("shopId","userId")
);

-- CreateTable
CREATE TABLE "messenger_channels" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "type" "Messenger" NOT NULL,
    "value" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "messenger_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" TEXT NOT NULL,
    "nameFa" TEXT NOT NULL,
    "parentId" TEXT,
    "garmentKind" "GarmentKind" NOT NULL,
    "consumerTryOnAllowed" BOOLEAN NOT NULL,
    "measurementKeys" TEXT[],

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "categoryId" TEXT NOT NULL,
    "gender" "Gender" NOT NULL,
    "ageGroup" "AgeGroup" NOT NULL DEFAULT 'ADULT',
    "status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
    "source" "ProductSource" NOT NULL DEFAULT 'NATIVE',
    "externalId" TEXT,
    "modelHeightCm" INTEGER,
    "modelWearsSize" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_attributes" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "source" "DataSource" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "verifiedAt" TIMESTAMP(3),

    CONSTRAINT "product_attributes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "variants" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "sku" TEXT,
    "colorName" TEXT NOT NULL,
    "colorHex" TEXT,
    "size" TEXT NOT NULL,
    "sizeSystem" TEXT NOT NULL DEFAULT 'ALPHA',
    "priceRial" BIGINT NOT NULL,
    "compareAtRial" BIGINT,
    "stock" INTEGER,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "externalId" TEXT,

    CONSTRAINT "variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "garment_measurements" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "valueCm" DECIMAL(6,1) NOT NULL,
    "source" "DataSource" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "garment_measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT,
    "colorName" TEXT,
    "kind" "MediaKind" NOT NULL,
    "status" "MediaStatus" NOT NULL DEFAULT 'PENDING',
    "storageKey" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "jobId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "model_personas" (
    "id" TEXT NOT NULL,
    "shopId" TEXT,
    "name" TEXT NOT NULL,
    "imageKey" TEXT NOT NULL,
    "gender" "Gender" NOT NULL,
    "heightCm" INTEGER,
    "description" TEXT,
    "source" "PersonaSource" NOT NULL,
    "consentKey" TEXT,
    "consentExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "model_personas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity_packs" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "personaId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PersonaSource" NOT NULL,
    "refImageKeys" TEXT[],
    "heightCm" INTEGER NOT NULL,
    "sizeLabel" TEXT,
    "consentKey" TEXT,
    "consentExpiresAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "identity_packs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_kits" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "styleRefKeys" TEXT[],
    "background" JSONB NOT NULL,
    "lighting" TEXT NOT NULL,
    "aspectRatio" TEXT NOT NULL,
    "outputWidthPx" INTEGER NOT NULL DEFAULT 2000,
    "headroomPct" INTEGER NOT NULL DEFAULT 8,
    "grainLevel" INTEGER NOT NULL DEFAULT 2,
    "shotList" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brand_kits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "garment_photos" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "colorName" TEXT,
    "role" "GarmentPhotoRole" NOT NULL,
    "mediaId" TEXT NOT NULL,
    "colorTarget" TEXT,

    CONSTRAINT "garment_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photoshoot_batches" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "identityPackId" TEXT NOT NULL,
    "productIds" TEXT[],
    "shotTypes" "ShotType"[],
    "status" "PhotoshootBatchStatus" NOT NULL DEFAULT 'DRAFT',
    "preflight" JSONB,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "photoshoot_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "type" "JobType" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "input" JSONB NOT NULL,
    "provider" TEXT,
    "providerModel" TEXT,
    "providerJobId" TEXT,
    "costCredits" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "lockedUntil" TIMESTAMP(3),
    "qc" JSONB,
    "outputKeys" TEXT[],
    "errorCode" TEXT,
    "idempotencyKey" TEXT,
    "createdByUserId" TEXT,
    "shopperSessionId" TEXT,
    "photoshootBatchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_accounts" (
    "id" TEXT NOT NULL,
    "ownerType" "WalletOwner" NOT NULL,
    "shopId" TEXT,
    "userId" TEXT,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "frozen" BOOLEAN NOT NULL DEFAULT false,
    "frozenReason" TEXT,
    "lowBalanceAt" INTEGER NOT NULL DEFAULT 20,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_lots" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "source" "LotSource" NOT NULL,
    "amount" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "grantId" TEXT,
    "paymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_ledger" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "kind" "LedgerKind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "lotAllocations" JSONB,
    "jobId" TEXT,
    "paymentId" TEXT,
    "grantId" TEXT,
    "batchId" TEXT,
    "balanceAfter" INTEGER NOT NULL,
    "reservedAfter" INTEGER NOT NULL,
    "noteFa" TEXT,
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_grants" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reasonCode" "GrantReason" NOT NULL,
    "reasonText" TEXT NOT NULL,
    "recipientNote" TEXT,
    "expiresAt" TIMESTAMP(3),
    "batchId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grant_batches" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "selector" JSONB NOT NULL,
    "amount" INTEGER,
    "expiresAt" TIMESTAMP(3),
    "reasonCode" "GrantReason" NOT NULL,
    "reasonText" TEXT NOT NULL,
    "recipientNote" TEXT,
    "status" "BatchStatus" NOT NULL DEFAULT 'DRAFT',
    "previewCount" INTEGER,
    "previewTotal" INTEGER,
    "doneCount" INTEGER NOT NULL DEFAULT 0,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "grant_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auto_grant_rules" (
    "id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "ownerType" "WalletOwner" NOT NULL,
    "amount" INTEGER NOT NULL,
    "expiresInDays" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auto_grant_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "code" TEXT NOT NULL,
    "nameFa" TEXT NOT NULL,
    "priceRialMonthly" BIGINT NOT NULL,
    "monthlyCredits" INTEGER NOT NULL,
    "discountPct" INTEGER NOT NULL DEFAULT 0,
    "features" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "planCode" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "amountRial" BIGINT NOT NULL,
    "credits" INTEGER NOT NULL,
    "planCode" TEXT,
    "gateway" TEXT NOT NULL,
    "authority" TEXT,
    "refId" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shopper_sessions" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipHash" TEXT NOT NULL,

    CONSTRAINT "shopper_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shopper_photos" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "shopper_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_intents" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "channel" "Messenger" NOT NULL,
    "sessionId" TEXT,
    "afterTryOn" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "woo_connections" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "siteUrl" TEXT NOT NULL,
    "consumerKeyEnc" TEXT NOT NULL,
    "consumerSecretEnc" TEXT NOT NULL,
    "webhookSecretEnc" TEXT NOT NULL,
    "status" "ConnStatus" NOT NULL DEFAULT 'PENDING',
    "pluginVersion" TEXT,
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "woo_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_runs" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "counts" JSONB NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "sync_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "resourceModifiedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "abuse_reports" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "abuse_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "shopId" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "model_catalog" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "outputModality" TEXT NOT NULL,
    "supportsImageIn" BOOLEAN NOT NULL,
    "supportsMask" BOOLEAN NOT NULL DEFAULT false,
    "maxRefImages" INTEGER,
    "params" JSONB NOT NULL,
    "pricing" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "model_catalog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_tokenHash_key" ON "auth_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "auth_sessions_userId_idx" ON "auth_sessions"("userId");

-- CreateIndex
CREATE INDEX "auth_sessions_familyId_idx" ON "auth_sessions"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "shops_slug_key" ON "shops"("slug");

-- CreateIndex
CREATE INDEX "messenger_channels_shopId_idx" ON "messenger_channels"("shopId");

-- CreateIndex
CREATE INDEX "products_shopId_status_idx" ON "products"("shopId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "products_id_shopId_key" ON "products"("id", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "products_shopId_source_externalId_key" ON "products"("shopId", "source", "externalId");

-- CreateIndex
CREATE INDEX "product_attributes_shopId_idx" ON "product_attributes"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "product_attributes_productId_key_key" ON "product_attributes"("productId", "key");

-- CreateIndex
CREATE INDEX "variants_productId_idx" ON "variants"("productId");

-- CreateIndex
CREATE INDEX "variants_shopId_idx" ON "variants"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "variants_id_shopId_key" ON "variants"("id", "shopId");

-- CreateIndex
CREATE INDEX "garment_measurements_shopId_idx" ON "garment_measurements"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "garment_measurements_productId_size_key_key" ON "garment_measurements"("productId", "size", "key");

-- CreateIndex
CREATE INDEX "media_productId_status_idx" ON "media"("productId", "status");

-- CreateIndex
CREATE INDEX "media_shopId_idx" ON "media"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "media_id_shopId_key" ON "media"("id", "shopId");

-- CreateIndex
CREATE INDEX "model_personas_shopId_idx" ON "model_personas"("shopId");

-- CreateIndex
CREATE INDEX "identity_packs_shopId_idx" ON "identity_packs"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "identity_packs_id_shopId_key" ON "identity_packs"("id", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "brand_kits_shopId_key" ON "brand_kits"("shopId");

-- CreateIndex
CREATE INDEX "garment_photos_productId_role_idx" ON "garment_photos"("productId", "role");

-- CreateIndex
CREATE INDEX "garment_photos_shopId_idx" ON "garment_photos"("shopId");

-- CreateIndex
CREATE INDEX "photoshoot_batches_shopId_idx" ON "photoshoot_batches"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "photoshoot_batches_id_shopId_key" ON "photoshoot_batches"("id", "shopId");

-- CreateIndex
CREATE INDEX "jobs_status_createdAt_idx" ON "jobs"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_id_shopId_key" ON "jobs"("id", "shopId");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_shopId_idempotencyKey_key" ON "jobs"("shopId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "credit_accounts_shopId_key" ON "credit_accounts"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "credit_accounts_userId_key" ON "credit_accounts"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "credit_lots_grantId_key" ON "credit_lots"("grantId");

-- CreateIndex
CREATE UNIQUE INDEX "credit_lots_paymentId_key" ON "credit_lots"("paymentId");

-- CreateIndex
CREATE INDEX "credit_lots_accountId_expiresAt_idx" ON "credit_lots"("accountId", "expiresAt");

-- CreateIndex
CREATE INDEX "credit_ledger_accountId_createdAt_idx" ON "credit_ledger"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "credit_ledger_kind_createdAt_idx" ON "credit_ledger"("kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "admin_grants_idempotencyKey_key" ON "admin_grants"("idempotencyKey");

-- CreateIndex
CREATE INDEX "subscriptions_accountId_idx" ON "subscriptions"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_authority_key" ON "payments"("authority");

-- CreateIndex
CREATE INDEX "payments_accountId_idx" ON "payments"("accountId");

-- CreateIndex
CREATE INDEX "shopper_photos_expiresAt_idx" ON "shopper_photos"("expiresAt");

-- CreateIndex
CREATE INDEX "shopper_photos_shopId_idx" ON "shopper_photos"("shopId");

-- CreateIndex
CREATE INDEX "order_intents_shopId_createdAt_idx" ON "order_intents"("shopId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "woo_connections_shopId_key" ON "woo_connections"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "woo_connections_id_shopId_key" ON "woo_connections"("id", "shopId");

-- CreateIndex
CREATE INDEX "sync_runs_shopId_idx" ON "sync_runs"("shopId");

-- CreateIndex
CREATE INDEX "webhook_events_shopId_idx" ON "webhook_events"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_connectionId_deliveryId_key" ON "webhook_events"("connectionId", "deliveryId");

-- CreateIndex
CREATE INDEX "audit_logs_shopId_createdAt_idx" ON "audit_logs"("shopId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "model_catalog_provider_modelId_key" ON "model_catalog"("provider", "modelId");

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_members" ADD CONSTRAINT "shop_members_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_members" ADD CONSTRAINT "shop_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messenger_channels" ADD CONSTRAINT "messenger_channels_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_attributes" ADD CONSTRAINT "product_attributes_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_attributes" ADD CONSTRAINT "product_attributes_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "variants" ADD CONSTRAINT "variants_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "variants" ADD CONSTRAINT "variants_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garment_measurements" ADD CONSTRAINT "garment_measurements_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garment_measurements" ADD CONSTRAINT "garment_measurements_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_jobId_shopId_fkey" FOREIGN KEY ("jobId", "shopId") REFERENCES "jobs"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_personas" ADD CONSTRAINT "model_personas_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity_packs" ADD CONSTRAINT "identity_packs_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity_packs" ADD CONSTRAINT "identity_packs_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "model_personas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_kits" ADD CONSTRAINT "brand_kits_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garment_photos" ADD CONSTRAINT "garment_photos_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garment_photos" ADD CONSTRAINT "garment_photos_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "garment_photos" ADD CONSTRAINT "garment_photos_mediaId_shopId_fkey" FOREIGN KEY ("mediaId", "shopId") REFERENCES "media"("id", "shopId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photoshoot_batches" ADD CONSTRAINT "photoshoot_batches_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photoshoot_batches" ADD CONSTRAINT "photoshoot_batches_identityPackId_shopId_fkey" FOREIGN KEY ("identityPackId", "shopId") REFERENCES "identity_packs"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_photoshootBatchId_shopId_fkey" FOREIGN KEY ("photoshootBatchId", "shopId") REFERENCES "photoshoot_batches"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_accounts" ADD CONSTRAINT "credit_accounts_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_accounts" ADD CONSTRAINT "credit_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_lots" ADD CONSTRAINT "credit_lots_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "credit_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "credit_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shopper_photos" ADD CONSTRAINT "shopper_photos_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "shopper_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shopper_photos" ADD CONSTRAINT "shopper_photos_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_intents" ADD CONSTRAINT "order_intents_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_intents" ADD CONSTRAINT "order_intents_productId_shopId_fkey" FOREIGN KEY ("productId", "shopId") REFERENCES "products"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_intents" ADD CONSTRAINT "order_intents_variantId_shopId_fkey" FOREIGN KEY ("variantId", "shopId") REFERENCES "variants"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "woo_connections" ADD CONSTRAINT "woo_connections_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_connectionId_shopId_fkey" FOREIGN KEY ("connectionId", "shopId") REFERENCES "woo_connections"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_connectionId_shopId_fkey" FOREIGN KEY ("connectionId", "shopId") REFERENCES "woo_connections"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
