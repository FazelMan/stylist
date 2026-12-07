-- M1.9 task 8: the «سایز مناسب بود؟» link in the order text (random token, answered once).
ALTER TABLE "order_intents" ADD COLUMN "fitToken" TEXT, ADD COLUMN "fitAnsweredAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "order_intents_fitToken_key" ON "order_intents"("fitToken");
