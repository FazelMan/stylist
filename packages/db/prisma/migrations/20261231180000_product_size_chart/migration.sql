-- ADR 0076: the seller's size table as imported (JSON, validated by productSizeChartSchema).
ALTER TABLE "products" ADD COLUMN "sizeChart" JSONB;
