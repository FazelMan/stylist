-- ADR 0086: voice search. UNLOGGED on purpose: a shopper's recording never reaches the WAL (so no
-- replica or point-in-time backup), and a crash empties the table. Rows live for seconds.
CREATE TYPE "VoiceSearchStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED');

CREATE UNLOGGED TABLE "voice_searches" (
    "id" TEXT NOT NULL,
    "status" "VoiceSearchStatus" NOT NULL DEFAULT 'QUEUED',
    "audio" BYTEA,
    "text" TEXT,
    "language" TEXT,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "voice_searches_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "voice_searches_status_createdAt_idx" ON "voice_searches"("status", "createdAt");
