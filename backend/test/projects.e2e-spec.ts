/**
 * Projects: tagging from invoices, bills, transactions and journals, project profit and loss
 * against budget, completed projects refusing new postings, and isolation.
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
const d1 = `${year}-05-05`;

interface Acc {
  token: string;
  orgId: string;
  entityId: string;
}

describe('Projects (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Acc;
  let b: Acc;
  const chart: Record<string, string> = {};
  let bankId: string;
  let customer: string;
  let supplier: string;
  let project: string;
  let expenseTxn: string;
  let journalId: string;
  let draftJournalId: string;

  const call = (acc: Acc, method: 'get' | 'post' | 'patch', url: string) =>
    http[method](url)
      .set('Authorization', `Bearer ${acc.token}`)
      .set('X-Organisation-Id', acc.orgId);
  const base = (acc: Acc) => `/legal-entities/${acc.entityId}`;
  const projects = (acc: Acc) => `${base(acc)}/projects`;

  async function register(name: string): Promise<Acc> {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: `User ${name}`,
        email: `pj-${name}${suffix}`,
        password: 'a-long-test-password',
        organisationName: `Projects Test ${name} ${run}`,
      })
      .expect(201);
    return {
      token: res.body.accessToken,
      orgId: res.body.organisation.id,
      entityId: res.body.legalEntity.id,
    };
  }

  const contact = async (name: string, role: 'isCustomer' | 'isSupplier') =>
    (await call(a, 'post', `${base(a)}/contacts`).send({ name, [role]: true }).expect(201)).body
      .id as string;

  const projectFigures = async () => (await call(a, 'get', `${projects(a)}/${project}`).expect(200)).body;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    owner = ownerPrisma();
    a = await register('a');
    b = await register('b');
    const res = await call(a, 'get', `${base(a)}/accounts`).expect(200);
    for (const x of res.body as { code: string; id: string }[]) chart[x.code] = x.id;
    bankId = (
      await call(a, 'post', `${base(a)}/financial-accounts`)
        .send({ name: 'Fidelity Current', kind: 'BANK' })
        .expect(201)
    ).body.id;
    customer = await contact('Ghana Highway Authority', 'isCustomer');
    supplier = await contact('Tema Equipment Hire', 'isSupplier');
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  it('creates a project with a contract value and cost budget', async () => {
    const res = await call(a, 'post', projects(a))
      .send({
        code: 'P-001',
        name: 'Kasoa road resurfacing',
        contactId: customer,
        startDate: d1,
        contractValue: '10000.00',
        budgetCost: '6000.00',
      })
      .expect(201);
    expect(res.body).toMatchObject({
      status: 'ACTIVE',
      revenue: '0.00',
      cost: '0.00',
      marginPercent: null,
      budgetRemaining: '6000.00',
    });
    project = res.body.id;

    await call(a, 'post', projects(a)).send({ code: 'P-001', name: 'Again' }).expect(409);
    await call(a, 'post', projects(a))
      .send({ code: 'P-002', name: 'Wrong client', contactId: supplier })
      .expect(400);
  });

  it('collects revenue and costs tagged from invoices, bills, transactions and journals', async () => {
    await call(a, 'post', `${base(a)}/invoices`)
      .send({
        contactId: customer,
        issueDate: d1,
        issue: true,
        lines: [
          { description: 'Stage 1', accountId: chart['4200'], unitPrice: '4000.00', projectId: project },
        ],
      })
      .expect(201);
    await call(a, 'post', `${base(a)}/bills`)
      .send({
        contactId: supplier,
        issueDate: d1,
        issue: true,
        lines: [
          { description: 'Roller hire', accountId: chart['5400'], unitPrice: '499.75', projectId: project },
        ],
      })
      .expect(201);
    expenseTxn = (
      await call(a, 'post', `${base(a)}/transactions`)
        .send({
          type: 'EXPENSE',
          transactionDate: d1,
          description: 'Asphalt',
          amount: '1500.25',
          financialAccountId: bankId,
          categoryAccountId: chart['5100'],
          projectId: project,
          post: true,
        })
        .expect(201)
    ).body.id;
    journalId = (
      await call(a, 'post', `${base(a)}/journals`)
        .send({
          entryDate: d1,
          description: 'Site labour accrual',
          post: true,
          lines: [
            { accountId: chart['5300'], debit: '500.00', projectId: project },
            { accountId: chart['2120'], credit: '500.00' },
          ],
        })
        .expect(201)
    ).body.id;
    // Untagged costs do not count.
    await call(a, 'post', `${base(a)}/transactions`)
      .send({
        type: 'EXPENSE',
        transactionDate: d1,
        description: 'Office rent',
        amount: '800.00',
        financialAccountId: bankId,
        categoryAccountId: chart['6200'],
        post: true,
      })
      .expect(201);

    expect(await projectFigures()).toMatchObject({
      revenue: '4000.00',
      cost: '2500.00',
      profit: '1500.00',
      marginPercent: '37.5',
      revenueRemaining: '6000.00',
      budgetRemaining: '3500.00',
      budgetUsedPercent: '41.7',
    });
  }, 90_000);

  it('breaks the project profit and loss down by account', async () => {
    const res = await call(a, 'get', `${projects(a)}/${project}/profit-and-loss`).expect(200);
    expect(res.body.revenueByAccount.map((r: { code: string; amount: string }) => [r.code, r.amount])).toEqual([
      ['4200', '4000.00'],
    ]);
    expect(res.body.costsByAccount.map((r: { code: string; amount: string }) => [r.code, r.amount])).toEqual([
      ['5100', '1500.25'],
      ['5300', '500.00'],
      ['5400', '499.75'],
    ]);
    expect(res.body.profit).toBe('1500.00');

    const before = await call(a, 'get', `${projects(a)}/${project}/profit-and-loss?to=${year}-01-31`).expect(200);
    expect(before.body.revenue).toBe('0.00');
  });

  it('takes voided transactions back out of the project', async () => {
    await call(a, 'post', `${base(a)}/transactions/${expenseTxn}/void`)
      .send({ reason: 'Wrong supplier' })
      .expect(200);
    expect((await projectFigures()).cost).toBe('999.75');
  });

  it('keeps transfers out of projects', async () => {
    const other = await call(a, 'post', `${base(a)}/financial-accounts`)
      .send({ name: 'Site Cash', kind: 'CASH' })
      .expect(201);
    await call(a, 'post', `${base(a)}/transactions`)
      .send({
        type: 'TRANSFER',
        transactionDate: d1,
        description: 'Float',
        amount: '10.00',
        financialAccountId: bankId,
        toFinancialAccountId: other.body.id,
        projectId: project,
      })
      .expect(400);
  });

  it('refuses new postings to a completed project, but still allows reversals', async () => {
    draftJournalId = (
      await call(a, 'post', `${base(a)}/journals`)
        .send({
          entryDate: d1,
          description: 'Late cost',
          lines: [
            { accountId: chart['5300'], debit: '50.00', projectId: project },
            { accountId: chart['2120'], credit: '50.00' },
          ],
        })
        .expect(201)
    ).body.id;

    await call(a, 'patch', `${projects(a)}/${project}`).send({ status: 'COMPLETED' }).expect(200);

    // Checked by the API for new entries...
    const tagged = await call(a, 'post', `${base(a)}/transactions`).send({
      type: 'EXPENSE',
      transactionDate: d1,
      description: 'More asphalt',
      amount: '1.00',
      financialAccountId: bankId,
      categoryAccountId: chart['5100'],
      projectId: project,
    });
    expect(tagged.status).toBe(400);
    expect(tagged.body.message).toMatch(/P-001 is completed/);

    // ...and by the database when an older draft is posted.
    const posted = await call(a, 'post', `${base(a)}/journals/${draftJournalId}/post`);
    expect(posted.status).toBe(400);
    expect(posted.body.message).toMatch(/P-001 is completed/);

    await call(a, 'post', `${base(a)}/journals/${journalId}/reverse`).send({}).expect(201);
    expect((await projectFigures()).cost).toBe('499.75');
  });

  it("keeps each organisation's projects apart", async () => {
    await call(b, 'get', projects(a)).expect(404);
    await call(b, 'get', `${projects(a)}/${project}`).expect(404);
    expect((await call(b, 'get', projects(b)).expect(200)).body).toEqual([]);
  });
});
