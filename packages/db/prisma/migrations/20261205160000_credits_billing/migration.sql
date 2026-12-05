-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "failureReason" TEXT,
ADD COLUMN     "packageId" TEXT,
ADD COLUMN     "returnTo" "WalletOwner" NOT NULL DEFAULT 'SHOP';

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "credit_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "credit_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- M1.6 (docs/07 §2): the ledger is append-only. UPDATE, DELETE and TRUNCATE are rejected for
-- every role, the owner included; corrections are new rows (REVERSAL, ADMIN_DEDUCT).
CREATE FUNCTION credit_ledger_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'credit_ledger is append-only' USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER credit_ledger_no_update_delete
  BEFORE UPDATE OR DELETE ON "credit_ledger"
  FOR EACH ROW EXECUTE FUNCTION credit_ledger_append_only();

CREATE TRIGGER credit_ledger_no_truncate
  BEFORE TRUNCATE ON "credit_ledger"
  FOR EACH STATEMENT EXECUTE FUNCTION credit_ledger_append_only();

-- One RESERVE, one CAPTURE and one RELEASE per job: a repeated worker report or a lost race
-- cannot capture or release twice.
CREATE UNIQUE INDEX "credit_ledger_job_kind_key" ON "credit_ledger"("jobId", "kind")
  WHERE "jobId" IS NOT NULL AND "kind" IN ('RESERVE', 'CAPTURE', 'RELEASE');

-- Balance changes reach the API (SSE to the header balance). Payload is the account id only.
CREATE FUNCTION notify_credits_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.balance IS DISTINCT FROM OLD.balance OR NEW.reserved IS DISTINCT FROM OLD.reserved
     OR NEW.frozen IS DISTINCT FROM OLD.frozen THEN
    PERFORM pg_notify('credits_changed', NEW.id);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER credits_changed_notify
  AFTER UPDATE ON "credit_accounts"
  FOR EACH ROW EXECUTE FUNCTION notify_credits_changed();
