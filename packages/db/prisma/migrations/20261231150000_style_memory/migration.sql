CREATE TABLE "buyer_style_profiles" (
  "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "revision" TEXT NOT NULL,
  "profile" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
