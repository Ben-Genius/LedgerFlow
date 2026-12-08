-- CreateEnum
CREATE TYPE "invoice_direction" AS ENUM ('SALES', 'PURCHASE');

-- CreateEnum
CREATE TYPE "invoice_status" AS ENUM ('DRAFT', 'ISSUED', 'PAID', 'VOIDED');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('POSTED', 'VOIDED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "journal_source" ADD VALUE 'INVOICE';
ALTER TYPE "journal_source" ADD VALUE 'INVOICE_PAYMENT';

-- CreateTable
CREATE TABLE "contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "is_customer" BOOLEAN NOT NULL DEFAULT false,
    "is_supplier" BOOLEAN NOT NULL DEFAULT false,
    "email" VARCHAR(254),
    "phone" VARCHAR(40),
    "tax_id" VARCHAR(40),
    "address" VARCHAR(500),
    "payment_terms_days" SMALLINT NOT NULL DEFAULT 30,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "direction" "invoice_direction" NOT NULL,
    "number" VARCHAR(20),
    "reference" VARCHAR(100),
    "contact_id" UUID NOT NULL,
    "status" "invoice_status" NOT NULL DEFAULT 'DRAFT',
    "issue_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "notes" VARCHAR(1000),
    "currency" CHAR(3) NOT NULL,
    "total" DECIMAL(20,2) NOT NULL DEFAULT 0,
    "journal_entry_id" UUID,
    "created_by_user_id" UUID,
    "issued_by_user_id" UUID,
    "issued_at" TIMESTAMPTZ(3),
    "voided_by_user_id" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "line_number" SMALLINT NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "account_id" UUID NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_price" DECIMAL(20,2) NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "financial_account_id" UUID NOT NULL,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "reference" VARCHAR(100),
    "status" "payment_status" NOT NULL DEFAULT 'POSTED',
    "journal_entry_id" UUID NOT NULL,
    "created_by_user_id" UUID,
    "voided_by_user_id" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contacts_organisation_id_legal_entity_id_idx" ON "contacts"("organisation_id", "legal_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_legal_entity_id_name_key" ON "contacts"("legal_entity_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_legal_entity_id_id_key" ON "contacts"("legal_entity_id", "id");

-- CreateIndex
CREATE INDEX "invoices_organisation_id_legal_entity_id_direction_status_idx" ON "invoices"("organisation_id", "legal_entity_id", "direction", "status");

-- CreateIndex
CREATE INDEX "invoices_legal_entity_id_contact_id_idx" ON "invoices"("legal_entity_id", "contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_legal_entity_id_direction_number_key" ON "invoices"("legal_entity_id", "direction", "number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_legal_entity_id_id_key" ON "invoices"("legal_entity_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_legal_entity_id_journal_entry_id_key" ON "invoices"("legal_entity_id", "journal_entry_id");

-- CreateIndex
CREATE INDEX "invoice_lines_legal_entity_id_account_id_idx" ON "invoice_lines"("legal_entity_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_lines_invoice_id_line_number_key" ON "invoice_lines"("invoice_id", "line_number");

-- CreateIndex
CREATE INDEX "invoice_payments_legal_entity_id_invoice_id_idx" ON "invoice_payments"("legal_entity_id", "invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_payments_legal_entity_id_journal_entry_id_key" ON "invoice_payments"("legal_entity_id", "journal_entry_id");

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_legal_entity_id_contact_id_fkey" FOREIGN KEY ("legal_entity_id", "contact_id") REFERENCES "contacts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_legal_entity_id_journal_entry_id_fkey" FOREIGN KEY ("legal_entity_id", "journal_entry_id") REFERENCES "journal_entries"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_legal_entity_id_invoice_id_fkey" FOREIGN KEY ("legal_entity_id", "invoice_id") REFERENCES "invoices"("legal_entity_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_legal_entity_id_account_id_fkey" FOREIGN KEY ("legal_entity_id", "account_id") REFERENCES "chart_of_accounts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_legal_entity_id_invoice_id_fkey" FOREIGN KEY ("legal_entity_id", "invoice_id") REFERENCES "invoices"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_legal_entity_id_financial_account_id_fkey" FOREIGN KEY ("legal_entity_id", "financial_account_id") REFERENCES "financial_accounts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_legal_entity_id_journal_entry_id_fkey" FOREIGN KEY ("legal_entity_id", "journal_entry_id") REFERENCES "journal_entries"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Hand-written rules (Prisma cannot express these) ───────────────────

ALTER TABLE "contacts"
  ADD CONSTRAINT contacts_role_chk CHECK (is_customer OR is_supplier),
  ADD CONSTRAINT contacts_terms_chk CHECK (payment_terms_days BETWEEN 0 AND 365),
  ADD CONSTRAINT contacts_name_chk CHECK (length(btrim(name)) > 0);

ALTER TABLE "invoices"
  ADD CONSTRAINT invoices_dates_chk CHECK (due_date >= issue_date),
  ADD CONSTRAINT invoices_total_chk CHECK (total >= 0),
  ADD CONSTRAINT invoices_currency_chk CHECK (currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT invoices_issued_chk CHECK (
    (status = 'DRAFT') = (journal_entry_id IS NULL)
    AND (status = 'DRAFT') = (number IS NULL)
  ),
  ADD CONSTRAINT invoices_voided_chk CHECK ((status = 'VOIDED') = (voided_at IS NOT NULL));

-- Amounts are worked out by the API and checked here: quantity × price, rounded half-up.
ALTER TABLE "invoice_lines"
  ADD CONSTRAINT invoice_lines_values_chk CHECK (quantity > 0 AND unit_price >= 0),
  ADD CONSTRAINT invoice_lines_amount_chk CHECK (amount = round(quantity * unit_price, 2));

ALTER TABLE "invoice_payments"
  ADD CONSTRAINT invoice_payments_amount_chk CHECK (amount > 0),
  ADD CONSTRAINT invoice_payments_voided_chk CHECK ((status = 'VOIDED') = (voided_at IS NOT NULL));

-- Sequential numbers per company and direction: INV-000001, BILL-000001.
CREATE TABLE app.document_sequences (
  legal_entity_id uuid NOT NULL REFERENCES public.legal_entities(id) ON DELETE CASCADE,
  kind text NOT NULL,
  last_value bigint NOT NULL,
  PRIMARY KEY (legal_entity_id, kind)
);
REVOKE ALL ON app.document_sequences FROM PUBLIC;

-- Amount still owed on an invoice: total less posted payments.
CREATE FUNCTION app.invoice_paid(invoice uuid) RETURNS numeric
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT coalesce(sum(amount), 0) FROM public.invoice_payments
  WHERE invoice_id = invoice AND status = 'POSTED'
$$;
REVOKE ALL ON FUNCTION app.invoice_paid(uuid) FROM PUBLIC;

-- Issued invoices are permanent. Issuing needs the invoice's own posted journal; it gets its
-- number here. Afterwards only the status moves (ISSUED ↔ PAID as payments add up, or VOIDED
-- once unpaid and reversed).
CREATE FUNCTION app.guard_invoice() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  line_total numeric;
  paid numeric;
  seq bigint;
BEGIN
  IF app.in_maintenance() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'LedgerFlow: issued invoices cannot be deleted; void them instead'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'LedgerFlow: an invoice is created as a draft and issued afterwards'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'DRAFT' THEN
    IF NEW.status = 'DRAFT' THEN RETURN NEW; END IF;
    IF NEW.status <> 'ISSUED' THEN
      RAISE EXCEPTION 'LedgerFlow: a draft can only be issued'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT coalesce(sum(amount), 0) INTO line_total
    FROM public.invoice_lines WHERE invoice_id = NEW.id;
    IF line_total <= 0 OR line_total <> NEW.total THEN
      RAISE EXCEPTION 'LedgerFlow: an invoice needs lines that add up to its total, above zero'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.journal_entries
      WHERE id = NEW.journal_entry_id AND legal_entity_id = NEW.legal_entity_id
        AND status = 'POSTED' AND source = 'INVOICE' AND source_id = NEW.id
        AND total_debit = NEW.total
    ) THEN
      RAISE EXCEPTION 'LedgerFlow: an invoice is issued through its own posted journal'
        USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO app.document_sequences AS s (legal_entity_id, kind, last_value)
    VALUES (NEW.legal_entity_id, NEW.direction::text, 1)
    ON CONFLICT (legal_entity_id, kind) DO UPDATE SET last_value = s.last_value + 1
    RETURNING last_value INTO seq;
    NEW.number := CASE NEW.direction WHEN 'SALES' THEN 'INV-' ELSE 'BILL-' END
      || CASE WHEN seq < 1000000 THEN lpad(seq::text, 6, '0') ELSE seq::text END;
    RETURN NEW;
  END IF;

  -- Issued, paid or voided: the content is fixed.
  IF OLD.status = 'VOIDED'
     OR (NEW.organisation_id, NEW.legal_entity_id, NEW.direction, NEW.number, NEW.reference,
         NEW.contact_id, NEW.issue_date, NEW.due_date, NEW.notes, NEW.currency, NEW.total,
         NEW.journal_entry_id, NEW.issued_at, NEW.issued_by_user_id)
        IS DISTINCT FROM
        (OLD.organisation_id, OLD.legal_entity_id, OLD.direction, OLD.number, OLD.reference,
         OLD.contact_id, OLD.issue_date, OLD.due_date, OLD.notes, OLD.currency, OLD.total,
         OLD.journal_entry_id, OLD.issued_at, OLD.issued_by_user_id) THEN
    RAISE EXCEPTION 'LedgerFlow: issued invoices cannot be changed; void them instead'
      USING ERRCODE = 'check_violation';
  END IF;

  paid := app.invoice_paid(NEW.id);
  IF NEW.status = 'PAID' AND paid <> NEW.total THEN
    RAISE EXCEPTION 'LedgerFlow: an invoice is paid only when its payments equal its total'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'ISSUED' AND paid >= NEW.total THEN
    RAISE EXCEPTION 'LedgerFlow: this invoice is fully paid'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'VOIDED' THEN
    IF paid > 0 THEN
      RAISE EXCEPTION 'LedgerFlow: void the payments on this invoice before voiding it'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.journal_entries
      WHERE reversal_of_id = NEW.journal_entry_id AND status = 'POSTED'
    ) THEN
      RAISE EXCEPTION 'LedgerFlow: an invoice is voided by reversing its journal'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.status = 'DRAFT' THEN
    RAISE EXCEPTION 'LedgerFlow: an issued invoice cannot go back to draft'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

-- Lines change only while their invoice is a draft.
CREATE FUNCTION app.guard_invoice_line() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  parent_status text;
BEGIN
  IF app.in_maintenance() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  SELECT status::text INTO parent_status FROM public.invoices
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;
  -- No parent row: the draft itself is being deleted and its lines go with it.
  IF parent_status IS NOT NULL AND parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'LedgerFlow: lines of an issued invoice cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.invoice_id <> OLD.invoice_id THEN
    RAISE EXCEPTION 'LedgerFlow: a line cannot move to another invoice'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

-- A payment needs an issued invoice, its own posted journal, and may not exceed what is
-- owed. The invoice row is locked so two payments at once cannot both pass the check.
CREATE FUNCTION app.guard_invoice_payment() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  inv public.invoices;
BEGIN
  IF app.in_maintenance() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LedgerFlow: payments cannot be deleted; void them instead'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT * INTO inv FROM public.invoices WHERE id = NEW.invoice_id FOR UPDATE;
    IF NEW.status <> 'POSTED' OR inv.status IS DISTINCT FROM 'ISSUED' THEN
      RAISE EXCEPTION 'LedgerFlow: payments go against issued, unpaid invoices'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.amount > inv.total - app.invoice_paid(inv.id) THEN
      RAISE EXCEPTION 'LedgerFlow: the payment (%) is more than the % still owed',
        NEW.amount, inv.total - app.invoice_paid(inv.id)
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.journal_entries
      WHERE id = NEW.journal_entry_id AND legal_entity_id = NEW.legal_entity_id
        AND status = 'POSTED' AND source = 'INVOICE_PAYMENT' AND source_id = NEW.id
        AND total_debit = NEW.amount
    ) THEN
      RAISE EXCEPTION 'LedgerFlow: a payment is recorded through its own posted journal'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT (OLD.status = 'POSTED' AND NEW.status = 'VOIDED')
     OR (NEW.organisation_id, NEW.legal_entity_id, NEW.invoice_id, NEW.financial_account_id,
         NEW.payment_date, NEW.amount, NEW.reference, NEW.journal_entry_id)
        IS DISTINCT FROM
        (OLD.organisation_id, OLD.legal_entity_id, OLD.invoice_id, OLD.financial_account_id,
         OLD.payment_date, OLD.amount, OLD.reference, OLD.journal_entry_id) THEN
    RAISE EXCEPTION 'LedgerFlow: payments cannot be changed; void them instead'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE reversal_of_id = OLD.journal_entry_id AND status = 'POSTED'
  ) THEN
    RAISE EXCEPTION 'LedgerFlow: a payment is voided by reversing its journal'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION app.guard_invoice(), app.guard_invoice_line(),
  app.guard_invoice_payment() FROM PUBLIC;

CREATE TRIGGER invoices_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION app.guard_invoice();
CREATE TRIGGER invoice_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoice_lines"
  FOR EACH ROW EXECUTE FUNCTION app.guard_invoice_line();
CREATE TRIGGER invoice_payments_guard BEFORE INSERT OR UPDATE OR DELETE ON "invoice_payments"
  FOR EACH ROW EXECUTE FUNCTION app.guard_invoice_payment();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contacts', 'invoices', 'invoice_lines', 'invoice_payments'] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.audit_row_change()',
      t || '_audit', t);
  END LOOP;
END
$$;

-- ─── Access for the app role ───────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE ON "contacts" TO ledgerflow_app;                 -- archived, not deleted
GRANT SELECT, INSERT, UPDATE, DELETE ON "invoices" TO ledgerflow_app;         -- DELETE: drafts only
GRANT SELECT, INSERT, UPDATE, DELETE ON "invoice_lines" TO ledgerflow_app;    -- DELETE: drafts only
GRANT SELECT, INSERT, UPDATE ON "invoice_payments" TO ledgerflow_app;         -- voided, not deleted

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contacts', 'invoices', 'invoice_lines', 'invoice_payments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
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
  FOREACH t IN ARRAY ARRAY['invoices', 'invoice_lines'] LOOP
    EXECUTE format($p$
      CREATE POLICY %1$I ON %2$I FOR DELETE TO ledgerflow_app
      USING (organisation_id = (SELECT app.current_organisation_id())
             AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[]))$p$, t || '_delete', t);
  END LOOP;
END
$$;
