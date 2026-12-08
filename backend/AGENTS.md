# AGENTS.md

## NestJS

This app's version of NestJS is likely newer than what you know. https://docs.nestjs.com/llms.txt indexes its documentation, with a markdown page per chapter.

The official NestJS agent skills are installed with `npx @nestjs/skills add --agent all`, which also updates them: the mistakes agents make in Nest apps, with recipes checked on the released packages. An agent loads a skill when a task matches it.

Nest has first-party packages for these, so check them before adding another library or writing your own:

- Databases: [`@nestjs/typeorm`](https://docs.nestjs.com/data/typeorm.md), [`@nestjs/drizzle`](https://docs.nestjs.com/data/drizzle.md), [`@nestjs/mongoose`](https://docs.nestjs.com/data/mongodb.md), [`@nestjs/sequelize`](https://docs.nestjs.com/data/sequelize.md).
- OpenAPI: [`@nestjs/swagger`](https://docs.nestjs.com/openapi/introduction.md). GraphQL: [`@nestjs/graphql`](https://docs.nestjs.com/graphql/quick-start.md). WebSockets: [`@nestjs/websockets`](https://docs.nestjs.com/websockets/gateways.md). Microservices: [`@nestjs/microservices`](https://docs.nestjs.com/microservices/basics.md).
- Sign-in: [`@nestjs/authentication`](https://docs.nestjs.com/security/authentication.md). Permissions: [`@nestjs/authorization`](https://docs.nestjs.com/security/authorization.md). Rate limiting: [`@nestjs/throttler`](https://docs.nestjs.com/security/rate-limiting.md).
- Configuration: [`@nestjs/config`](https://docs.nestjs.com/application/configuration.md). Caching: [`@nestjs/cache-manager`](https://docs.nestjs.com/data/caching.md). Health checks: [`@nestjs/terminus`](https://docs.nestjs.com/reliability/terminus.md). Events inside the app: [`@nestjs/event-emitter`](https://docs.nestjs.com/application/events.md).
- Email: [`@nestjs/mail`](https://docs.nestjs.com/application/mail.md). Files, S3 included: [`@nestjs/storage`](https://docs.nestjs.com/application/file-storage.md). Translations: [`@nestjs/i18n`](https://docs.nestjs.com/application/i18n.md).
- Retries, timeouts and circuit breakers: [`@nestjs/resilience`](https://docs.nestjs.com/reliability/resilience.md).
- Idempotency keys: [`@nestjs/idempotency`](https://docs.nestjs.com/reliability/idempotency.md). Transactional outbox: [`@nestjs/outbox`](https://docs.nestjs.com/reliability/outbox.md). Sending and receiving webhooks: [`@nestjs/webhooks`](https://docs.nestjs.com/http/webhooks.md).
- Queues: [`@nestjs/bullmq`](https://docs.nestjs.com/application/queues.md). Scheduled jobs: [`@nestjs/schedule`](https://docs.nestjs.com/application/task-scheduling.md).
- Running a scheduled job on one instance, and locks: [`@nestjs/locks`](https://docs.nestjs.com/reliability/locks.md). Processes that take days: [`@nestjs/workflows`](https://docs.nestjs.com/reliability/workflows.md).
- Language models, tools and agents: [`@nestjs/ai`](https://docs.nestjs.com/ai/overview.md). MCP servers: [`@nestjs/mcp`](https://docs.nestjs.com/mcp/overview.md).

Validation works with Zod, Valibot, ArkType or any other Standard Schema library, with no classes or decorator metadata: `StandardSchemaValidationPipe` with `@Body({ schema })` or `@Param('id', { schema })` (https://docs.nestjs.com/application/validation.md). `class-validator` still works, through `ValidationPipe`.

`NodeAdapter` from `@nestjs/platform-node` is the fastest HTTP adapter, ahead of Fastify (https://docs.nestjs.com/http/performance.md).

A route handler can return a web `Response`, a `ReadableStream` or an async generator, and Nest streams it as it's produced (https://docs.nestjs.com/http/streaming-responses.md).

Nest's packages are ESM only, and this project is ESM too: relative imports end in `.js`, `__dirname` doesn't exist (use `import.meta.dirname`), and tests run on Vitest, so mocks are `vi.fn()`, not `jest.fn()`.

In this project, `src/main.ts` creates the app and listens on `PORT` (4000 by default), `src/app.module.ts` is the root module that imports the others, and `AppController` and `AppService` are samples. Unit tests sit beside the code as `*.spec.ts` and the e2e test is in `test/`; Vitest runs them (`pnpm test`, `pnpm test:e2e`). This repo uses pnpm workspaces, not npm.

When a task says how to test, follow it. When it says nothing, cover the behaviour you change with focused tests rather than adding broad e2e suites.

## LedgerFlow rules

- No hosted or paid service dependencies (PRD v2.1 §18). NestJS Observe was removed on purpose; do not add it back or ask the user to link it.
- Database: Prisma 7 with `@prisma/adapter-pg`. The schema is in `prisma/schema.prisma`; the generated client is in `src/generated/prisma` (not committed). Rules Prisma cannot express (check constraints, partial indexes) are added by hand to the migration SQL.
- Money is never a JavaScript float. Use NUMERIC columns and decimal arithmetic.
- Tenant isolation is enforced by PostgreSQL Row-Level Security. The API connects as `ledgerflow_app`, which cannot bypass RLS. Read or write tenant tables only inside `prisma.withContext({ userId, organisationId }, tx => ...)`; outside it, tenant tables return no rows.
- Routes that work inside one organisation use `@TenantScoped()` or `@RequirePermissions(...)`; the organisation comes from the `X-Organisation-Id` header and is checked by `TenantGuard`.
- Every new table holding organisation data needs, in its migration: `ENABLE` and `FORCE ROW LEVEL SECURITY`, policies using `app.can_read_org` / `app.can_write_org`, or for rows tied to a legal entity the pattern in the `chart_of_accounts` migration (`legal_entity_id = ANY ((SELECT app.accessible_entity_ids())::uuid[])`, which runs once per query), and explicit `GRANT`s to `ledgerflow_app`. `test/tenant-isolation.e2e-spec.ts` fails if a reachable table lacks RLS.
- Prisma 7's `migrate dev` does not regenerate the client: use `pnpm db:migrate`, which does both, or run `pnpm db:generate` after schema changes.
- Each legal entity has its own chart of accounts, seeded from `src/accounting/chart-of-accounts/ghana-sme.template.ts`. Posting code finds accounts by `systemKey`, never by code, because companies may renumber.
- Journals are saved as drafts and posted by setting `status = POSTED`; the `app.guard_journal_entry` trigger checks the balance, accounts and open period, then assigns the number and totals. Posted journals cannot be changed or deleted: correct them with a reversal (`POST .../journals/:id/reverse`). Closed periods reject postings.
- Database rules raise errors starting with `LedgerFlow: `; `ledgerflowRuleMessage` (`src/common/db-errors.ts`) turns them into 400 responses.
- `audit_logs` is append-only and written by triggers. Test cleanup runs as the owner with `SET LOCAL ledgerflow.maintenance = 'on'` (see `test/support/db.ts`); the app role can never use maintenance mode.
- Reports (`src/accounting/reports`) read posted journal lines only, with sums done in SQL NUMERIC and returned as text. General-ledger balances are signed in the account's normal direction (positive = its usual side); the trial balance uses debit and credit columns.
- Bank, MoMo and cash accounts (`src/banking`) each own a ledger account under the header found by systemKey (`bank_header`, `mobile_money_header`, `cash_header`), coded `1120-01`, `1120-02`, ... Balances come from posted journal lines, never a stored figure. Transactions post through `JournalsService.postSystemJournal` and are voided through `reverseWithin`; the `app.guard_transaction` trigger keeps posted ones unchanged.
- Invoicing (`src/invoicing`): sales invoices (`/invoices`) and supplier bills (`/bills`) share `InvoicesService`, split by `direction`. Issuing posts to the control account found by systemKey (`accounts_receivable` / `accounts_payable`) and the database assigns INV-/BILL- numbers. Amounts paid are summed from posted payments, never stored; the payment guard locks the invoice row to stop overpayment. Line amounts are quantity × price rounded half-up, checked by the database.
- Projects (`src/projects`) are tagged on journal lines (`project_id`); transactions and invoice lines pass their tag to the lines they post. Project revenue is the net credit on REVENUE accounts and cost the net debit on EXPENSE accounts over posted tagged lines. A COMPLETED project takes no new postings (checked by `requireActiveProjects` and by the `journal_entries_project_guard` trigger), but reversals are allowed.
- `GET /health` is a public liveness route that never touches the database. A cron-job.org job (see DEPLOY.md) pings it every 10 minutes during Ghana working hours so the free Render service does not sleep; keep it database-free so Neon can still scale to zero.
