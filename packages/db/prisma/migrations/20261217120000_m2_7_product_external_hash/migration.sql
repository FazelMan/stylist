-- M2.7: content hash of the last applied feed item; an unchanged product is not written again.
ALTER TABLE "products" ADD COLUMN "externalHash" TEXT;
