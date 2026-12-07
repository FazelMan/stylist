-- CreateEnum
CREATE TYPE "VisualSearchStatus" AS ENUM ('UPLOADING', 'QUEUED', 'RUNNING', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "media" ADD COLUMN     "embedding" REAL[],
ADD COLUMN     "embeddingModel" TEXT;

-- CreateTable
CREATE TABLE "visual_searches" (
    "id" TEXT NOT NULL,
    "status" "VisualSearchStatus" NOT NULL DEFAULT 'UPLOADING',
    "imageKey" TEXT,
    "garments" JSONB,
    "model" TEXT,
    "errorCode" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visual_searches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visual_searches_status_createdAt_idx" ON "visual_searches"("status", "createdAt");

-- CreateIndex
CREATE INDEX "visual_searches_expiresAt_idx" ON "visual_searches"("expiresAt");
