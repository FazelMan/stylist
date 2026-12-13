-- M4.6 (ADR 0041): family and couple styling between two buyers. User data (deleted with either
-- user); no shopId, so not tenant data. Nothing is shared until the invited phone's owner accepts
-- (inviteeId and acceptedAt set together); ending the link deletes the row.

CREATE TABLE "family_links" (
    "id" TEXT NOT NULL,
    "inviterId" TEXT NOT NULL,
    "inviteePhone" TEXT NOT NULL,
    "inviteeId" TEXT,
    "relation" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),

    CONSTRAINT "family_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "family_links_relation_check" CHECK ("relation" IN ('PARTNER', 'FAMILY')),
    CONSTRAINT "family_links_accept_check" CHECK (("inviteeId" IS NULL) = ("acceptedAt" IS NULL)),
    CONSTRAINT "family_links_self_check" CHECK ("inviteeId" IS NULL OR "inviteeId" <> "inviterId")
);

CREATE UNIQUE INDEX "family_links_inviterId_inviteePhone_key" ON "family_links"("inviterId", "inviteePhone");
CREATE INDEX "family_links_inviteePhone_idx" ON "family_links"("inviteePhone");
CREATE INDEX "family_links_inviteeId_idx" ON "family_links"("inviteeId");

ALTER TABLE "family_links" ADD CONSTRAINT "family_links_inviterId_fkey"
  FOREIGN KEY ("inviterId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "family_links" ADD CONSTRAINT "family_links_inviteeId_fkey"
  FOREIGN KEY ("inviteeId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
