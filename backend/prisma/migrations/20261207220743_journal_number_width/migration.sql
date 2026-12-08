-- Journal numbers were padded with lpad(seq, 6), which TRUNCATES longer input: journal
-- 1,000,000 would have been numbered "JE-100000", clashing with an earlier journal and
-- blocking every later posting. Numbers now keep six digits up to 999,999 and grow after.
CREATE FUNCTION app.journal_number(seq bigint) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT
  SET search_path = pg_catalog
AS $$
  SELECT 'JE-' || CASE WHEN seq < 1000000 THEN lpad(seq::text, 6, '0') ELSE seq::text END
$$;
REVOKE ALL ON FUNCTION app.journal_number(bigint) FROM PUBLIC;

-- Same guard as in the journals migration; only the numbering line changes.
CREATE OR REPLACE FUNCTION app.guard_journal_entry() RETURNS trigger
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

  NEW.number := app.journal_number(seq);
  NEW.period_id := period.id;
  NEW.total_debit := sum_debit;
  NEW.total_credit := sum_credit;
  NEW.posted_at := now();
  NEW.posted_by_user_id := app.current_user_id();
  RETURN NEW;
END
$$;

