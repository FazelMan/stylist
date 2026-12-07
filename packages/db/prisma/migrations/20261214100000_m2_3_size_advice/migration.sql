-- M2.3 size advice (ADR 0022): the advisor's suggestion on an order, never body measurements.
ALTER TABLE "order_intents" ADD COLUMN "adviceSize" TEXT,
ADD COLUMN "adviceConfidence" TEXT;
