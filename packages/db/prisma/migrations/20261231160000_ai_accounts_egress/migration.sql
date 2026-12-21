-- ADR 0075: provider accounts (keys in Vault only), outbound proxies run by sing-box (links in
-- Vault only). Platform tables: no shopId, no tenant policy.
-- CreateEnum
CREATE TYPE "AiAccountStrategy" AS ENUM ('PRIORITY', 'ROUND_ROBIN');

-- CreateEnum
CREATE TYPE "EgressMode" AS ENUM ('AUTO', 'MANUAL');

-- AlterTable
ALTER TABLE "generation_traces" ADD COLUMN     "accountId" TEXT;

-- CreateTable
CREATE TABLE "ai_accounts" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priority" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "pausedUntil" TIMESTAMP(3),
    "pauseReason" TEXT,
    "fingerprint" TEXT NOT NULL,
    "maskedKey" TEXT NOT NULL,
    "health" TEXT NOT NULL DEFAULT 'unknown',
    "healthMessage" TEXT,
    "freeUsable" BOOLEAN,
    "paidUsable" BOOLEAN,
    "balanceMicroUsd" BIGINT,
    "reservedMicroUsd" BIGINT,
    "spentMicroUsd" BIGINT,
    "rpm" INTEGER,
    "plan" TEXT,
    "planExpiresAt" TIMESTAMP(3),
    "quotaLimit" BIGINT,
    "quotaRemaining" BIGINT,
    "quotaResetsAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastFailAt" TIMESTAMP(3),
    "cooldownUntil" TIMESTAMP(3),
    "cooldownReason" TEXT,
    "freeCooldownUntil" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_provider_policies" (
    "provider" TEXT NOT NULL,
    "strategy" "AiAccountStrategy" NOT NULL DEFAULT 'PRIORITY',
    "lowBalanceMicroUsd" BIGINT NOT NULL DEFAULT 2000000,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_provider_policies_pkey" PRIMARY KEY ("provider")
);

-- CreateTable
CREATE TABLE "egress_proxies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "autoEnabled" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "removedAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "egress_proxies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "egress_health" (
    "proxyId" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "okCount" INTEGER NOT NULL,
    "targetCount" INTEGER NOT NULL,
    "latencyMs" INTEGER,
    "error" TEXT,
    "targets" JSONB NOT NULL,
    "samples" JSONB NOT NULL,

    CONSTRAINT "egress_health_pkey" PRIMARY KEY ("proxyId")
);

-- CreateTable
CREATE TABLE "egress_runtime" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "mode" "EgressMode" NOT NULL DEFAULT 'AUTO',
    "selectedProxyId" TEXT,
    "selectedAt" TIMESTAMP(3),
    "selectedReason" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "checkRequestedAt" TIMESTAMP(3),
    "switches" JSONB NOT NULL DEFAULT '[]',
    "configErrors" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "egress_runtime_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "egress_dns_sets" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "servers" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "egress_dns_sets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_accounts_provider_priority_idx" ON "ai_accounts"("provider", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "ai_accounts_provider_fingerprint_key" ON "ai_accounts"("provider", "fingerprint");

-- CreateIndex
CREATE INDEX "generation_traces_accountId_createdAt_idx" ON "generation_traces"("accountId", "createdAt");

-- AddForeignKey
ALTER TABLE "egress_health" ADD CONSTRAINT "egress_health_proxyId_fkey" FOREIGN KEY ("proxyId") REFERENCES "egress_proxies"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A name once per live proxy; at most one manually active proxy; at most one active DNS set.
CREATE UNIQUE INDEX "egress_proxies_name_live_key" ON "egress_proxies"("name") WHERE "removedAt" IS NULL;
CREATE UNIQUE INDEX "egress_proxies_one_active_key" ON "egress_proxies"("active") WHERE "active" AND "removedAt" IS NULL;
CREATE UNIQUE INDEX "egress_dns_sets_one_active_key" ON "egress_dns_sets"("active") WHERE "active";
-- The runtime is a single row.
ALTER TABLE "egress_runtime" ADD CONSTRAINT "egress_runtime_single_row" CHECK ("id" = 1);
INSERT INTO "egress_runtime" ("id") VALUES (1) ON CONFLICT DO NOTHING;
-- Money of a provider is never negative in our records except a provider-reported debt balance.
ALTER TABLE "ai_provider_policies" ADD CONSTRAINT "ai_provider_policies_low_nonneg" CHECK ("lowBalanceMicroUsd" >= 0);
ALTER TABLE "ai_provider_policies" ADD CONSTRAINT "ai_provider_policies_known" CHECK ("provider" ~ '^[a-z][a-z0-9_]{1,31}$');
ALTER TABLE "ai_accounts" ADD CONSTRAINT "ai_accounts_provider_shape" CHECK ("provider" ~ '^[a-z][a-z0-9_]{1,31}$');
ALTER TABLE "egress_proxies" ADD CONSTRAINT "egress_proxies_port_range" CHECK ("port" BETWEEN 1 AND 65535);
