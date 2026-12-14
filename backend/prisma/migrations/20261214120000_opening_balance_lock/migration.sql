-- Opening balances of bank, MoMo and cash accounts can be changed until someone locks them.
-- The lock is one-way, and the database refuses any new or reversed opening-balance journal
-- for a locked account, so neither the API nor a manual journal reversal can get round it.

ALTER TABLE "financial_accounts"
  ADD COLUMN "opening_balance_locked_at" TIMESTAMPTZ(3),
  ADD COLUMN "opening_balance_locked_by_user_id" UUID;

ALTER TABLE "financial_accounts"
  ADD CONSTRAINT "financial_accounts_opening_balance_locked_by_user_id_fkey"
  FOREIGN KEY ("opening_balance_locked_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "financial_accounts_opening_balance_lock_complete"
  CHECK (("opening_balance_locked_at" IS NULL) = ("opening_balance_locked_by_user_id" IS NULL));

CREATE FUNCTION app.guard_opening_balance_lock() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF OLD.opening_balance_locked_at IS NOT NULL AND (
       NEW.opening_balance_locked_at IS DISTINCT FROM OLD.opening_balance_locked_at
    OR NEW.opening_balance_locked_by_user_id IS DISTINCT FROM OLD.opening_balance_locked_by_user_id
  ) THEN
    RAISE EXCEPTION 'LedgerFlow: the opening balance of this account is locked and cannot be unlocked'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER financial_accounts_opening_balance_lock
  BEFORE UPDATE ON "financial_accounts"
  FOR EACH ROW EXECUTE FUNCTION app.guard_opening_balance_lock();

-- A new opening-balance journal, or the reversal of one, for a locked account is refused.
CREATE FUNCTION app.guard_locked_opening_journal() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
DECLARE
  account uuid;
BEGIN
  IF NEW.source = 'OPENING_BALANCE' THEN
    account := NEW.source_id;
  ELSIF NEW.reversal_of_id IS NOT NULL THEN
    SELECT j.source_id INTO account
    FROM public.journal_entries j
    WHERE j.id = NEW.reversal_of_id AND j.source = 'OPENING_BALANCE';
  END IF;

  IF account IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.financial_accounts f
    WHERE f.id = account AND f.opening_balance_locked_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'LedgerFlow: the opening balance of this account is locked'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER journal_entries_locked_opening_balance
  BEFORE INSERT ON "journal_entries"
  FOR EACH ROW EXECUTE FUNCTION app.guard_locked_opening_journal();

REVOKE ALL ON FUNCTION app.guard_opening_balance_lock(), app.guard_locked_opening_journal() FROM PUBLIC;

-- The permission that allows it. New organisations get it through SYSTEM_ROLES (owner and
-- admin hold every permission); this backfills existing organisations. The API also adds the
-- permission row at startup, but migrations run first, so add it here too.
INSERT INTO permissions (id, key, module, description)
VALUES (gen_random_uuid(), 'accounts.opening_balance', 'accounts', 'Set, change and lock opening balances')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key = 'accounts.opening_balance'
WHERE r.key IN ('owner', 'admin') AND r.is_system
ON CONFLICT DO NOTHING;

ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
