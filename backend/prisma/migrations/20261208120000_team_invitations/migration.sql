-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "full_name" VARCHAR(200),
    "role_id" UUID NOT NULL,
    "all_entities" BOOLEAN NOT NULL DEFAULT true,
    "legal_entity_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "invited_by_user_id" UUID,
    "accepted_at" TIMESTAMPTZ(3),
    "accepted_by_user_id" UUID,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "invitations_organisation_id_created_at_idx" ON "invitations"("organisation_id", "created_at");

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organisation_id_role_id_fkey" FOREIGN KEY ("organisation_id", "role_id") REFERENCES "roles"("organisation_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_user_id_fkey" FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_by_user_id_fkey" FOREIGN KEY ("accepted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ─── Rules Prisma cannot express ──────────────────────────────────────
ALTER TABLE "invitations"
  ADD CONSTRAINT "invitations_email_lowercase" CHECK (email = lower(email)),
  ADD CONSTRAINT "invitations_entities_chosen" CHECK (all_entities OR cardinality(legal_entity_ids) > 0);

-- At most one open invitation per person per organisation: inviting again replaces the old one.
CREATE UNIQUE INDEX "invitations_one_open_per_email"
  ON "invitations"(organisation_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- ─── Tenant isolation ─────────────────────────────────────────────────
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invitations" FORCE ROW LEVEL SECURITY;
CREATE POLICY invitations_select ON "invitations" FOR SELECT TO ledgerflow_app
  USING (app.can_read_org(organisation_id));
CREATE POLICY invitations_insert ON "invitations" FOR INSERT TO ledgerflow_app
  WITH CHECK (app.can_write_org(organisation_id));
CREATE POLICY invitations_update ON "invitations" FOR UPDATE TO ledgerflow_app
  USING (app.can_write_org(organisation_id)) WITH CHECK (app.can_write_org(organisation_id));

-- Kept as history: cancelled and used invitations are never deleted.
GRANT SELECT, INSERT, UPDATE ON "invitations" TO ledgerflow_app;

CREATE TRIGGER invitations_audit AFTER INSERT OR UPDATE OR DELETE ON "invitations"
  FOR EACH ROW EXECUTE FUNCTION app.audit_row_change();

-- ─── Accepting an invitation ──────────────────────────────────────────
-- The invitee is not a member yet, so RLS hides the organisation from them. These two
-- functions are the only way in: both are keyed by the token hash, which only the person
-- holding the link can produce.

-- What the invite page shows before someone accepts. Never reveals the organisation's data.
CREATE FUNCTION app.invitation_preview(p_token_hash text)
  RETURNS TABLE (
    organisation_name text,
    email text,
    full_name text,
    role_name text,
    invited_by_name text,
    expires_at timestamptz,
    state text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
  SELECT o.name::text,
         i.email::text,
         i.full_name::text,
         r.name::text,
         u.full_name::text,
         i.expires_at,
         CASE
           WHEN i.revoked_at IS NOT NULL THEN 'revoked'
           WHEN i.accepted_at IS NOT NULL THEN 'accepted'
           WHEN i.expires_at <= now() THEN 'expired'
           WHEN o.status <> 'ACTIVE' THEN 'revoked'
           ELSE 'open'
         END
  FROM public.invitations i
  JOIN public.organisations o ON o.id = i.organisation_id
  JOIN public.roles r ON r.id = i.role_id
  LEFT JOIN public.users u ON u.id = i.invited_by_user_id
  WHERE i.token_hash = p_token_hash
$$;

-- Adds the signed-in user (app.user_id) to the invitation's organisation with its role and
-- company access, and marks the invitation used. Returns the organisation id.
CREATE FUNCTION app.accept_invitation(p_token_hash text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  inv public.invitations%ROWTYPE;
  me uuid := app.current_user_id();
  my_email text;
  member_id uuid;
  member_status public.membership_status;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'LedgerFlow: sign in to accept this invitation';
  END IF;

  SELECT * INTO inv FROM public.invitations WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LedgerFlow: this invitation link is not valid';
  END IF;
  IF inv.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'LedgerFlow: this invitation was cancelled. Ask for a new link';
  END IF;
  IF inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LedgerFlow: this invitation has already been used';
  END IF;
  IF inv.expires_at <= now() THEN
    RAISE EXCEPTION 'LedgerFlow: this invitation has expired. Ask for a new link';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.organisations WHERE id = inv.organisation_id AND status = 'ACTIVE') THEN
    RAISE EXCEPTION 'LedgerFlow: this organisation is no longer active';
  END IF;

  SELECT email INTO my_email FROM public.users WHERE id = me AND status = 'ACTIVE';
  IF my_email IS DISTINCT FROM inv.email THEN
    RAISE EXCEPTION 'LedgerFlow: this invitation is for a different email address';
  END IF;

  SELECT id, status INTO member_id, member_status
  FROM public.memberships WHERE organisation_id = inv.organisation_id AND user_id = me
  FOR UPDATE;

  IF member_status = 'ACTIVE' THEN
    RAISE EXCEPTION 'LedgerFlow: you are already a member of this organisation';
  ELSIF member_id IS NOT NULL THEN
    -- A suspended member invited back: start again from the invitation's access.
    UPDATE public.memberships
       SET status = 'ACTIVE', all_entities = inv.all_entities, joined_at = now(),
           invited_by_user_id = inv.invited_by_user_id, invited_at = inv.created_at
     WHERE id = member_id;
    DELETE FROM public.membership_roles WHERE membership_id = member_id;
    DELETE FROM public.entity_access WHERE membership_id = member_id;
  ELSE
    INSERT INTO public.memberships
      (organisation_id, user_id, status, all_entities, invited_by_user_id, invited_at, joined_at)
    VALUES
      (inv.organisation_id, me, 'ACTIVE', inv.all_entities, inv.invited_by_user_id, inv.created_at, now())
    RETURNING id INTO member_id;
  END IF;

  INSERT INTO public.membership_roles (organisation_id, membership_id, role_id)
  VALUES (inv.organisation_id, member_id, inv.role_id);

  IF NOT inv.all_entities THEN
    -- Only companies that still exist in the organisation.
    INSERT INTO public.entity_access (organisation_id, membership_id, legal_entity_id)
    SELECT inv.organisation_id, member_id, e.id
    FROM public.legal_entities e
    WHERE e.organisation_id = inv.organisation_id AND e.id = ANY (inv.legal_entity_ids);
  END IF;

  UPDATE public.invitations
     SET accepted_at = now(), accepted_by_user_id = me, updated_at = now()
   WHERE id = inv.id;

  RETURN inv.organisation_id;
END
$$;

REVOKE ALL ON FUNCTION app.invitation_preview(text), app.accept_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_preview(text), app.accept_invitation(text) TO ledgerflow_app;
