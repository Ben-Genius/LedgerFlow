# LedgerFlow

Double-entry accounting and project accounting for Ghanaian businesses. One organisation can run
several companies (legal entities), each with its own chart of accounts, bank and mobile money
accounts, customers, suppliers, invoices, bills and reports, all in Ghana cedis.

## What it does

- **Chart of accounts**, seeded from a Ghana SME template for each company.
- **Journals**: drafts, posting, reversals and accounting periods that can be closed. Posted
  entries cannot be edited or deleted; corrections are made by reversal.
- **Bank, mobile money and cash accounts** with opening balances, and **transactions** (money in,
  money out, transfers) that post to the ledger.
- **Sales invoices and supplier bills** with payments, numbered `INV-` and `BILL-` per company.
- **Projects**: tag transactions and invoice lines to a job and see its revenue, cost, profit
  and budget.
- **Reports**: trial balance and general ledger.
- **Audit log** of every change, and **roles** (Owner, Administrator, Accountant, Approver,
  Viewer).

## Stack

| Part | Technology |
|---|---|
| Frontend | Next.js 16, React 19, Tailwind CSS 4, SWR (`frontend/`) |
| API | NestJS 12, Zod validation (`backend/`) |
| Database | PostgreSQL with row-level security, Prisma 7 (Neon in production) |
| Tooling | pnpm workspaces, Vitest, ESLint, oxlint |

### Rules the code follows

- **Money is never a JavaScript float.** Amounts are `NUMERIC` in the database and travel as
  strings; sums are done in SQL.
- **Tenant isolation is enforced by PostgreSQL row-level security.** The API connects as the
  restricted `ledgerflow_app` role, which cannot bypass it.
- **Posted records are immutable**, guarded by database triggers, and every change is written to
  an append-only audit log.
- **No paid or hosted service is built into the code** (PRD v2.1): it runs on any Node.js host
  with any PostgreSQL.

`backend/AGENTS.md` describes each module and its rules in detail.

## Repository layout

```
LedgerFlow/
├── backend/             NestJS API
│   ├── prisma/          schema and SQL migrations (RLS policies, triggers, checks)
│   ├── scripts/         setup-app-role.ts (database role set-up)
│   ├── src/             one folder per module: auth, accounting, banking, invoicing, projects…
│   └── test/            end-to-end tests against a real database
├── frontend/            Next.js app
│   └── src/
│       ├── app/         pages: (auth) sign-in and sign-up, (app) everything after sign-in
│       ├── components/  ui/ building blocks, finance/ forms and views, shell/ layout
│       └── lib/         API client, providers, hooks, formatting
├── render.yaml          API deployment on Render
└── DEPLOY.md            production set-up (Vercel + Render + Neon)
```

## Running it locally

### Requirements

- Node.js 24 (see `.nvmrc`; 22 or later works)
- pnpm 11 (`corepack enable` installs the version pinned in `package.json`)
- A PostgreSQL database. A free [Neon](https://neon.tech) project works; so does a local
  PostgreSQL (16 or later recommended; only Neon has been tested).

### Set-up

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Create `backend/.env` from the example and fill it in:

   ```bash
   cp backend/.env.example backend/.env
   ```

   - `DIRECT_URL`: the database owner connection (on Neon, the host **without** `-pooler`).
   - `DATABASE_URL`: for now, the owner's pooled connection; step 4 replaces it.
   - `JWT_ACCESS_SECRET`: at least 32 random characters (the file shows a command to make one).

3. Create the tables, rules and policies:

   ```bash
   pnpm db:migrate
   ```

4. Give the restricted `ledgerflow_app` role a password and point the API at it. This rewrites
   `DATABASE_URL` in `backend/.env`; running it again rotates the password.

   ```bash
   pnpm db:app-role
   ```

5. Start the API (port 4000) and the frontend (port 3000) together:

   ```bash
   pnpm dev
   ```

6. Open http://localhost:3000, choose **Create a workspace**, and sign up. The person who signs up
   is the organisation's Owner.

The frontend needs no configuration locally: it calls the API at `http://localhost:4000`.

## Commands

Run from the repository root.

| Command | What it does |
|---|---|
| `pnpm dev` | API and frontend together, reloading on changes |
| `pnpm dev:backend` / `pnpm dev:frontend` | One of them |
| `pnpm build` | Production build of both |
| `pnpm lint` | Lint both |
| `pnpm test` | API unit tests |
| `pnpm test:e2e` | API end-to-end tests (use the database in `backend/.env` and clean up after themselves) |
| `pnpm db:migrate` | Create a migration from schema changes and apply it (development) |
| `pnpm db:deploy` | Apply pending migrations only (production; never resets data) |
| `pnpm db:status` | Show which migrations are applied |
| `pnpm db:studio` | Browse the database in Prisma Studio |
| `pnpm db:app-role` | Set or rotate the `ledgerflow_app` password |

## Deployment

Production runs on Vercel (frontend), Render (API) and Neon (database). The browser only talks to
the Vercel site, which forwards `/api/*` to the API. Step-by-step set-up and every environment
variable are in [DEPLOY.md](DEPLOY.md).

## Not built yet

- VAT and Ghana levies (NHIL, GETFund, COVID-19 levy)
- Approval workflow for transactions and payment requests (the Approver role exists, with no
  screens yet)
- Budgets, procurement, bank statement import and reconciliation, document attachments
- Profit and loss and balance sheet reports
