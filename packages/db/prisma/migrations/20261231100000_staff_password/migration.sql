-- ADR 0049: password login for platform staff (SUPPORT, SUPER_ADMIN). scrypt hash only.
ALTER TABLE "users" ADD COLUMN "passwordHash" TEXT;
ALTER TABLE "users" ADD CONSTRAINT "users_passwordHash_format"
  CHECK ("passwordHash" IS NULL OR "passwordHash" LIKE 'scrypt$%');
