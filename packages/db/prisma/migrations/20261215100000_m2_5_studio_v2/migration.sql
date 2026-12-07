-- M2.5 studio v2 (ADR 0024): three new studio job types and the shop's brand persona.
ALTER TYPE "JobType" ADD VALUE 'STUDIO_GARMENT_EXTRACT';
ALTER TYPE "JobType" ADD VALUE 'STUDIO_RESTYLE';
ALTER TYPE "JobType" ADD VALUE 'STUDIO_RACK';

ALTER TABLE "brand_kits" ADD COLUMN "identityPackId" TEXT;
ALTER TABLE "brand_kits" ADD CONSTRAINT "brand_kits_identityPackId_shopId_fkey" FOREIGN KEY ("identityPackId", "shopId") REFERENCES "identity_packs"("id", "shopId") ON DELETE RESTRICT ON UPDATE CASCADE;
