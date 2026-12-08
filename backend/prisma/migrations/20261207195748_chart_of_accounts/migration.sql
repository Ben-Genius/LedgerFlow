-- CreateEnum
CREATE TYPE "account_type" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "normal_balance" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "ledger_account_status" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateTable
CREATE TABLE "chart_of_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" VARCHAR(500),
    "type" "account_type" NOT NULL,
    "normal_balance" "normal_balance" NOT NULL,
    "parent_id" UUID,
    "is_postable" BOOLEAN NOT NULL DEFAULT true,
    "currency" CHAR(3),
    "system_key" VARCHAR(50),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "status" "ledger_account_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chart_of_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chart_of_accounts_organisation_id_legal_entity_id_idx" ON "chart_of_accounts"("organisation_id", "legal_entity_id");

-- CreateIndex
CREATE INDEX "chart_of_accounts_legal_entity_id_parent_id_idx" ON "chart_of_accounts"("legal_entity_id", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "chart_of_accounts_legal_entity_id_code_key" ON "chart_of_accounts"("legal_entity_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "chart_of_accounts_legal_entity_id_id_key" ON "chart_of_accounts"("legal_entity_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "chart_of_accounts_organisation_id_id_key" ON "chart_of_accounts"("organisation_id", "id");

-- AddForeignKey
ALTER TABLE "chart_of_accounts" ADD CONSTRAINT "chart_of_accounts_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_of_accounts" ADD CONSTRAINT "chart_of_accounts_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_of_accounts" ADD CONSTRAINT "chart_of_accounts_legal_entity_id_parent_id_fkey" FOREIGN KEY ("legal_entity_id", "parent_id") REFERENCES "chart_of_accounts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────
-- Rules Prisma cannot express. Added by hand.
-- ─────────────────────────────────────────────────────────────

ALTER TABLE "chart_of_accounts"
  ADD CONSTRAINT "chart_of_accounts_code_chk" CHECK ("code" ~ '^[0-9A-Za-z][0-9A-Za-z.\-]{0,19}$'),
  ADD CONSTRAINT "chart_of_accounts_currency_chk" CHECK ("currency" IS NULL OR "currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "chart_of_accounts_not_own_parent_chk" CHECK ("parent_id" IS NULL OR "parent_id" <> "id");

-- A system key names one account per legal entity.
CREATE UNIQUE INDEX "chart_of_accounts_entity_system_key_idx"
  ON "chart_of_accounts" ("legal_entity_id", "system_key") WHERE "system_key" IS NOT NULL;

-- Tree rules, checked after each statement so a whole chart can be inserted in one go:
--   * a parent must be a header account (not postable) of the same type;
--   * a header account with children cannot become postable;
--   * no cycles.
CREATE FUNCTION app.check_ledger_account_tree() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  parent record;
  cursor_id uuid;
  steps int := 0;
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    SELECT type, is_postable INTO parent
    FROM public.chart_of_accounts WHERE id = NEW.parent_id;
    IF parent.is_postable THEN
      RAISE EXCEPTION 'Account % cannot sit under a postable account; its parent must be a header', NEW.code
        USING ERRCODE = 'check_violation', CONSTRAINT = 'chart_of_accounts_parent_is_header';
    END IF;
    IF parent.type <> NEW.type THEN
      RAISE EXCEPTION 'Account % must have the same type as its parent (%)', NEW.code, parent.type
        USING ERRCODE = 'check_violation', CONSTRAINT = 'chart_of_accounts_parent_same_type';
    END IF;

    cursor_id := NEW.parent_id;
    WHILE cursor_id IS NOT NULL LOOP
      IF cursor_id = NEW.id THEN
        RAISE EXCEPTION 'Account % cannot be placed under one of its own sub-accounts', NEW.code
          USING ERRCODE = 'check_violation', CONSTRAINT = 'chart_of_accounts_no_cycles';
      END IF;
      steps := steps + 1;
      IF steps > 50 THEN
        RAISE EXCEPTION 'Account tree is deeper than 50 levels'
          USING ERRCODE = 'check_violation', CONSTRAINT = 'chart_of_accounts_no_cycles';
      END IF;
      SELECT parent_id INTO cursor_id FROM public.chart_of_accounts WHERE id = cursor_id;
    END LOOP;
  END IF;

  IF NEW.is_postable AND EXISTS (SELECT 1 FROM public.chart_of_accounts c WHERE c.parent_id = NEW.id) THEN
    RAISE EXCEPTION 'Account % has sub-accounts, so it must stay a header', NEW.code
      USING ERRCODE = 'check_violation', CONSTRAINT = 'chart_of_accounts_header_has_children';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.type <> OLD.type AND EXISTS (
    SELECT 1 FROM public.chart_of_accounts c WHERE c.parent_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Account % has sub-accounts, so its type cannot change', NEW.code
      USING ERRCODE = 'check_violation', CONSTRAINT = 'chart_of_accounts_parent_same_type';
  END IF;

  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION app.check_ledger_account_tree() FROM PUBLIC;

CREATE TRIGGER chart_of_accounts_tree_check
  AFTER INSERT OR UPDATE OF parent_id, type, is_postable ON "chart_of_accounts"
  FOR EACH ROW EXECUTE FUNCTION app.check_ledger_account_tree();

-- ─────────────────────────────────────────────────────────────
-- Tenant security
-- ─────────────────────────────────────────────────────────────

-- The legal entities of the current organisation the current user may work with.
-- Used by every table that belongs to a legal entity. Policies call it as
-- (SELECT app.accessible_entity_ids()) so it runs once per statement, not once per row.
CREATE FUNCTION app.accessible_entity_ids() RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
  SELECT coalesce(array_agg(e.id), '{}'::uuid[])
  FROM public.legal_entities e
  JOIN public.memberships m
    ON m.organisation_id = e.organisation_id
   AND m.user_id = app.current_user_id()
   AND m.status = 'ACTIVE'
  WHERE e.organisation_id = app.current_organisation_id()
    AND (
      m.all_entities
      OR EXISTS (
        SELECT 1 FROM public.entity_access a
        WHERE a.membership_id = m.id AND a.legal_entity_id = e.id
      )
    )
$$;

-- True while the current organisation is being set up (no members yet), so registration can
-- create the first company's chart.
CREATE FUNCTION app.current_organisation_unclaimed() RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT app.current_organisation_id() IS NOT NULL
     AND app.is_unclaimed(app.current_organisation_id())
$$;

REVOKE ALL ON FUNCTION app.accessible_entity_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.current_organisation_unclaimed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.accessible_entity_ids() TO ledgerflow_app;
GRANT EXECUTE ON FUNCTION app.current_organisation_unclaimed() TO ledgerflow_app;

GRANT SELECT, INSERT, UPDATE ON "chart_of_accounts" TO ledgerflow_app;
-- No DELETE: accounts are archived, never removed, so ledger history keeps its accounts.

ALTER TABLE "chart_of_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chart_of_accounts" FORCE ROW LEVEL SECURITY;

CREATE POLICY chart_of_accounts_select ON "chart_of_accounts" FOR SELECT TO ledgerflow_app
  USING (
    organisation_id = (SELECT app.current_organisation_id())
    AND (
      legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
      OR (SELECT app.current_organisation_unclaimed())
    )
  );
CREATE POLICY chart_of_accounts_insert ON "chart_of_accounts" FOR INSERT TO ledgerflow_app
  WITH CHECK (
    organisation_id = (SELECT app.current_organisation_id())
    AND (
      legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
      OR (SELECT app.current_organisation_unclaimed())
    )
  );
CREATE POLICY chart_of_accounts_update ON "chart_of_accounts" FOR UPDATE TO ledgerflow_app
  USING (
    organisation_id = (SELECT app.current_organisation_id())
    AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
  )
  WITH CHECK (
    organisation_id = (SELECT app.current_organisation_id())
    AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
  );
