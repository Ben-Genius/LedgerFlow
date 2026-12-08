-- The period guard runs as the caller (the app role) and checks app.in_maintenance().
-- The function only reports whether the OWNER switched maintenance on, so the app may call it.
GRANT EXECUTE ON FUNCTION app.in_maintenance() TO ledgerflow_app;
