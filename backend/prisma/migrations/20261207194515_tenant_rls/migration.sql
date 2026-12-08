-- Tenant isolation with PostgreSQL Row-Level Security (PRD §20.7, §21).
--
-- The API connects as "ledgerflow_app", a role that cannot bypass RLS. For each request it
-- opens a transaction and sets two transaction-local settings:
--   app.user_id          the signed-in user
--   app.organisation_id  the organisation the request works in (empty when none)
-- Because they are transaction-local (set_config(..., true)), they disappear at COMMIT or
-- ROLLBACK and cannot leak to the next user of a pooled connection.
--
-- Rules:
--   * Without settings, the app role sees no tenant rows at all (fails closed).
--   * A user sees an organisation's rows only while they are an ACTIVE member of it.
--   * When app.organisation_id is set, only that organisation's rows are visible.
--   * Writes need app.organisation_id and an ACTIVE membership in it. The one exception is
--     setting up a brand-new organisation that has no members yet (registration).
--
-- Global tables (users, user_sessions, permissions) are not tenant data and have no RLS.
-- Every NEW table holding organisation data must enable and force RLS in its own migration;
-- test/tenant-isolation.e2e-spec.ts fails if one does not.

-- ─────────────────────────────────────────────────────────────
-- Restricted application role
-- ─────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ledgerflow_app') THEN
    -- Created without a password. `pnpm db:app-role` sets one and enables login,
    -- so no credential ever sits in a migration file.
    CREATE ROLE ledgerflow_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO ledgerflow_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  users, user_sessions,
  organisations, legal_entities, memberships, entity_access,
  roles, role_permissions, membership_roles
TO ledgerflow_app;

-- The permission catalogue is synced by the API at startup.
GRANT SELECT, INSERT, UPDATE ON permissions TO ledgerflow_app;

-- No access to _prisma_migrations. No default privileges: a new table is invisible to the
-- app until its migration grants access explicitly.

-- ─────────────────────────────────────────────────────────────
-- Helper functions (schema "app", ignored by Prisma)
-- ─────────────────────────────────────────────────────────────

CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO ledgerflow_app;

CREATE FUNCTION app.current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION app.current_organisation_id() RETURNS uuid
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$ SELECT nullif(current_setting('app.organisation_id', true), '')::uuid $$;

-- SECURITY DEFINER: runs as the migration owner so it can read memberships without
-- tripping over the memberships policy itself.
CREATE FUNCTION app.is_active_member(org uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.organisation_id = org
      AND m.user_id = app.current_user_id()
      AND m.status = 'ACTIVE'
  )
$$;

-- True only for an organisation being set up: it exists (or is being inserted) but nobody
-- belongs to it yet.
CREATE FUNCTION app.is_unclaimed(org uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.organisation_id = org)
$$;

-- May the current user READ rows of this organisation?
CREATE FUNCTION app.can_read_org(org uuid) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT
    (app.is_active_member(org)
       AND (app.current_organisation_id() IS NULL OR org = app.current_organisation_id()))
    OR (org = app.current_organisation_id() AND app.is_unclaimed(org))
$$;

-- May the current user WRITE rows of this organisation?
CREATE FUNCTION app.can_write_org(org uuid) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT org = app.current_organisation_id()
     AND (app.is_active_member(org) OR app.is_unclaimed(org))
$$;

-- May the current user work with this legal entity? For Phase 2 tables that carry a
-- legal_entity_id: all-entities members see every entity, others only those in entity_access.
CREATE FUNCTION app.can_access_entity(entity uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.legal_entities e
    JOIN public.memberships m
      ON m.organisation_id = e.organisation_id
     AND m.user_id = app.current_user_id()
     AND m.status = 'ACTIVE'
    WHERE e.id = entity
      AND e.organisation_id = app.current_organisation_id()
      AND (
        m.all_entities
        OR EXISTS (
          SELECT 1 FROM public.entity_access a
          WHERE a.membership_id = m.id AND a.legal_entity_id = e.id
        )
      )
  )
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO ledgerflow_app;

-- ─────────────────────────────────────────────────────────────
-- Policies
-- ─────────────────────────────────────────────────────────────

-- organisations: keyed by id. Never deleted by the app (no DELETE policy).
ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisations FORCE ROW LEVEL SECURITY;
CREATE POLICY organisations_select ON organisations FOR SELECT TO ledgerflow_app
  USING (app.can_read_org(id));
CREATE POLICY organisations_insert ON organisations FOR INSERT TO ledgerflow_app
  WITH CHECK (app.can_write_org(id));
CREATE POLICY organisations_update ON organisations FOR UPDATE TO ledgerflow_app
  USING (app.can_write_org(id)) WITH CHECK (app.can_write_org(id));

-- memberships: users can also always see their own membership rows (for "my organisations").
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY memberships_select ON memberships FOR SELECT TO ledgerflow_app
  USING (user_id = app.current_user_id() OR app.can_read_org(organisation_id));
CREATE POLICY memberships_insert ON memberships FOR INSERT TO ledgerflow_app
  WITH CHECK (app.can_write_org(organisation_id));
CREATE POLICY memberships_update ON memberships FOR UPDATE TO ledgerflow_app
  USING (app.can_write_org(organisation_id)) WITH CHECK (app.can_write_org(organisation_id));
CREATE POLICY memberships_delete ON memberships FOR DELETE TO ledgerflow_app
  USING (app.can_write_org(organisation_id));

-- Tables with an organisation_id column all follow the same pattern.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['legal_entities', 'roles', 'entity_access', 'membership_roles']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO ledgerflow_app USING (app.can_read_org(organisation_id))',
      t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO ledgerflow_app WITH CHECK (app.can_write_org(organisation_id))',
      t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE TO ledgerflow_app USING (app.can_write_org(organisation_id)) WITH CHECK (app.can_write_org(organisation_id))',
      t || '_update', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR DELETE TO ledgerflow_app USING (app.can_write_org(organisation_id))',
      t || '_delete', t);
  END LOOP;
END
$$;

-- role_permissions has no organisation_id; it follows its role.
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY role_permissions_select ON role_permissions FOR SELECT TO ledgerflow_app
  USING (EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id));
CREATE POLICY role_permissions_insert ON role_permissions FOR INSERT TO ledgerflow_app
  WITH CHECK (EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND app.can_write_org(r.organisation_id)));
CREATE POLICY role_permissions_delete ON role_permissions FOR DELETE TO ledgerflow_app
  USING (EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND app.can_write_org(r.organisation_id)));
