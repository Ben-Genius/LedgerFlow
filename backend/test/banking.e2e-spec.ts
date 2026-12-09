/**
 * Financial accounts (bank, MoMo, cash) and transactions (income, expense, transfer):
 * ledger accounts and opening balances, posting, voiding, immutability and isolation.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { Decimal } from '../src/common/money.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { deleteTestData, ownerPrisma } from './support/db.js';

const run = randomBytes(4).toString('hex');
const suffix = `-${run}@ledgerflow.test`;
const year = new Date().getUTCFullYear() - 1;
const d0 = `${year}-03-01`;
const d1 = `${year}-03-10`;

interface Acc {
  token: string;
  orgId: string;
  entityId: string;
}

describe('Financial accounts and transactions (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Acc;
  let b: Acc;
  const chart: Record<string, string> = {};
  let bank: { id: string; ledgerAccountId: string };
  let momo: { id: string };
  let incomeId: string;

  const call = (acc: Acc, method: 'get' | 'post' | 'patch' | 'delete', url: string) =>
    http[method](url)
      .set('Authorization', `Bearer ${acc.token}`)
      .set('X-Organisation-Id', acc.orgId);
  const fa = (acc: Acc) => `/legal-entities/${acc.entityId}/financial-accounts`;
  const txns = (acc: Acc) => `/legal-entities/${acc.entityId}/transactions`;

  async function register(name: string): Promise<Acc> {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: `User ${name}`,
        email: `bk-${name}${suffix}`,
        password: 'a-long-test-password',
        organisationName: `Banking Test ${name} ${run}`,
      })
      .expect(201);
    return {
      token: res.body.accessToken,
      orgId: res.body.organisation.id,
      entityId: res.body.legalEntity.id,
    };
  }

  const balanceOf = async (id: string) =>
    (await call(a, 'get', `${fa(a)}/${id}`).expect(200)).body.balance;

  const record = (body: Record<string, unknown>) =>
    call(a, 'post', txns(a)).send({
      transactionDate: d1,
      description: 'Test',
      post: true,
      ...body,
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    owner = ownerPrisma();
    a = await register('a');
    b = await register('b');
    const res = await call(a, 'get', `/legal-entities/${a.entityId}/accounts`).expect(200);
    for (const x of res.body as { code: string; id: string }[]) chart[x.code] = x.id;
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  describe('financial accounts', () => {
    it('creates a bank account with its ledger account and opening balance', async () => {
      const res = await call(a, 'post', fa(a))
        .send({
          name: 'GCB Current',
          kind: 'BANK',
          institution: 'GCB Bank',
          accountNumber: '1011130012345',
          openingBalance: { amount: '5000.00', date: d0 },
        })
        .expect(201);
      expect(res.body).toMatchObject({
        kind: 'BANK',
        currency: 'GHS',
        ledgerAccountCode: '1120-01',
        balance: '5000.00',
      });
      bank = res.body;

      const tb = await call(
        a,
        'get',
        `/legal-entities/${a.entityId}/reports/trial-balance?asOf=${d0}`,
      ).expect(200);
      expect(tb.body.totals).toEqual({
        debit: '5000.00',
        credit: '5000.00',
        balanced: true,
      });
    });

    it('numbers accounts under their header and allows an overdrawn opening balance', async () => {
      const m = await call(a, 'post', fa(a))
        .send({ name: 'MTN MoMo', kind: 'MOBILE_MONEY', institution: 'MTN' })
        .expect(201);
      expect(m.body).toMatchObject({ ledgerAccountCode: '1130-01', balance: '0.00' });
      momo = m.body;

      const od = await call(a, 'post', fa(a))
        .send({
          name: 'Ecobank Overdraft',
          kind: 'BANK',
          openingBalance: { amount: '-250.00', date: d0 },
        })
        .expect(201);
      expect(od.body).toMatchObject({ ledgerAccountCode: '1120-02', balance: '-250.00' });
    });

    it('refuses a duplicate name and a zero opening balance', async () => {
      await call(a, 'post', fa(a)).send({ name: 'MTN MoMo', kind: 'CASH' }).expect(409);
      await call(a, 'post', fa(a))
        .send({ name: 'Petty Cash', kind: 'CASH', openingBalance: { amount: '0.00', date: d0 } })
        .expect(400);
    });
  });

  describe('transactions', () => {
    it('posts income into an account with its journal', async () => {
      const res = await record({
        type: 'INCOME',
        amount: '1200.50',
        financialAccountId: bank.id,
        categoryAccountId: chart['4100'],
        counterparty: 'Asante Builders',
      }).expect(201);
      expect(res.body).toMatchObject({ status: 'POSTED', amount: '1200.50' });
      expect(res.body.journal.number).toMatch(/^JE-\d{6}$/);
      incomeId = res.body.id;
      expect(await balanceOf(bank.id)).toBe('6200.50');
    });

    it('keeps drafts out of balances until they are posted', async () => {
      const draft = await record({
        type: 'EXPENSE',
        amount: '300.25',
        financialAccountId: bank.id,
        categoryAccountId: chart['6200'],
        post: false,
      }).expect(201);
      expect(draft.body).toMatchObject({ status: 'DRAFT', journal: null });
      expect(await balanceOf(bank.id)).toBe('6200.50');

      await call(a, 'post', `${txns(a)}/${draft.body.id}/post`).expect(200);
      expect(await balanceOf(bank.id)).toBe('5900.25');
      await call(a, 'post', `${txns(a)}/${draft.body.id}/post`).expect(409);
    });

    it('moves money between accounts with a transfer', async () => {
      await record({
        type: 'TRANSFER',
        amount: '1000.00',
        financialAccountId: bank.id,
        toFinancialAccountId: momo.id,
      }).expect(201);
      expect(await balanceOf(bank.id)).toBe('4900.25');
      expect(await balanceOf(momo.id)).toBe('1000.00');
    });

    it('refuses wrong categories and shapes', async () => {
      const income = { type: 'INCOME', amount: '10.00', financialAccountId: bank.id };
      await record({ ...income, categoryAccountId: bank.ledgerAccountId }).expect(400);
      await record({ ...income, categoryAccountId: chart['4000'] }).expect(400);
      await record(income).expect(400);
      await record({ ...income, categoryAccountId: chart['4100'], amount: '0.00' }).expect(400);
      await record({
        type: 'TRANSFER',
        amount: '10.00',
        financialAccountId: bank.id,
        toFinancialAccountId: bank.id,
      }).expect(400);
    });

    it('voids a posted transaction by reversing its journal, once', async () => {
      await call(a, 'delete', `${txns(a)}/${incomeId}`).expect(409);
      const res = await call(a, 'post', `${txns(a)}/${incomeId}/void`)
        .send({ reason: 'Entered twice' })
        .expect(200);
      expect(res.body).toMatchObject({ status: 'VOIDED', voidReason: 'Entered twice' });
      expect(res.body.voidJournal.number).toMatch(/^JE-/);
      expect(await balanceOf(bank.id)).toBe('3699.75');
      await call(a, 'post', `${txns(a)}/${incomeId}/void`).send({ reason: 'again' }).expect(409);
    });

    it('deletes drafts', async () => {
      const draft = await record({
        type: 'EXPENSE',
        amount: '5.00',
        financialAccountId: momo.id,
        categoryAccountId: chart['6200'],
        post: false,
      }).expect(201);
      await call(a, 'delete', `${txns(a)}/${draft.body.id}`).expect(204);
      await call(a, 'get', `${txns(a)}/${draft.body.id}`).expect(404);
    });

    it('edits a draft in place, but never a posted transaction', async () => {
      const expense = { type: 'EXPENSE', financialAccountId: bank.id, categoryAccountId: chart['6200'] };
      const draft = await record({ ...expense, amount: '5.00', post: false }).expect(201);
      const before = await balanceOf(bank.id);
      const edited = await call(a, 'patch', `${txns(a)}/${draft.body.id}`)
        .send({ ...expense, transactionDate: d1, description: 'Fixed', amount: '7.50', counterparty: 'Shell' })
        .expect(200);
      expect(edited.body).toMatchObject({ status: 'DRAFT', amount: '7.50', description: 'Fixed', counterparty: 'Shell' });
      // Sent whole: a field left out is cleared.
      const cleared = await call(a, 'patch', `${txns(a)}/${draft.body.id}`)
        .send({ ...expense, transactionDate: d1, description: 'Fixed', amount: '7.50', post: true })
        .expect(200);
      expect(cleared.body).toMatchObject({ status: 'POSTED', counterparty: null });
      expect(await balanceOf(bank.id)).toBe(new Decimal(before).minus('7.50').toFixed(2));
      await call(a, 'patch', `${txns(a)}/${draft.body.id}`)
        .send({ ...expense, transactionDate: d1, description: 'Again', amount: '1.00' })
        .expect(409);
      await call(a, 'post', `${txns(a)}/${draft.body.id}/void`).send({ reason: 'test over' }).expect(200);
    });

    it('corrects a posted transaction by voiding it and posting the copy, together', async () => {
      const expense = { type: 'EXPENSE', financialAccountId: bank.id, categoryAccountId: chart['6200'] };
      const before = await balanceOf(bank.id);
      const wrong = await record({ ...expense, amount: '50.00' }).expect(201);
      const fixed = await call(a, 'post', `${txns(a)}/${wrong.body.id}/correct`)
        .send({ ...expense, transactionDate: d1, description: 'Test', amount: '70.00', reason: 'Typed 50 instead of 70' })
        .expect(201);
      expect(fixed.body).toMatchObject({ status: 'POSTED', amount: '70.00' });
      expect(fixed.body.id).not.toBe(wrong.body.id);
      const old = await call(a, 'get', `${txns(a)}/${wrong.body.id}`).expect(200);
      expect(old.body).toMatchObject({ status: 'VOIDED', voidReason: 'Corrected: Typed 50 instead of 70' });
      expect(await balanceOf(bank.id)).toBe(new Decimal(before).minus('70.00').toFixed(2));
      // A failing copy leaves the original posted.
      await call(a, 'post', `${txns(a)}/${fixed.body.id}/correct`)
        .send({ ...expense, categoryAccountId: bank.ledgerAccountId, transactionDate: d1, description: 'Test', amount: '1.00', reason: 'x' })
        .expect(400);
      expect((await call(a, 'get', `${txns(a)}/${fixed.body.id}`).expect(200)).body.status).toBe('POSTED');
      await call(a, 'post', `${txns(a)}/${fixed.body.id}/void`).send({ reason: 'test over' }).expect(200);
      expect(await balanceOf(bank.id)).toBe(before);
    });

    it('lists by account, including transfers in', async () => {
      const res = await call(a, 'get', `${txns(a)}?financialAccountId=${momo.id}`).expect(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items[0].type).toBe('TRANSFER');
    });

    it('stops anyone, even the database owner, from changing a posted transaction', async () => {
      const posted = await owner.transaction.findFirstOrThrow({
        where: { legalEntityId: a.entityId, status: 'POSTED' },
      });
      await expect(
        owner.transaction.update({ where: { id: posted.id }, data: { amount: '1.00' } }),
      ).rejects.toThrow(/posted transactions cannot be changed/);
      await expect(owner.transaction.delete({ where: { id: posted.id } })).rejects.toThrow(
        /cannot be deleted/,
      );
    });
  });

  describe('archiving and isolation', () => {
    it('archives an account only once its balance is zero', async () => {
      await call(a, 'patch', `${fa(a)}/${bank.id}`).send({ status: 'ARCHIVED' }).expect(400);
      const empty = await call(a, 'post', fa(a)).send({ name: 'Old Till', kind: 'CASH' }).expect(201);
      await call(a, 'patch', `${fa(a)}/${empty.body.id}`).send({ status: 'ARCHIVED' }).expect(200);
      const list = await call(a, 'get', fa(a)).expect(200);
      expect(list.body.some((x: { id: string }) => x.id === empty.body.id)).toBe(false);
      await record({
        type: 'INCOME',
        amount: '1.00',
        financialAccountId: empty.body.id,
        categoryAccountId: chart['4100'],
      }).expect(400);
    });

    it("keeps each organisation's accounts and transactions apart", async () => {
      await call(b, 'get', fa(a)).expect(404);
      await call(b, 'get', txns(a)).expect(404);
      const own = await call(b, 'get', txns(b)).expect(200);
      expect(own.body.total).toBe(0);
    });
  });
});
