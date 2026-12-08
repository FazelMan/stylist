-- M4.1 (ADR 0036): the seller's explicit permission, in the signed contract, to use its approved
-- photos and approved AI outputs for training the platform's own open models (LoRA). Recorded by
-- a SUPER_ADMIN operator only, with the contract reference; off by default. The reference and the
-- time travel together with the flag.

ALTER TABLE "shops" ADD COLUMN "trainingConsent" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "shops" ADD COLUMN "trainingConsentAt" TIMESTAMP(3);
ALTER TABLE "shops" ADD COLUMN "trainingConsentRef" TEXT;
ALTER TABLE "shops" ADD CONSTRAINT "shops_training_consent_check"
  CHECK (NOT "trainingConsent" OR ("trainingConsentAt" IS NOT NULL AND "trainingConsentRef" IS NOT NULL));
