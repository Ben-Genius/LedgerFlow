/**
 * General ledger and trial balance: exact figures from posted journals only, opening and
 * closing balances, running balances across pages, and tenant isolation.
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
const password = 'a-long-test-password';

/** Dates in last year, so they are always in the past and their periods are open. */
const year = new Date().getUTCFullYear() - 1;
const d1 = `${year}-06-10`;
const d2 = `${year}-06-20`;
const d3 = `${year}-07-05`;
const julyFrom = `${year}-07-01`;
const julyTo = `${year}-07-31`;

interface Account {
  token: string;
  orgId: string;
  entityId: string;
}

interface TbRow {
  code: string;
  debit: string;
  credit: string;
}

interface GlRow {
  code: string;
  openingBalance: string;
  debit: string;
  credit: string;
  closingBalance: string;
  lineCount: number;
}

describe('General ledger and trial balance (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Account;
  let b: Account;
  const acct: Record<string, string> = {};
  const acctB: Record<string, string> = {};

  async function register(name: string): Promise<Account> {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: `User ${name}`,
        email: `rp-${name}${suffix}`,
        password,
        organisationName: `Reports Test ${name} ${run}`,
      })
      .expect(201);
    return {
      token: res.body.accessToken,
      orgId: res.body.organisation.id,
      entityId: res.body.legalEntity.id,
    };
  }

  const as = (acc: Account) => ({
    get: (url: string) =>
      http
        .get(url)
        .set('Authorization', `Bearer ${acc.token}`)
        .set('X-Organisation-Id', acc.orgId),
    post: (url: string) =>
      http
        .post(url)
        .set('Authorization', `Bearer ${acc.token}`)
        .set('X-Organisation-Id', acc.orgId),
  });
  const reports = (acc: Account) => `/legal-entities/${acc.entityId}/reports`;
  const journals = (acc: Account) => `/legal-entities/${acc.entityId}/journals`;

  async function journal(
    acc: Account,
    ids: Record<string, string>,
    entryDate: string,
    debitCode: string,
    creditCode: string,
    amount: string,
    post = true,
  ): Promise<string> {
    const res = await as(acc)
      .post(journals(acc))
      .send({
        entryDate,
        description: `${debitCode}/${creditCode} ${amount}`,
        lines: [
          { accountId: ids[debitCode], debit: amount },
          { accountId: ids[creditCode], credit: amount },
        ],
        post,
      })
      .expect(201);
    return res.body.id;
  }

  async function chart(acc: Account, into: Record<string, string>) {
    const res = await as(acc)
      .get(`/legal-entities/${acc.entityId}/accounts`)
      .expect(200);
    for (const x of res.body as { code: string; id: string }[])
      into[x.code] = x.id;
  }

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
    await chart(a, acct);
    await chart(b, acctB);

    const bank = await as(a)
      .post(`/legal-entities/${a.entityId}/accounts`)
      .send({ code: '1121', name: 'GCB Business Account', parentId: acct['1120'] })
      .expect(201);
    acct['1121'] = bank.body.id;
    const bankB = await as(b)
      .post(`/legal-entities/${b.entityId}/accounts`)
      .send({ code: '1121', name: 'Other Bank', parentId: acctB['1120'] })
      .expect(201);
    acctB['1121'] = bankB.body.id;

    // Company A's books:
    //   d1  capital paid in       Dr 1121 10000.00  Cr 3100
    //   d2  cash sale             Dr 1121  2500.50  Cr 4100
    //   d3  rent                  Dr 6200  1200.25  Cr 1121
    //   d3  reversal of the sale  Dr 4100  2500.50  Cr 1121
    //   d3  draft (never counts)  Dr 6200   999.00  Cr 1121
    await journal(a, acct, d1, '1121', '3100', '10000.00');
    const sale = await journal(a, acct, d2, '1121', '4100', '2500.50');
    await journal(a, acct, d3, '6200', '1121', '1200.25');
    await as(a)
      .post(`${journals(a)}/${sale}/reverse`)
      .send({ entryDate: d3 })
      .expect(201);
    await journal(a, acct, d3, '6200', '1121', '999.00', false);

    // Company B posts too; none of it may show up in A's reports.
    await journal(b, acctB, d2, '1121', '3100', '777.77');
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  describe('trial balance', () => {
    it('lists balances as at a day, from posted journals only', async () => {
      const res = await as(a)
        .get(`${reports(a)}/trial-balance?asOf=${d2}`)
        .expect(200);
      expect(res.body.asOf).toBe(d2);
      expect(res.body.currency).toBe('GHS');
      expect(
        res.body.accounts.map((r: TbRow) => [r.code, r.debit, r.credit]),
      ).toEqual([
        ['1121', '12500.50', '0.00'],
        ['3100', '0.00', '10000.00'],
        ['4100', '0.00', '2500.50'],
      ]);
      expect(res.body.totals).toEqual({
        debit: '12500.50',
        credit: '12500.50',
        balanced: true,
      });
    });

    it('includes later postings and reversals, and leaves out zero balances', async () => {
      const res = await as(a)
        .get(`${reports(a)}/trial-balance?asOf=${d3}`)
        .expect(200);
      expect(
        res.body.accounts.map((r: TbRow) => [r.code, r.debit, r.credit]),
      ).toEqual([
        ['1121', '8799.75', '0.00'],
        ['3100', '0.00', '10000.00'],
        ['6200', '1200.25', '0.00'],
      ]);
      expect(res.body.totals).toEqual({
        debit: '10000.00',
        credit: '10000.00',
        balanced: true,
      });
    });

    it('lists every postable account with includeZero', async () => {
      const res = await as(a)
        .get(`${reports(a)}/trial-balance?asOf=${d3}&includeZero=true`)
        .expect(200);
      const sales = res.body.accounts.find((r: TbRow) => r.code === '4100');
      expect(sales).toMatchObject({ debit: '0.00', credit: '0.00' });
      // Header accounts never appear: they cannot hold postings.
      expect(res.body.accounts.some((r: TbRow) => r.code === '1000')).toBe(
        false,
      );
      expect(res.body.totals.balanced).toBe(true);
    });

    it('is empty before the first posting', async () => {
      const res = await as(a)
        .get(`${reports(a)}/trial-balance?asOf=${year}-01-01`)
        .expect(200);
      expect(res.body.accounts).toEqual([]);
      expect(res.body.totals).toEqual({
        debit: '0.00',
        credit: '0.00',
        balanced: true,
      });
    });

    it('rejects a bad date', async () => {
      await as(a)
        .get(`${reports(a)}/trial-balance?asOf=31-12-2026`)
        .expect(400);
    });
  });

  describe('general ledger', () => {
    it('summarises each account: opening, movement, closing', async () => {
      const res = await as(a)
        .get(`${reports(a)}/general-ledger?from=${julyFrom}&to=${julyTo}`)
        .expect(200);
      expect(res.body).toMatchObject({ from: julyFrom, to: julyTo });
      const rows = Object.fromEntries(
        res.body.accounts.map((r: GlRow) => [
          r.code,
          [r.openingBalance, r.debit, r.credit, r.closingBalance, r.lineCount],
        ]),
      );
      expect(rows).toEqual({
        // Asset: balances are positive when in debit.
        '1121': ['12500.50', '0.00', '3700.75', '8799.75', 2],
        // Equity and revenue: balances are positive when in credit.
        '3100': ['10000.00', '0.00', '0.00', '10000.00', 0],
        '4100': ['2500.50', '2500.50', '0.00', '0.00', 1],
        '6200': ['0.00', '1200.25', '0.00', '1200.25', 1],
      });
      expect(res.body.totals).toEqual({ debit: '3700.75', credit: '3700.75' });
    });

    it('shows one account line by line with a running balance', async () => {
      const res = await as(a)
        .get(`${reports(a)}/general-ledger/${acct['1121']}?from=${d1}&to=${d3}`)
        .expect(200);
      expect(res.body.account).toMatchObject({
        code: '1121',
        normalBalance: 'DEBIT',
      });
      expect(res.body.openingBalance).toBe('0.00');
      expect(res.body.closingBalance).toBe('8799.75');
      expect(res.body.totals).toEqual({ debit: '12500.50', credit: '3700.75' });
      expect(res.body.total).toBe(4);
      expect(
        res.body.lines.map(
          (l: { entryDate: string; debit: string; credit: string; balance: string }) => [
            l.entryDate,
            l.debit,
            l.credit,
            l.balance,
          ],
        ),
      ).toEqual([
        [d1, '10000.00', '0.00', '10000.00'],
        [d2, '2500.50', '0.00', '12500.50'],
        [d3, '0.00', '1200.25', '11300.25'],
        [d3, '0.00', '2500.50', '8799.75'],
      ]);
      expect(res.body.lines[0].number).toMatch(/^JE-\d{6}$/);
    });

    it('carries the running balance across pages and from before the range', async () => {
      const page2 = await as(a)
        .get(
          `${reports(a)}/general-ledger/${acct['1121']}?from=${d1}&to=${d3}&page=2&pageSize=2`,
        )
        .expect(200);
      expect(
        page2.body.lines.map((l: { balance: string }) => l.balance),
      ).toEqual(['11300.25', '8799.75']);

      const july = await as(a)
        .get(`${reports(a)}/general-ledger/${acct['1121']}?from=${julyFrom}&to=${julyTo}`)
        .expect(200);
      expect(july.body.openingBalance).toBe('12500.50');
      expect(
        july.body.lines.map((l: { balance: string }) => l.balance),
      ).toEqual(['11300.25', '8799.75']);
    });

    it('shows credit-normal accounts as positive when in credit', async () => {
      const res = await as(a)
        .get(`${reports(a)}/general-ledger/${acct['4100']}?from=${d1}&to=${d3}`)
        .expect(200);
      expect(
        res.body.lines.map((l: { balance: string }) => l.balance),
      ).toEqual(['2500.50', '0.00']);
    });

    it('refuses header accounts, unknown accounts and bad ranges', async () => {
      await as(a)
        .get(`${reports(a)}/general-ledger/${acct['1000']}`)
        .expect(400);
      await as(a)
        .get(`${reports(a)}/general-ledger/${acctB['1121']}`)
        .expect(404);
      await as(a)
        .get(`${reports(a)}/general-ledger?from=${d3}&to=${d1}`)
        .expect(400);
      await as(a)
        .get(`${reports(a)}/general-ledger/${acct['1121']}?pageSize=501`)
        .expect(400);
    });
  });

  describe('isolation', () => {
    it("keeps each organisation's reports apart", async () => {
      await as(a).get(`${reports(b)}/trial-balance`).expect(404);
      const res = await as(b)
        .get(`${reports(b)}/trial-balance?asOf=${d3}`)
        .expect(200);
      expect(
        res.body.accounts.map((r: TbRow) => [r.code, r.debit, r.credit]),
      ).toEqual([
        ['1121', '777.77', '0.00'],
        ['3100', '0.00', '777.77'],
      ]);
    });
  });
});
