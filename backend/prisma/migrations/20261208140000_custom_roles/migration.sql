-- Splits posting out of invoice and bill management, so a role can prepare drafts without
-- being able to issue, void or take payment:
--   receivables.manage -> drafts and customers   receivables.issue -> issue, void, payments
--   payables.manage    -> drafts and suppliers   payables.issue    -> approve, void, payments
--
-- Every role that can manage invoices today keeps the same powers, then the "Data entry"
-- system role gains draft invoices and bills (see SYSTEM_ROLES in permissions.catalog.ts).

-- The API syncs the catalogue at startup, which runs after migrations: add the new keys now.
INSERT INTO permissions (key, module, description) VALUES
  ('receivables.issue', 'receivables', 'Issue and void invoices and record customer payments'),
  ('payables.issue', 'payables', 'Approve and void bills and record supplier payments')
ON CONFLICT (key) DO NOTHING;

-- role_permissions forces row-level security with policies for ledgerflow_app only.
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permissions (role_id, permission_id)
SELECT rp.role_id, issue.id
FROM role_permissions rp
JOIN permissions manage ON manage.id = rp.permission_id
JOIN permissions issue ON issue.key = replace(manage.key, '.manage', '.issue')
WHERE manage.key IN ('receivables.manage', 'payables.manage')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN ('receivables.manage', 'payables.manage')
WHERE r.key = 'data_entry' AND r.is_system
ON CONFLICT DO NOTHING;

ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;

-- Match the built-in role's description to its new scope.
ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
UPDATE roles
SET description = 'Prepares draft transactions, invoices and bills for someone else to post; no reports or team access',
    updated_at = CURRENT_TIMESTAMP
WHERE key = 'data_entry' AND is_system;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
