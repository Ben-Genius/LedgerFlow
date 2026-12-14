/**
 * Importing a bank, MoMo or cash statement: a dry run reports per row and saves nothing,
 * a real run creates drafts only when every row is fine, duplicates and closed months are
 * flagged, and posting many drafts skips closed months instead of failing the batch.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { deleteTestData, ownerPrisma } from './support/db.js';

const run = randomBytes(4).toString('hex');
const suffix = `-${run}@ledgerflow.test`;
const year = new Date().getUTCFullYear() - 1;
const nov = (day: number) => `${year}-11-${String(day).padStart(2, '0')}`;
const dec = (day: number) => `${year}-12-${String(day).padStart(2, '0')}`;

interface Acc {
  token: string;
  orgId: string;
  entityId: string;
}

describe('Transaction import (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Acc;
  let cash: string;
  let bank: string;
  let project: string;
  const chart: Record<string, string> = {};

  const call = (acc: Acc, method: 'get' | 'post' | 'patch' | 'delete', url: string) =>
    http[method](url).set('Authorization', `Bearer ${acc.token}`).set('X-Organisation-Id', acc.orgId);
  const base = () => `/legal-entities/${a.entityId}`;
  const importRows = (rows: Record<string, unknown>[], dryRun = false) =>
    call(a, 'post', `${base()}/transactions/import`).send({ financialAccountId: cash, dryRun, rows });

  beforeAll(async () => {
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    owner = ownerPrisma();
    const res = await http
      .post('/auth/register')
      .send({ fullName: 'Ama Import', email: `imp-a${suffix}`, password: 'a-long-test-password', organisationName: `Import ${run}` })
      .expect(201);
    a = { token: res.body.accessToken, orgId: res.body.organisation.id, entityId: res.body.legalEntity.id };
    const accounts = await call(a, 'get', `${base()}/accounts`).expect(200);
    for (const x of accounts.body as { code: string; id: string }[]) chart[x.code] = x.id;
    cash = (await call(a, 'post', `${base()}/financial-accounts`).send({ name: 'Site cash', kind: 'CASH' }).expect(201)).body.id;
    bank = (await call(a, 'post', `${base()}/financial-accounts`).send({ name: 'GT Bank', kind: 'BANK' }).expect(201)).body.id;
    project = (await call(a, 'post', `${base()}/projects`).send({ code: 'AH', name: 'Airport Hill' }).expect(201)).body.id;
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  const rows = () => [
    { line: 4, direction: 'IN', transactionDate: nov(30), description: 'Transfer from GT Bank', amount: '100000.00', otherFinancialAccountId: bank },
    { line: 5, direction: 'OUT', transactionDate: nov(30), description: 'Top finish POP cement', counterparty: 'Seaman JK', amount: '2840.00', categoryAccountId: chart['5100'] },
    { line: 6, direction: 'OUT', transactionDate: dec(1), description: 'Purchase of 10mm iron rods', counterparty: 'K Ofori Limited', amount: '81784.20', categoryAccountId: chart['5100'], projectId: project },
    { line: 7, direction: 'IN', transactionDate: dec(2), description: 'Refund for iron rods as discount', counterparty: 'K Ofori Limited', amount: '1390.00', categoryAccountId: chart['5100'] },
  ];

  it('dry run reports every row and saves nothing', async () => {
    const bad = [...rows(), { line: 9, direction: 'OUT', transactionDate: dec(2), description: 'Sand', amount: '1515.00' }];
    const res = await importRows(bad, true).expect(200);
    expect(res.body.summary).toMatchObject({ rows: 5, withErrors: 1, moneyIn: '101390.00', moneyOut: '86139.20' });
    expect(res.body.rows.find((r: { line: number }) => r.line === 9).errors[0]).toMatch(/Choose a category/);
    expect((await call(a, 'get', `${base()}/transactions`).expect(200)).body.total).toBe(0);
  });

  it('refuses the whole file while a row has errors, then imports drafts with the right shape', async () => {
    const withHeader = [...rows(), { line: 9, direction: 'OUT', transactionDate: dec(2), description: 'Header', amount: '5.00', categoryAccountId: chart['5000'] }];
    const refused = await importRows(withHeader).expect(400);
    expect(refused.body.message).toMatch(/Fix the 1 row/);
    expect((await call(a, 'get', `${base()}/transactions`).expect(200)).body.total).toBe(0);

    const res = await importRows(rows()).expect(200);
    expect(res.body.created).toBe(4);
    const list = (await call(a, 'get', `${base()}/transactions?pageSize=10`).expect(200)).body.items as {
      description: string;
      type: string;
      status: string;
      counterparty: string | null;
      financialAccount: { id: string };
      toFinancialAccount: { id: string } | null;
    }[];
    expect(list.every((t) => t.status === 'DRAFT')).toBe(true);
    const transfer = list.find((t) => t.description === 'Transfer from GT Bank')!;
    expect(transfer).toMatchObject({ type: 'TRANSFER', financialAccount: { id: bank }, toFinancialAccount: { id: cash } });
    expect(list.find((t) => t.description.startsWith('Refund'))).toMatchObject({ type: 'INCOME', counterparty: 'K Ofori Limited' });
  });

  it('flags rows that look already recorded', async () => {
    const res = await importRows(rows(), true).expect(200);
    expect(res.body.summary.duplicates).toBe(4);
    expect(res.body.rows[1].duplicateOf.description).toBe('Top finish POP cement');
  });

  it('posts many drafts, skipping a closed month, and keeps the books balanced', async () => {
    const drafts = (await call(a, 'get', `${base()}/transactions?status=DRAFT&pageSize=10`).expect(200)).body.items as { id: string }[];

    // Close November: post a throwaway entry there so the period exists, then close it.
    const seed = await call(a, 'post', `${base()}/transactions`)
      .send({ type: 'EXPENSE', transactionDate: nov(1), description: 'Seed', amount: '1.00', financialAccountId: bank, categoryAccountId: chart['6990'], post: true })
      .expect(201);
    expect(seed.body.status).toBe('POSTED');
    const periods = (await call(a, 'get', `${base()}/periods`).expect(200)).body as { id: string; startDate: string }[];
    const november = periods.find((p) => p.startDate === nov(1))!;
    await call(a, 'post', `${base()}/periods/${november.id}/close`).send({}).expect(200);

    const check = await importRows(rows().slice(1, 2).map((r) => ({ ...r, amount: '7.00' })), true).expect(200);
    expect(check.body.rows[0].closedPeriod).toBe(true);

    const res = await call(a, 'post', `${base()}/transactions/post-many`).send({ ids: drafts.map((d) => d.id) }).expect(200);
    expect(res.body.posted).toBe(2);
    expect(res.body.skipped).toHaveLength(2);
    expect(res.body.skipped[0].reason).toMatch(/November .* is closed/);

    const tb = await call(a, 'get', `${base()}/reports/trial-balance?asOf=${dec(31)}`).expect(200);
    expect(tb.body.totals.balanced).toBe(true);
  });

  it('takes a file holding several accounts and flags both halves of one transfer', async () => {
    const mixed = [
      { line: 20, financialAccountId: bank, direction: 'OUT', transactionDate: dec(3), description: 'To site cash', amount: '500.00', otherFinancialAccountId: cash },
      { line: 21, financialAccountId: cash, direction: 'IN', transactionDate: dec(3), description: 'From GT Bank', amount: '500.00', otherFinancialAccountId: bank },
      { line: 22, financialAccountId: bank, direction: 'OUT', transactionDate: nov(30), description: 'To site cash', amount: '100000.00', otherFinancialAccountId: cash },
      { line: 23, direction: 'OUT', transactionDate: dec(3), description: 'No account', amount: '5.00', categoryAccountId: chart['5100'] },
    ];
    const res = await call(a, 'post', `${base()}/transactions/import`).send({ dryRun: true, rows: mixed }).expect(200);
    const byLine = Object.fromEntries((res.body.rows as { line: number; errors: string[]; duplicateOf: unknown }[]).map((r) => [r.line, r]));
    expect(byLine[20]).toMatchObject({ errors: [], transferPairOf: null, duplicateOf: null });
    expect(byLine[21]).toMatchObject({ errors: [], transferPairOf: 20 });
    // Line 4 of the earlier import recorded this transfer from the cash side; the bank side sees it too.
    expect(byLine[22].duplicateOf).not.toBeNull();
    expect(byLine[23].errors).toContain('Choose the account this row belongs to');
  });

  it('deletes many drafts at once and leaves posted entries alone', async () => {
    const entry = (description: string, post: boolean) =>
      call(a, 'post', `${base()}/transactions`)
        .send({ type: 'EXPENSE', transactionDate: dec(10), description, amount: '3.00', financialAccountId: bank, categoryAccountId: chart['6990'], post })
        .expect(201)
        .then((r) => r.body.id as string);
    const first = await entry('Bulk draft one', false);
    const second = await entry('Bulk draft two', false);
    const posted = await entry('Bulk posted', true);

    const res = await call(a, 'post', `${base()}/transactions/delete-many`).send({ ids: [first, second, posted, first] }).expect(200);
    expect(res.body).toEqual({ deleted: 2, notDrafts: 1 });

    await call(a, 'get', `${base()}/transactions/${first}`).expect(404);
    await call(a, 'get', `${base()}/transactions/${second}`).expect(404);
    expect((await call(a, 'get', `${base()}/transactions/${posted}`).expect(200)).body.status).toBe('POSTED');

    await call(a, 'post', `${base()}/transactions/delete-many`).send({ ids: [] }).expect(400);
  });

  it('deleting many needs the create permission', async () => {
    const draft = (
      await call(a, 'post', `${base()}/transactions`)
        .send({ type: 'EXPENSE', transactionDate: dec(11), description: 'Viewer cannot delete', amount: '4.00', financialAccountId: bank, categoryAccountId: chart['6990'] })
        .expect(201)
    ).body.id as string;
    const roles = (await call(a, 'get', '/team/roles').expect(200)).body.roles as { key: string; id: string }[];
    const invite = await call(a, 'post', '/team/invitations')
      .send({ email: `imp-view${suffix}`, roleId: roles.find((r) => r.key === 'viewer')!.id })
      .expect(201);
    const joined = await http.post('/auth/invitations/accept').send({ token: invite.body.token, password: 'a-long-test-password', fullName: 'Vee Viewer' }).expect(200);
    const viewer = { ...a, token: joined.body.accessToken };

    await call(viewer, 'post', `${base()}/transactions/delete-many`).send({ ids: [draft] }).expect(403);
    expect((await call(a, 'get', `${base()}/transactions/${draft}`).expect(200)).body.status).toBe('DRAFT');
  });

  it('needs the import permission', async () => {
    const invite = await call(a, 'post', '/team/invitations').send({
      email: `imp-v${suffix}`,
      roleId: ((await call(a, 'get', '/team/roles').expect(200)).body.roles as { key: string; id: string }[]).find((r) => r.key === 'data_entry')!.id,
    }).expect(201);
    const joined = await http.post('/auth/invitations/accept').send({ token: invite.body.token, password: 'a-long-test-password', fullName: 'Dee Entry' }).expect(200);
    const clerk = { ...a, token: joined.body.accessToken };
    await call(clerk, 'post', `${base()}/transactions/import`).send({ financialAccountId: cash, rows: rows() }).expect(403);
    await call(clerk, 'post', `${base()}/transactions/post-many`).send({ ids: [cash] }).expect(403);
  });
});
