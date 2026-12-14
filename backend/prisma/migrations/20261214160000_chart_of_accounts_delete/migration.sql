-- Unused ledger accounts may be deleted (the API refuses system accounts, headers with
-- sub-accounts and any account ever referenced; foreign keys back that up). Used accounts
-- are archived instead, so the audit trail stays intact.
GRANT DELETE ON "chart_of_accounts" TO ledgerflow_app;

CREATE POLICY chart_of_accounts_delete ON "chart_of_accounts" FOR DELETE TO ledgerflow_app
  USING (organisation_id = (SELECT app.current_organisation_id())
         AND legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[]));
