# LedgerFlow frontend

The Next.js app for LedgerFlow. Set-up, commands and deployment are in the
[main README](../README.md).

- Pages: `src/app/(auth)` (sign-in, sign-up) and `src/app/(app)` (everything after sign-in).
- Components: `src/components/ui` (buttons, inputs, tables, dialogs), `src/components/finance`
  (forms and views), `src/components/shell` (top bar, sidebar, Create menu, search).
- Data: `src/lib/api` (typed API client and endpoints), `src/lib/hooks/use-api.ts` (SWR).
- Look: colours, fonts and radii are CSS variables in `src/app/globals.css`.

Locally it calls the API at `http://localhost:4000`. In production it calls `/api`, which
`next.config.ts` forwards to the API (see [DEPLOY.md](../DEPLOY.md)).

This Next.js version has breaking changes from older releases: read `AGENTS.md` and the docs in
`node_modules/next/dist/docs/` before changing framework-level code.
