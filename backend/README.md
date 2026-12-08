# LedgerFlow API

The NestJS API for LedgerFlow. Set-up, commands and deployment are in the
[main README](../README.md).

- Modules live in `src/` (auth, accounting, banking, invoicing, projects, audit, organisations…).
- The schema is `prisma/schema.prisma`; rules Prisma cannot express (row-level security
  policies, triggers, check constraints) are in the SQL of `prisma/migrations/`.
- `AGENTS.md` lists the rules every change must keep: money as `NUMERIC`, row-level security on
  every tenant table, immutable posted records, audit triggers.

Tests: `pnpm test` (unit) and `pnpm test:e2e` (against the database in `.env`).
