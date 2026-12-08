-- CreateEnum
CREATE TYPE "financial_account_kind" AS ENUM ('BANK', 'MOBILE_MONEY', 'CASH');

-- CreateEnum
CREATE TYPE "financial_account_status" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "transaction_type" AS ENUM ('INCOME', 'EXPENSE', 'TRANSFER');

-- CreateEnum
CREATE TYPE "transaction_status" AS ENUM ('DRAFT', 'POSTED', 'VOIDED');

-- CreateTable
CREATE TABLE "financial_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "kind" "financial_account_kind" NOT NULL,
    "institution" VARCHAR(120),
    "account_number" VARCHAR(40),
    "currency" CHAR(3) NOT NULL,
    "ledger_account_id" UUID NOT NULL,
    "status" "financial_account_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "type" "transaction_type" NOT NULL,
    "status" "transaction_status" NOT NULL DEFAULT 'DRAFT',
    "transaction_date" DATE NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "reference" VARCHAR(100),
    "counterparty" VARCHAR(200),
    "amount" DECIMAL(20,2) NOT NULL,
    "financial_account_id" UUID NOT NULL,
    "category_account_id" UUID,
    "to_financial_account_id" UUID,
    "journal_entry_id" UUID,
    "created_by_user_id" UUID,
    "posted_by_user_id" UUID,
    "posted_at" TIMESTAMPTZ(3),
    "voided_by_user_id" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "financial_accounts_organisation_id_legal_entity_id_idx" ON "financial_accounts"("organisation_id", "legal_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "financial_accounts_legal_entity_id_name_key" ON "financial_accounts"("legal_entity_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "financial_accounts_legal_entity_id_id_key" ON "financial_accounts"("legal_entity_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "financial_accounts_legal_entity_id_ledger_account_id_key" ON "financial_accounts"("legal_entity_id", "ledger_account_id");

-- CreateIndex
CREATE INDEX "transactions_organisation_id_legal_entity_id_transaction_da_idx" ON "transactions"("organisation_id", "legal_entity_id", "transaction_date");

-- CreateIndex
CREATE INDEX "transactions_legal_entity_id_financial_account_id_transacti_idx" ON "transactions"("legal_entity_id", "financial_account_id", "transaction_date");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_legal_entity_id_journal_entry_id_key" ON "transactions"("legal_entity_id", "journal_entry_id");

-- AddForeignKey
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_legal_entity_id_ledger_account_id_fkey" FOREIGN KEY ("legal_entity_id", "ledger_account_id") REFERENCES "chart_of_accounts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_legal_entity_id_financial_account_id_fkey" FOREIGN KEY ("legal_entity_id", "financial_account_id") REFERENCES "financial_accounts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_legal_entity_id_to_financial_account_id_fkey" FOREIGN KEY ("legal_entity_id", "to_financial_account_id") REFERENCES "financial_accounts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_legal_entity_id_category_account_id_fkey" FOREIGN KEY ("legal_entity_id", "category_account_id") REFERENCES "chart_of_accounts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_legal_entity_id_journal_entry_id_fkey" FOREIGN KEY ("legal_entity_id", "journal_entry_id") REFERENCES "journal_entries"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Hand-written rules (Prisma cannot express these) ───────────────────

ALTER TABLE "financial_accounts"
  ADD CONSTRAINT financial_accounts_currency_chk CHECK (currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT financial_accounts_name_chk CHECK (length(btrim(name)) > 0);

ALTER TABLE "transactions"
  ADD CONSTRAINT transactions_amount_chk CHECK (amount > 0),
  ADD CONSTRAINT transactions_shape_chk CHECK (
    (type IN ('INCOME', 'EXPENSE') AND category_account_id IS NOT NULL AND to_financial_account_id IS NULL)
    OR (type = 'TRANSFER' AND category_account_id IS NULL AND to_financial_account_id IS NOT NULL
        AND to_financial_account_id <> financial_account_id)
  ),
  ADD CONSTRAINT transactions_posted_chk CHECK (
    status = 'DRAFT' OR (journal_entry_id IS NOT NULL AND posted_at IS NOT NULL)
  ),
  ADD CONSTRAINT transactions_voided_chk CHECK ((status = 'VOIDED') = (voided_at IS NOT NULL));

-- Posted transactions are permanent: the only change allowed is voiding, and only once the
-- journal has been reversed. Drafts are freely edited or deleted.
CREATE FUNCTION app.guard_transaction() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF app.in_maintenance() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'LedgerFlow: posted transactions cannot be deleted; void them instead'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' AND NEW.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'LedgerFlow: a transaction is created as a draft and posted afterwards'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status <> 'DRAFT' THEN
    IF NOT (OLD.status = 'POSTED' AND NEW.status = 'VOIDED')
       OR (NEW.organisation_id, NEW.legal_entity_id, NEW.type, NEW.transaction_date, NEW.description,
           NEW.reference, NEW.counterparty, NEW.amount, NEW.financial_account_id, NEW.category_account_id,
           NEW.to_financial_account_id, NEW.journal_entry_id, NEW.posted_at, NEW.posted_by_user_id)
          IS DISTINCT FROM
          (OLD.organisation_id, OLD.legal_entity_id, OLD.type, OLD.transaction_date, OLD.description,
           OLD.reference, OLD.counterparty, OLD.amount, OLD.financial_account_id, OLD.category_account_id,
           OLD.to_financial_account_id, OLD.journal_entry_id, OLD.posted_at, OLD.posted_by_user_id) THEN
      RAISE EXCEPTION 'LedgerFlow: posted transactions cannot be changed; void them instead'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.journal_entries
      WHERE reversal_of_id = OLD.journal_entry_id AND status = 'POSTED'
    ) THEN
      RAISE EXCEPTION 'LedgerFlow: a transaction is voided by reversing its journal'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'POSTED' AND NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE id = NEW.journal_entry_id AND legal_entity_id = NEW.legal_entity_id
      AND status = 'POSTED' AND source = 'TRANSACTION' AND source_id = NEW.id
      AND total_debit = NEW.amount
  ) THEN
    RAISE EXCEPTION 'LedgerFlow: a transaction is posted through its own posted journal'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'VOIDED' THEN
    RAISE EXCEPTION 'LedgerFlow: only posted transactions can be voided'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.guard_transaction() FROM PUBLIC;

CREATE TRIGGER transactions_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION app.guard_transaction();

CREATE TRIGGER financial_accounts_audit AFTER INSERT OR UPDATE OR DELETE ON "financial_accounts"
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();
CREATE TRIGGER transactions_audit AFTER INSERT OR UPDATE OR DELETE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

-- ─── Access for the app role ───────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE ON "financial_accounts" TO ledgerflow_app;  -- archived, never deleted
GRANT SELECT, INSERT, UPDATE, DELETE ON "transactions" TO ledgerflow_app; -- DELETE: drafts only (trigger)

ALTER TABLE "financial_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "financial_accounts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transactions" FORCE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['financial_accounts', 'transactions'] LOOP
    EXECUTE format($p$
      CREATE POLICY %1$I ON %2$I FOR SELECT TO ledgerflow_app USING (
        organisation_id = (SELECT app.current_organisation_id())
        AND (legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
             OR (SELECT app.current_organisation_unclaimed())))$p$, t || '_select', t);
    EXECUTE format($p$
      CREATE POLICY %1$I ON %2$I FOR INSERT TO ledgerflow_app WITH CHECK (
        organisation_id = (SELECT app.current_organisation_id())
        AND (legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
             OR (SELECT app.current_organisation_unclaimed())))$p$, t || '_insert', t);
    EXECUTE format($p$
      CREATE POLICY %1$I ON %2$I FOR UPDATE TO ledgerflow_app
      USING (organisation_id = (SELECT app.current_organisation_id())
             AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[]))
      WITH CHECK (organisation_id = (SELECT app.current_organisation_id())
             AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[]))$p$, t || '_update', t);
  END LOOP;
END
$$;
CREATE POLICY transactions_delete ON "transactions" FOR DELETE TO ledgerflow_app
  USING (organisation_id = (SELECT app.current_organisation_id())
         AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[]));
