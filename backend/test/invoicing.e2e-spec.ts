/**
 * Contacts, sales invoices, supplier bills and payments: posting to receivables and payables,
 * rounding, part payments, overpayment, voiding, immutability and isolation.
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
const d1 = `${year}-04-01`;
const d2 = `${year}-04-15`;

interface Acc {
  token: string;
  orgId: string;
  entityId: string;
}

describe('Invoicing (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Acc;
  let b: Acc;
  const chart: Record<string, string> = {};
  let bank: { id: string; ledgerAccountId: string };
  let customer: string;
  let supplier: string;
  let invoiceId: string;

  const call = (acc: Acc, method: 'get' | 'post' | 'patch' | 'delete', url: string) =>
    http[method](url)
      .set('Authorization', `Bearer ${acc.token}`)
      .set('X-Organisation-Id', acc.orgId);
  const base = (acc: Acc) => `/legal-entities/${acc.entityId}`;
  const inv = (acc: Acc) => `${base(acc)}/invoices`;
  const bills = (acc: Acc) => `${base(acc)}/bills`;

  async function register(name: string): Promise<Acc> {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: `User ${name}`,
        email: `iv-${name}${suffix}`,
        password: 'a-long-test-password',
        organisationName: `Invoicing Test ${name} ${run}`,
      })
      .expect(201);
    return {
      token: res.body.accessToken,
      orgId: res.body.organisation.id,
      entityId: res.body.legalEntity.id,
    };
  }

  async function trialBalance(): Promise<Record<string, [string, string]>> {
    const res = await call(a, 'get', `${base(a)}/reports/trial-balance?asOf=${year}-12-31`).expect(
      200,
    );
    expect(res.body.totals.balanced).toBe(true);
    return Object.fromEntries(
      res.body.accounts.map((r: { code: string; debit: string; credit: string }) => [
        r.code,
        [r.debit, r.credit],
      ]),
    );
  }

  const bankBalance = async () =>
    (await call(a, 'get', `${base(a)}/financial-accounts/${bank.id}`).expect(200)).body.balance;

  const pay = (url: string, amount: string) =>
    call(a, 'post', `${url}/payments`).send({
      financialAccountId: bank.id,
      paymentDate: d2,
      amount,
    });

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
    bank = (
      await call(a, 'post', `${base(a)}/financial-accounts`)
        .send({ name: 'Stanbic Current', kind: 'BANK' })
        .expect(201)
    ).body;
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  describe('contacts', () => {
    it('creates customers and suppliers, and refuses duplicates or no role', async () => {
      customer = (
        await call(a, 'post', `${base(a)}/contacts`)
          .send({ name: 'Mensah Construction Ltd', isCustomer: true, taxId: 'C0012345678' })
          .expect(201)
      ).body.id;
      supplier = (
        await call(a, 'post', `${base(a)}/contacts`)
          .send({ name: 'Accra Cement Supplies', isSupplier: true, paymentTermsDays: 14 })
          .expect(201)
      ).body.id;
      await call(a, 'post', `${base(a)}/contacts`)
        .send({ name: 'Mensah Construction Ltd', isCustomer: true })
        .expect(409);
      await call(a, 'post', `${base(a)}/contacts`).send({ name: 'Nobody' }).expect(400);
      await call(a, 'patch', `${base(a)}/contacts/${customer}`)
        .send({ isCustomer: false })
        .expect(400);

      const customers = await call(a, 'get', `${base(a)}/contacts?role=customer`).expect(200);
      expect(customers.body.map((c: { name: string }) => c.name)).toEqual([
        'Mensah Construction Ltd',
      ]);
    });
  });

  describe('sales invoices', () => {
    it('saves a draft with rounded line amounts and default due date, off the books', async () => {
      const res = await call(a, 'post', inv(a))
        .send({
          contactId: customer,
          issueDate: d1,
          lines: [
            { description: 'Site survey', accountId: chart['4300'], quantity: '2.5', unitPrice: '100.03' },
            { description: 'Materials', accountId: chart['4100'], unitPrice: '749.90' },
          ],
        })
        .expect(201);
      expect(res.body).toMatchObject({
        status: 'DRAFT',
        number: null,
        dueDate: `${year}-05-01`,
        total: '999.98',
      });
      expect(res.body.lines[0].amount).toBe('250.08');
      invoiceId = res.body.id;
      expect(await trialBalance()).toEqual({});
    });

    it('edits the draft, then issues it to receivables with a number', async () => {
      const edited = await call(a, 'patch', `${inv(a)}/${invoiceId}`)
        .send({
          reference: 'PO-778',
          lines: [
            { description: 'Site survey', accountId: chart['4300'], quantity: '2.5', unitPrice: '100.03' },
            { description: 'Materials', accountId: chart['4100'], unitPrice: '749.92' },
          ],
        });
      expect(edited.body.message ?? edited.status).toBe(200);
      expect(edited.body.total).toBe('1000.00');

      const issued = await call(a, 'post', `${inv(a)}/${invoiceId}/issue`).expect(200);
      expect(issued.body).toMatchObject({
        status: 'ISSUED',
        number: 'INV-000001',
        balanceDue: '1000.00',
      });
      expect(issued.body.journal.number).toMatch(/^JE-/);
      expect(await trialBalance()).toEqual({
        '1200': ['1000.00', '0.00'],
        '4100': ['0.00', '749.92'],
        '4300': ['0.00', '250.08'],
      });

      await call(a, 'patch', `${inv(a)}/${invoiceId}`).send({ notes: 'x' }).expect(409);
      await call(a, 'delete', `${inv(a)}/${invoiceId}`).expect(409);
      await call(a, 'post', `${inv(a)}/${invoiceId}/issue`).expect(409);
    });

    it('takes part payments, refuses overpayment and marks it paid in full', async () => {
      const part = await pay(`${inv(a)}/${invoiceId}`, '400.00').expect(201);
      expect(part.body).toMatchObject({ status: 'ISSUED', amountPaid: '400.00', balanceDue: '600.00' });
      await pay(`${inv(a)}/${invoiceId}`, '600.01').expect(400);

      const rest = await pay(`${inv(a)}/${invoiceId}`, '600.00').expect(201);
      expect(rest.body).toMatchObject({ status: 'PAID', balanceDue: '0.00' });
      expect(await bankBalance()).toBe('1000.00');
      await pay(`${inv(a)}/${invoiceId}`, '1.00').expect(400);
      expect((await trialBalance())['1200']).toBeUndefined();
    });

    it('voids a payment, which reopens the invoice', async () => {
      await call(a, 'post', `${inv(a)}/${invoiceId}/void`).send({ reason: 'x' }).expect(400);
      const detail = await call(a, 'get', `${inv(a)}/${invoiceId}`).expect(200);
      const last = detail.body.payments.find(
        (p: { amount: string }) => p.amount === '600.00',
      ).id;
      const res = await call(a, 'post', `${inv(a)}/${invoiceId}/payments/${last}/void`).expect(200);
      expect(res.body).toMatchObject({ status: 'ISSUED', amountPaid: '400.00', balanceDue: '600.00' });
      expect(await bankBalance()).toBe('400.00');
      await call(a, 'post', `${inv(a)}/${invoiceId}/payments/${last}/void`).expect(409);
    });

    it('lists overdue invoices with days overdue', async () => {
      const res = await call(a, 'get', `${inv(a)}?overdue=true`).expect(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].balanceDue).toBe('600.00');
      expect(res.body.items[0].overdueDays).toBeGreaterThan(0);
    });

    it('voids an unpaid invoice by reversing its journal', async () => {
      const fresh = await call(a, 'post', inv(a))
        .send({
          contactId: customer,
          issueDate: d2,
          issue: true,
          lines: [{ description: 'Consulting', accountId: chart['4300'], unitPrice: '300.00' }],
        })
        .expect(201);
      expect(fresh.body.number).toBe('INV-000002');
      const voided = await call(a, 'post', `${inv(a)}/${fresh.body.id}/void`)
        .send({ reason: 'Raised in error' })
        .expect(200);
      expect(voided.body).toMatchObject({ status: 'VOIDED', balanceDue: '0.00' });
      expect(voided.body.voidJournal.number).toMatch(/^JE-/);
      expect((await trialBalance())['1200']).toEqual(['600.00', '0.00']);
    });

    it('refuses the wrong contact or accounts on lines', async () => {
      const line = { description: 'x', unitPrice: '1.00' };
      const draft = (accountId: string, contactId = customer) =>
        call(a, 'post', inv(a)).send({
          contactId,
          issueDate: d1,
          lines: [{ ...line, accountId }],
        });
      await draft(chart['4100'], supplier).expect(400);
      await draft(chart['1200']).expect(400);
      await draft(bank.ledgerAccountId).expect(400);
      await draft(chart['4000']).expect(400);
    });
  });

  describe('supplier bills', () => {
    it('posts a bill to payables and pays it from the bank', async () => {
      const bill = await call(a, 'post', bills(a))
        .send({
          contactId: supplier,
          issueDate: d1,
          reference: 'ACS/2291',
          issue: true,
          lines: [{ description: 'Office rent', accountId: chart['6200'], unitPrice: '500.00' }],
        })
        .expect(201);
      expect(bill.body).toMatchObject({
        status: 'ISSUED',
        number: 'BILL-000001',
        dueDate: `${year}-04-15`,
      });
      expect((await trialBalance())['2110']).toEqual(['0.00', '500.00']);

      const paid = await pay(`${bills(a)}/${bill.body.id}`, '500.00').expect(201);
      expect(paid.body.status).toBe('PAID');
      expect(await bankBalance()).toBe('-100.00');
      expect((await trialBalance())['2110']).toBeUndefined();

      // A bill is not visible as a sales invoice.
      await call(a, 'get', `${inv(a)}/${bill.body.id}`).expect(404);
    });
  });

  describe('enforced by the database and isolation', () => {
    it('stops anyone, even the database owner, changing an issued invoice or its lines', async () => {
      await expect(
        owner.invoice.update({ where: { id: invoiceId }, data: { total: '1.00' } }),
      ).rejects.toThrow(/issued invoices cannot be changed/);
      await expect(
        owner.invoiceLine.updateMany({ where: { invoiceId }, data: { description: 'changed' } }),
      ).rejects.toThrow(/lines of an issued invoice cannot be changed/);
    });

    it("keeps each organisation's invoices apart", async () => {
      await call(b, 'get', inv(a)).expect(404);
      await call(b, 'get', `${base(a)}/contacts`).expect(404);
      const own = await call(b, 'get', inv(b)).expect(200);
      expect(own.body.total).toBe(0);
    });
  });
});
