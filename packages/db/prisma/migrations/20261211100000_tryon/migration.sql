-- M1.9 shopper try-on: photo check job, photo status, delivery time, consent, show-count setting.
ALTER TYPE "JobType" ADD VALUE 'SHOPPER_PHOTO_CHECK';

CREATE TYPE "ShopperPhotoStatus" AS ENUM ('UPLOADING', 'CHECKING', 'APPROVED', 'REJECTED');

ALTER TABLE "shopper_photos"
  ADD COLUMN "status" "ShopperPhotoStatus" NOT NULL DEFAULT 'UPLOADING',
  ADD COLUMN "rejectReason" TEXT,
  ADD COLUMN "checkedAt" TIMESTAMP(3),
  ADD COLUMN "bytes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "contentType" TEXT NOT NULL DEFAULT 'image/jpeg';
CREATE UNIQUE INDEX "shopper_photos_id_shopId_key" ON "shopper_photos"("id", "shopId");
CREATE INDEX "shopper_photos_sessionId_idx" ON "shopper_photos"("sessionId");

ALTER TABLE "shopper_sessions" ADD COLUMN "consentAt" TIMESTAMP(3);
ALTER TABLE "jobs" ADD COLUMN "deliveredAt" TIMESTAMP(3);
ALTER TABLE "shops" ADD COLUMN "tryOnShowCount" BOOLEAN NOT NULL DEFAULT false;
