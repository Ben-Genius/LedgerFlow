-- Adds the "Data entry" system role to organisations that already exist.
-- New organisations get it from SYSTEM_ROLES in src/auth/permissions.catalog.ts; keep the
-- permission list below in step with that definition.
--
-- roles and role_permissions force row-level security, and their policies only cover
-- ledgerflow_app. Lift FORCE for the backfill so it works whatever privileges the
-- migration role has, then restore it.

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO roles (id, organisation_id, key, name, description, is_system, created_at, updated_at)
SELECT gen_random_uuid(), o.id, 'data_entry', 'Data entry',
       'Records transactions as drafts for someone else to post; no reports or team access',
       true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM organisations o
ON CONFLICT (organisation_id, key) DO NOTHING;

-- The permissions table is filled by the API at startup, so on a brand-new database it may
-- still be empty here; onboarding then creates the role with its permissions instead.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'accounts.view',
  'transactions.view',
  'transactions.create',
  'accounting.view',
  'projects.view',
  'receivables.view',
  'payables.view',
  'payments.request',
  'documents.view',
  'documents.manage'
)
WHERE r.key = 'data_entry' AND r.is_system
ON CONFLICT DO NOTHING;

ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
