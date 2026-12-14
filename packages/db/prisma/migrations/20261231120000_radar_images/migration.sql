-- ADR 0051: product photos of radar shops, fetched once and turned into a 400 px WebP by the worker.
CREATE TABLE "radar_images" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "rawKey" TEXT,
    "thumbKey" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readyAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "radar_images_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radar_images_status_check" CHECK ("status" IN ('PENDING', 'READY', 'FAILED')),
    CONSTRAINT "radar_images_url_check" CHECK ("imageUrl" LIKE 'https://%'),
    -- READY has its public file and size; PENDING its raw file.
    CONSTRAINT "radar_images_ready_check" CHECK (
      "status" <> 'READY' OR ("thumbKey" IS NOT NULL AND "width" > 0 AND "height" > 0)
    ),
    CONSTRAINT "radar_images_pending_check" CHECK ("status" <> 'PENDING' OR "rawKey" IS NOT NULL)
);

CREATE INDEX "radar_images_status_createdAt_idx" ON "radar_images"("status", "createdAt");
CREATE INDEX "radar_images_lastSeenAt_idx" ON "radar_images"("lastSeenAt");

ALTER TABLE "radar_images" ADD CONSTRAINT "radar_images_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "radar_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
