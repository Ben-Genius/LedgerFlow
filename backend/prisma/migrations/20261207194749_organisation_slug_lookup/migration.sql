-- Slugs are unique across all organisations, but RLS hides other organisations from the
-- app. This answers "is this slug taken?" without revealing anything else.
CREATE FUNCTION app.organisation_slug_taken(candidate text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM public.organisations o WHERE o.slug = candidate)
$$;

REVOKE ALL ON FUNCTION app.organisation_slug_taken(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.organisation_slug_taken(text) TO ledgerflow_app;
