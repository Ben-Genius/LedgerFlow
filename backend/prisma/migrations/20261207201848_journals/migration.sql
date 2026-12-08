-- CreateEnum
CREATE TYPE "period_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "journal_status" AS ENUM ('DRAFT', 'POSTED');

-- CreateEnum
CREATE TYPE "journal_source" AS ENUM ('MANUAL', 'REVERSAL', 'OPENING_BALANCE', 'TRANSACTION', 'SYSTEM');

-- CreateTable
CREATE TABLE "accounting_periods" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "period_status" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounting_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "number" VARCHAR(20),
    "entry_date" DATE NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "reference" VARCHAR(100),
    "status" "journal_status" NOT NULL DEFAULT 'DRAFT',
    "source" "journal_source" NOT NULL DEFAULT 'MANUAL',
    "source_id" UUID,
    "currency" CHAR(3) NOT NULL,
    "total_debit" DECIMAL(20,2),
    "total_credit" DECIMAL(20,2),
    "period_id" UUID,
    "reversal_of_id" UUID,
    "created_by_user_id" UUID,
    "posted_by_user_id" UUID,
    "posted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "journal_entry_id" UUID NOT NULL,
    "line_number" SMALLINT NOT NULL,
    "account_id" UUID NOT NULL,
    "description" VARCHAR(500),
    "debit" DECIMAL(20,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(20,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID,
    "actor_user_id" UUID,
    "table_name" VARCHAR(63) NOT NULL,
    "record_id" UUID,
    "action" VARCHAR(10) NOT NULL,
    "changes" JSONB NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accounting_periods_organisation_id_legal_entity_id_idx" ON "accounting_periods"("organisation_id", "legal_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_periods_legal_entity_id_start_date_key" ON "accounting_periods"("legal_entity_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_periods_legal_entity_id_id_key" ON "accounting_periods"("legal_entity_id", "id");

-- CreateIndex
CREATE INDEX "journal_entries_organisation_id_legal_entity_id_entry_date_idx" ON "journal_entries"("organisation_id", "legal_entity_id", "entry_date");

-- CreateIndex
CREATE INDEX "journal_entries_legal_entity_id_status_entry_date_idx" ON "journal_entries"("legal_entity_id", "status", "entry_date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_legal_entity_id_number_key" ON "journal_entries"("legal_entity_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_legal_entity_id_id_key" ON "journal_entries"("legal_entity_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_legal_entity_id_reversal_of_id_key" ON "journal_entries"("legal_entity_id", "reversal_of_id");

-- CreateIndex
CREATE INDEX "journal_lines_legal_entity_id_account_id_idx" ON "journal_lines"("legal_entity_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_lines_journal_entry_id_line_number_key" ON "journal_lines"("journal_entry_id", "line_number");

-- CreateIndex
CREATE INDEX "audit_logs_organisation_id_occurred_at_idx" ON "audit_logs"("organisation_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_table_name_record_id_idx" ON "audit_logs"("table_name", "record_id");

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_closed_by_user_id_fkey" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_legal_entity_id_period_id_fkey" FOREIGN KEY ("legal_entity_id", "period_id") REFERENCES "accounting_periods"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_legal_entity_id_reversal_of_id_fkey" FOREIGN KEY ("legal_entity_id", "reversal_of_id") REFERENCES "journal_entries"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_posted_by_user_id_fkey" FOREIGN KEY ("posted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_legal_entity_id_journal_entry_id_fkey" FOREIGN KEY ("legal_entity_id", "journal_entry_id") REFERENCES "journal_entries"("legal_entity_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_legal_entity_id_account_id_fkey" FOREIGN KEY ("legal_entity_id", "account_id") REFERENCES "chart_of_accounts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ═════════════════════════════════════════════════════════════
-- Accounting integrity, enforced by the database (PRD §7.3).
-- Added by hand. Errors meant for users start with "LedgerFlow: ".
-- ═════════════════════════════════════════════════════════════

-- ─── Maintenance escape hatch ────────────────────────────────
-- The database owner (never the app) can switch the rules below off for one transaction,
-- e.g. to clean up test data:  SET LOCAL ledgerflow.maintenance = 'on'.
-- session_user is the role that logged in, so SECURITY DEFINER cannot fake it.
CREATE FUNCTION app.in_maintenance() RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT session_user <> 'ledgerflow_app'
     AND coalesce(current_setting('ledgerflow.maintenance', true), '') = 'on'
$$;

-- ─── Basic row rules ─────────────────────────────────────────
ALTER TABLE "accounting_periods"
  ADD CONSTRAINT "accounting_periods_month_chk" CHECK (
    start_date = date_trunc('month', start_date)::date
    AND end_date = (date_trunc('month', start_date) + interval '1 month - 1 day')::date
  ),
  ADD CONSTRAINT "accounting_periods_closed_chk" CHECK (
    (status = 'CLOSED') = (closed_at IS NOT NULL)
  );

ALTER TABLE "journal_lines"
  ADD CONSTRAINT "journal_lines_amounts_chk" CHECK (
    debit >= 0 AND credit >= 0 AND ((debit > 0) <> (credit > 0))
  ),
  ADD CONSTRAINT "journal_lines_line_number_chk" CHECK (line_number > 0);

ALTER TABLE "journal_entries"
  ADD CONSTRAINT "journal_entries_currency_chk" CHECK (currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "journal_entries_source_chk" CHECK (
    (source = 'REVERSAL') = (reversal_of_id IS NOT NULL)
  ),
  ADD CONSTRAINT "journal_entries_posted_fields_chk" CHECK (
    (status = 'POSTED') = (number IS NOT NULL AND period_id IS NOT NULL AND posted_at IS NOT NULL
                           AND total_debit IS NOT NULL AND total_credit IS NOT NULL)
  ),
  ADD CONSTRAINT "journal_entries_balanced_chk" CHECK (
    status <> 'POSTED' OR (total_debit = total_credit AND total_debit > 0)
  );

-- ─── Journal numbering ───────────────────────────────────────
-- Owner-only table: the app has no access, numbers come from the posting trigger.
CREATE TABLE app.journal_sequences (
  legal_entity_id uuid PRIMARY KEY REFERENCES public.legal_entities(id) ON DELETE CASCADE,
  last_value bigint NOT NULL
);

-- ─── Periods ─────────────────────────────────────────────────
-- Returns the period covering `day` for the entity, creating an OPEN month if none exists.
CREATE FUNCTION app.period_for(entity uuid, day date) RETURNS public.accounting_periods
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  p public.accounting_periods;
  month_start date := date_trunc('month', day)::date;
BEGIN
  INSERT INTO public.accounting_periods (organisation_id, legal_entity_id, start_date, end_date)
  SELECT e.organisation_id, e.id, month_start, (month_start + interval '1 month - 1 day')::date
  FROM public.legal_entities e WHERE e.id = entity
  ON CONFLICT (legal_entity_id, start_date) DO NOTHING;

  -- FOR SHARE: a concurrent "close period" waits until this posting commits.
  SELECT * INTO p FROM public.accounting_periods
  WHERE legal_entity_id = entity AND start_date = month_start
  FOR SHARE;
  RETURN p;
END
$$;

CREATE FUNCTION app.guard_accounting_period() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF app.in_maintenance() THEN RETURN NEW; END IF;
  IF NEW.legal_entity_id <> OLD.legal_entity_id OR NEW.organisation_id <> OLD.organisation_id
     OR NEW.start_date <> OLD.start_date OR NEW.end_date <> OLD.end_date THEN
    RAISE EXCEPTION 'LedgerFlow: a period''s dates and company cannot change'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER accounting_periods_guard
  BEFORE UPDATE ON "accounting_periods"
  FOR EACH ROW EXECUTE FUNCTION app.guard_accounting_period();

-- ─── Posting and immutability of journals ────────────────────
CREATE FUNCTION app.guard_journal_entry() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  period public.accounting_periods;
  line_count int;
  sum_debit numeric(20, 2);
  sum_credit numeric(20, 2);
  bad_account text;
  original public.journal_entries;
  seq bigint;
BEGIN
  IF app.in_maintenance() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  -- Posted journals are permanent.
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'POSTED' THEN
    RAISE EXCEPTION 'LedgerFlow: posted journals cannot be changed or deleted; post a reversal instead'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;

  IF TG_OP = 'UPDATE' AND (NEW.legal_entity_id <> OLD.legal_entity_id OR NEW.organisation_id <> OLD.organisation_id) THEN
    RAISE EXCEPTION 'LedgerFlow: a journal cannot move to another company'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status = 'DRAFT' THEN
    -- Fields owned by posting stay empty on drafts, whatever the caller sent.
    NEW.number := NULL;
    NEW.period_id := NULL;
    NEW.posted_at := NULL;
    NEW.posted_by_user_id := NULL;
    NEW.total_debit := NULL;
    NEW.total_credit := NULL;
    IF TG_OP = 'INSERT' THEN
      NEW.created_by_user_id := coalesce(app.current_user_id(), NEW.created_by_user_id);
    END IF;
    RETURN NEW;
  END IF;

  -- From here: NEW.status = 'POSTED'.
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'LedgerFlow: a journal is created as a draft and posted afterwards'
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.currency := (SELECT base_currency FROM public.legal_entities WHERE id = NEW.legal_entity_id);

  SELECT count(*), coalesce(sum(debit), 0), coalesce(sum(credit), 0)
    INTO line_count, sum_debit, sum_credit
  FROM public.journal_lines WHERE journal_entry_id = NEW.id;

  IF line_count < 2 THEN
    RAISE EXCEPTION 'LedgerFlow: a journal needs at least two lines'
      USING ERRCODE = 'check_violation';
  END IF;
  IF sum_debit <> sum_credit THEN
    RAISE EXCEPTION 'LedgerFlow: debits (%) and credits (%) must be equal', sum_debit, sum_credit
      USING ERRCODE = 'check_violation';
  END IF;
  IF sum_debit = 0 THEN
    RAISE EXCEPTION 'LedgerFlow: a journal cannot total zero'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Accounts must accept postings. A reversal may hit accounts archived since the original.
  SELECT a.code INTO bad_account
  FROM public.journal_lines l JOIN public.chart_of_accounts a ON a.id = l.account_id
  WHERE l.journal_entry_id = NEW.id
    AND (NOT a.is_postable OR (a.status <> 'ACTIVE' AND NEW.reversal_of_id IS NULL))
  LIMIT 1;
  IF bad_account IS NOT NULL THEN
    RAISE EXCEPTION 'LedgerFlow: account % is a header or archived and cannot be posted to', bad_account
      USING ERRCODE = 'check_violation';
  END IF;

  -- A reversal must exactly mirror a posted journal of the same company.
  IF NEW.reversal_of_id IS NOT NULL THEN
    SELECT * INTO original FROM public.journal_entries WHERE id = NEW.reversal_of_id;
    IF original.status IS DISTINCT FROM 'POSTED' THEN
      RAISE EXCEPTION 'LedgerFlow: only posted journals can be reversed'
        USING ERRCODE = 'check_violation';
    END IF;
    IF original.reversal_of_id IS NOT NULL THEN
      RAISE EXCEPTION 'LedgerFlow: a reversal cannot itself be reversed; post a new journal instead'
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      (SELECT account_id, credit, debit FROM public.journal_lines WHERE journal_entry_id = original.id
       EXCEPT ALL
       SELECT account_id, debit, credit FROM public.journal_lines WHERE journal_entry_id = NEW.id)
      UNION ALL
      (SELECT account_id, debit, credit FROM public.journal_lines WHERE journal_entry_id = NEW.id
       EXCEPT ALL
       SELECT account_id, credit, debit FROM public.journal_lines WHERE journal_entry_id = original.id)
    ) THEN
      RAISE EXCEPTION 'LedgerFlow: a reversal must mirror the original journal line for line'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  period := app.period_for(NEW.legal_entity_id, NEW.entry_date);
  IF period.status <> 'OPEN' THEN
    RAISE EXCEPTION 'LedgerFlow: the period starting % is closed; choose a date in an open period', period.start_date
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO app.journal_sequences AS s (legal_entity_id, last_value)
  VALUES (NEW.legal_entity_id, 1)
  ON CONFLICT (legal_entity_id) DO UPDATE SET last_value = s.last_value + 1
  RETURNING last_value INTO seq;

  NEW.number := 'JE-' || lpad(seq::text, 6, '0');
  NEW.period_id := period.id;
  NEW.total_debit := sum_debit;
  NEW.total_credit := sum_credit;
  NEW.posted_at := now();
  NEW.posted_by_user_id := app.current_user_id();
  RETURN NEW;
END
$$;

CREATE TRIGGER journal_entries_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "journal_entries"
  FOR EACH ROW EXECUTE FUNCTION app.guard_journal_entry();

-- Lines of a posted journal are as permanent as the journal.
CREATE FUNCTION app.guard_journal_line() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
BEGIN
  IF app.in_maintenance() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.journal_entries j
    WHERE j.status = 'POSTED'
      AND j.id IN (
        CASE WHEN TG_OP <> 'INSERT' THEN OLD.journal_entry_id END,
        CASE WHEN TG_OP <> 'DELETE' THEN NEW.journal_entry_id END
      )
  ) THEN
    RAISE EXCEPTION 'LedgerFlow: lines of a posted journal cannot be added, changed or removed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

CREATE TRIGGER journal_lines_guard
  BEFORE INSERT OR UPDATE OR DELETE ON "journal_lines"
  FOR EACH ROW EXECUTE FUNCTION app.guard_journal_line();

-- ─── Accounts that hold postings ─────────────────────────────
-- Once an account has posted lines: it stays postable, keeps its type, and can be archived
-- only with a zero balance.
CREATE FUNCTION app.guard_used_ledger_account() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  used boolean;
  balance numeric(20, 2);
BEGIN
  IF app.in_maintenance() THEN RETURN NEW; END IF;
  IF NEW.is_postable = OLD.is_postable AND NEW.type = OLD.type
     AND NOT (NEW.status = 'ARCHIVED' AND OLD.status <> 'ARCHIVED') THEN
    RETURN NEW;
  END IF;

  SELECT count(*) > 0, coalesce(sum(l.debit - l.credit), 0) INTO used, balance
  FROM public.journal_lines l JOIN public.journal_entries j ON j.id = l.journal_entry_id
  WHERE l.account_id = NEW.id AND j.status = 'POSTED';

  IF used AND NEW.is_postable <> OLD.is_postable THEN
    RAISE EXCEPTION 'LedgerFlow: account % has postings, so it cannot become a header', NEW.code
      USING ERRCODE = 'check_violation';
  END IF;
  IF used AND NEW.type <> OLD.type THEN
    RAISE EXCEPTION 'LedgerFlow: account % has postings, so its type cannot change', NEW.code
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'ARCHIVED' AND balance <> 0 THEN
    RAISE EXCEPTION 'LedgerFlow: account % has a balance of %; bring it to zero before archiving', NEW.code, balance
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER chart_of_accounts_usage_guard
  BEFORE UPDATE ON "chart_of_accounts"
  FOR EACH ROW EXECUTE FUNCTION app.guard_used_ledger_account();

-- ─── Audit history ───────────────────────────────────────────
-- One generic trigger records every change to organisation data. It runs as the owner, so the
-- app (which may only SELECT audit_logs) cannot write, edit or delete history itself.
CREATE FUNCTION app.audit_row_change() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  new_row jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  old_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  row_data jsonb := coalesce(new_row, old_row);
  diff jsonb;
  org uuid;
  entity uuid;
BEGIN
  IF app.in_maintenance() THEN RETURN NULL; END IF;

  org := CASE WHEN TG_TABLE_NAME = 'organisations' THEN row_data->>'id' ELSE row_data->>'organisation_id' END;
  entity := CASE WHEN TG_TABLE_NAME = 'legal_entities' THEN row_data->>'id' ELSE row_data->>'legal_entity_id' END;

  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(n.key, jsonb_build_array(old_row->n.key, n.value)) INTO diff
    FROM jsonb_each(new_row) n
    WHERE n.value IS DISTINCT FROM old_row->n.key AND n.key <> 'updated_at';
    IF diff IS NULL THEN RETURN NULL; END IF;
  ELSE
    diff := row_data;
  END IF;

  INSERT INTO public.audit_logs (organisation_id, legal_entity_id, actor_user_id, table_name, record_id, action, changes)
  VALUES (org, entity, app.current_user_id(), TG_TABLE_NAME, (row_data->>'id')::uuid, TG_OP, diff);
  RETURN NULL;
END
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'organisations', 'legal_entities', 'memberships', 'entity_access', 'roles', 'membership_roles',
    'chart_of_accounts', 'accounting_periods', 'journal_entries', 'journal_lines'
  ]
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.audit_row_change()',
      t || '_audit', t);
  END LOOP;
END
$$;

-- History is never edited. Deleting is left to the owner (retention, test clean-up).
CREATE FUNCTION app.forbid_audit_update() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'LedgerFlow: audit history cannot be edited' USING ERRCODE = 'check_violation';
END
$$;

CREATE TRIGGER audit_logs_no_update
  BEFORE UPDATE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION app.forbid_audit_update();

-- ─── Grants and Row-Level Security ───────────────────────────
REVOKE ALL ON FUNCTION app.in_maintenance(), app.period_for(uuid, date), app.guard_accounting_period(),
  app.guard_journal_entry(), app.guard_journal_line(), app.guard_used_ledger_account(),
  app.audit_row_change(), app.forbid_audit_update() FROM PUBLIC;
REVOKE ALL ON app.journal_sequences FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON "accounting_periods" TO ledgerflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "journal_entries", "journal_lines" TO ledgerflow_app;
GRANT SELECT ON "audit_logs" TO ledgerflow_app;

DO $$
DECLARE t text;
DECLARE scope text := $s$
    organisation_id = (SELECT app.current_organisation_id())
    AND (
      legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
      OR (SELECT app.current_organisation_unclaimed())
    )$s$;
DECLARE member_scope text := $s$
    organisation_id = (SELECT app.current_organisation_id())
    AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])$s$;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounting_periods', 'journal_entries', 'journal_lines']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO ledgerflow_app USING (%s)', t || '_select', t, scope);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO ledgerflow_app WITH CHECK (%s)', t || '_insert', t, scope);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE TO ledgerflow_app USING (%s) WITH CHECK (%s)',
      t || '_update', t, member_scope, member_scope);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['journal_entries', 'journal_lines']
  LOOP
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE TO ledgerflow_app USING (%s)', t || '_delete', t, member_scope);
  END LOOP;
END
$$;

-- Audit history: readable by members of the organisation, limited to the companies they can
-- access; organisation-wide records (no company) need only membership.
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_logs_select ON "audit_logs" FOR SELECT TO ledgerflow_app
  USING (
    organisation_id = (SELECT app.current_organisation_id())
    AND (SELECT app.is_active_member(app.current_organisation_id()))
    AND (legal_entity_id IS NULL OR legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[]))
  );
