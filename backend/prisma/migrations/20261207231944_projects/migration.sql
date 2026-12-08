-- CreateEnum
CREATE TYPE "project_status" AS ENUM ('ACTIVE', 'COMPLETED');

-- AlterTable
ALTER TABLE "invoice_lines" ADD COLUMN     "project_id" UUID;

-- AlterTable
ALTER TABLE "journal_lines" ADD COLUMN     "project_id" UUID;

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "project_id" UUID;

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "legal_entity_id" UUID NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" VARCHAR(1000),
    "contact_id" UUID,
    "status" "project_status" NOT NULL DEFAULT 'ACTIVE',
    "start_date" DATE,
    "end_date" DATE,
    "contract_value" DECIMAL(20,2),
    "budget_cost" DECIMAL(20,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "projects_organisation_id_legal_entity_id_idx" ON "projects"("organisation_id", "legal_entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_legal_entity_id_code_key" ON "projects"("legal_entity_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "projects_legal_entity_id_id_key" ON "projects"("legal_entity_id", "id");

-- CreateIndex
CREATE INDEX "journal_lines_legal_entity_id_project_id_idx" ON "journal_lines"("legal_entity_id", "project_id");

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_legal_entity_id_project_id_fkey" FOREIGN KEY ("legal_entity_id", "project_id") REFERENCES "projects"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_legal_entity_id_project_id_fkey" FOREIGN KEY ("legal_entity_id", "project_id") REFERENCES "projects"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_legal_entity_id_project_id_fkey" FOREIGN KEY ("legal_entity_id", "project_id") REFERENCES "projects"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_organisation_id_legal_entity_id_fkey" FOREIGN KEY ("organisation_id", "legal_entity_id") REFERENCES "legal_entities"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_legal_entity_id_contact_id_fkey" FOREIGN KEY ("legal_entity_id", "contact_id") REFERENCES "contacts"("legal_entity_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Hand-written rules (Prisma cannot express these) ───────────────────

ALTER TABLE "projects"
  ADD CONSTRAINT projects_code_chk CHECK (length(btrim(code)) > 0 AND length(btrim(name)) > 0),
  ADD CONSTRAINT projects_dates_chk CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  ADD CONSTRAINT projects_amounts_chk CHECK (
    (contract_value IS NULL OR contract_value >= 0) AND (budget_cost IS NULL OR budget_cost >= 0)
  );

-- Transfers move money between the company's own accounts: they belong to no project.
ALTER TABLE "transactions"
  ADD CONSTRAINT transactions_project_chk CHECK (type <> 'TRANSFER' OR project_id IS NULL);

-- A completed project takes no new postings; reversals of its past entries are still allowed.
CREATE FUNCTION app.guard_journal_projects() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  closed_code text;
BEGIN
  IF app.in_maintenance() OR NEW.source = 'REVERSAL' THEN RETURN NEW; END IF;
  SELECT p.code INTO closed_code
  FROM public.journal_lines l JOIN public.projects p ON p.id = l.project_id
  WHERE l.journal_entry_id = NEW.id AND p.status <> 'ACTIVE'
  LIMIT 1;
  IF closed_code IS NOT NULL THEN
    RAISE EXCEPTION 'LedgerFlow: project % is completed and takes no new postings', closed_code
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER journal_entries_project_guard
  BEFORE UPDATE ON "journal_entries"
  FOR EACH ROW WHEN (OLD.status = 'DRAFT' AND NEW.status = 'POSTED')
  EXECUTE FUNCTION app.guard_journal_projects();

-- The project of a posted transaction is part of its record (the main guard predates it).
CREATE FUNCTION app.guard_transaction_project() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT app.in_maintenance() AND OLD.status <> 'DRAFT'
     AND NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'LedgerFlow: posted transactions cannot be changed; void them instead'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER transactions_project_guard
  BEFORE UPDATE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION app.guard_transaction_project();

REVOKE ALL ON FUNCTION app.guard_journal_projects(), app.guard_transaction_project() FROM PUBLIC;

CREATE TRIGGER projects_audit AFTER INSERT OR UPDATE OR DELETE ON "projects"
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

-- ─── Access for the app role ───────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE ON "projects" TO ledgerflow_app;  -- completed, never deleted

ALTER TABLE "projects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "projects" FORCE ROW LEVEL SECURITY;
CREATE POLICY projects_select ON "projects" FOR SELECT TO ledgerflow_app USING (
  organisation_id = (SELECT app.current_organisation_id())
  AND (legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
       OR (SELECT app.current_organisation_unclaimed())));
CREATE POLICY projects_insert ON "projects" FOR INSERT TO ledgerflow_app WITH CHECK (
  organisation_id = (SELECT app.current_organisation_id())
  AND (legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])
       OR (SELECT app.current_organisation_unclaimed())));
CREATE POLICY projects_update ON "projects" FOR UPDATE TO ledgerflow_app
  USING (organisation_id = (SELECT app.current_organisation_id())
         AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[]))
  WITH CHECK (organisation_id = (SELECT app.current_organisation_id())
         AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[]));
