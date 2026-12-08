-- M4.4 (ADR 0039): agentic shopping. A plan is the buyer's quote of a look across shops (user data,
-- deleted with the user; no shopId, not tenant data). A plan order is one shop's order the buyer
-- confirmed: unique per plan and shop, so a plan can never buy twice from the same shop. Payment
-- is never stored here: the order and the facilitator own it.

CREATE TABLE "agent_plans" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "agent_plans_source_check" CHECK ("source" IN ('STYLIST', 'WISHLIST'))
);

CREATE INDEX "agent_plans_userId_createdAt_idx" ON "agent_plans"("userId", "createdAt");

ALTER TABLE "agent_plans" ADD CONSTRAINT "agent_plans_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "agent_plan_orders" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "shopSlug" TEXT NOT NULL,
    -- Null while the order is being placed (the row reserves the shop first).
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_plan_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "agent_plan_orders_planId_shopSlug_key" ON "agent_plan_orders"("planId", "shopSlug");
CREATE UNIQUE INDEX "agent_plan_orders_orderId_key" ON "agent_plan_orders"("orderId");

ALTER TABLE "agent_plan_orders" ADD CONSTRAINT "agent_plan_orders_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "agent_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
