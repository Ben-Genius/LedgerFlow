/**
 * Opening balances of bank, MoMo and cash accounts: an administrator can change one (the old
 * journal is reversed, a new one posted) until it is locked; the lock is one-way and the
 * database also refuses to reverse a locked opening journal by hand.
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
const day = (d: number) => `${year}-12-${String(d).padStart(2, '0')}`;

interface Acc {
  token: string;
  orgId: string;
  entityId: string;
}

describe('Opening balances (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Acc;
  let account: string;

  const call = (acc: Acc, method: 'get' | 'post' | 'put', url: string) =>
    http[method](url).set('Authorization', `Bearer ${acc.token}`).set('X-Organisation-Id', acc.orgId);
  const fa = () => `/legal-entities/${a.entityId}/financial-accounts`;

  beforeAll(async () => {
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    owner = ownerPrisma();
    const res = await http
      .post('/auth/register')
      .send({ fullName: 'Ola Opening', email: `ob-a${suffix}`, password: 'a-long-test-password', organisationName: `Opening ${run}` })
      .expect(201);
    a = { token: res.body.accessToken, orgId: res.body.organisation.id, entityId: res.body.legalEntity.id };
    account = (
      await call(a, 'post', fa())
        .send({ name: 'GCB current', kind: 'BANK', openingBalance: { amount: '1000.00', date: day(1) } })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  it('shows the opening balance and changes it by reversing the old journal', async () => {
    const before = (await call(a, 'get', `${fa()}/${account}`).expect(200)).body;
    expect(before.openingBalance).toMatchObject({ amount: '1000.00', date: day(1) });
    expect(before.openingBalanceLocked).toBe(false);

    const res = await call(a, 'put', `${fa()}/${account}/opening-balance`)
      .send({ amount: '1250.50', date: day(2), reason: 'Bank confirmation letter' })
      .expect(200);
    expect(res.body.openingBalance).toMatchObject({ amount: '1250.50', date: day(2) });
    expect(res.body.balance).toBe('1250.50');

    // The first opening journal stays in the ledger, cancelled by a reversal.
    const journals = (await call(a, 'get', `/legal-entities/${a.entityId}/journals?pageSize=50`).expect(200)).body.items as {
      source: string;
      description: string;
    }[];
    expect(journals.filter((j) => j.source === 'OPENING_BALANCE')).toHaveLength(2);
    expect(journals.some((j) => j.source === 'REVERSAL' && j.description.includes('Bank confirmation letter'))).toBe(true);
  });

  it('removes the opening balance with a zero amount', async () => {
    const other = (await call(a, 'post', fa()).send({ name: 'MoMo float', kind: 'MOBILE_MONEY', openingBalance: { amount: '50.00', date: day(1) } }).expect(201)).body.id;
    const res = await call(a, 'put', `${fa()}/${other}/opening-balance`).send({ amount: '0', date: day(1), reason: 'Wallet was empty' }).expect(200);
    expect(res.body.openingBalance).toBeNull();
    expect(res.body.balance).toBe('0.00');
  });

  it('locks for good: no more changes, no unlocking, no manual reversal', async () => {
    const locked = await call(a, 'post', `${fa()}/${account}/opening-balance/lock`).expect(200);
    expect(locked.body).toMatchObject({ openingBalanceLocked: true, openingBalanceLockedBy: 'Ola Opening' });

    await call(a, 'put', `${fa()}/${account}/opening-balance`).send({ amount: '1.00', date: day(2), reason: 'Try again' }).expect(409);
    await call(a, 'post', `${fa()}/${account}/opening-balance/lock`).expect(409);

    const journalId = locked.body.openingBalance.journalId as string;
    const reversal = await call(a, 'post', `/legal-entities/${a.entityId}/journals/${journalId}/reverse`).send({}).expect(400);
    expect(reversal.body.message).toMatch(/locked/);

    // The audit trail names the person and the account, not their ids.
    const audit = (await call(a, 'get', `/audit-logs?tableName=financial_accounts&recordId=${account}&action=UPDATE`).expect(200)).body;
    expect(audit.items[0]).toMatchObject({ actor: { name: 'Ola Opening' }, recordLabel: 'GCB current' });
    expect(Object.keys(audit.items[0].changes)).toContain('opening_balance_locked_at');
    expect(Object.values(audit.refs)).toContain('Ola Opening');

    // Even the database owner's direct path refuses to clear the lock.
    await expect(
      owner.financialAccount.update({ where: { id: account }, data: { openingBalanceLockedAt: null, openingBalanceLockedByUserId: null } }),
    ).rejects.toThrow(/locked/);
  });

  it('needs the opening balance permission', async () => {
    const roles = (await call(a, 'get', '/team/roles').expect(200)).body.roles as { key: string; id: string }[];
    const invite = await call(a, 'post', '/team/invitations')
      .send({ email: `ob-acct${suffix}`, roleId: roles.find((r) => r.key === 'accountant')!.id })
      .expect(201);
    const joined = await http.post('/auth/invitations/accept').send({ token: invite.body.token, password: 'a-long-test-password', fullName: 'Ace Accountant' }).expect(200);
    const accountant = { ...a, token: joined.body.accessToken };
    const other = (await call(a, 'post', fa()).send({ name: 'Petty cash', kind: 'CASH' }).expect(201)).body.id;

    await call(accountant, 'put', `${fa()}/${other}/opening-balance`).send({ amount: '10.00', date: day(1), reason: 'Count' }).expect(403);
    await call(accountant, 'post', `${fa()}/${other}/opening-balance/lock`).expect(403);
  });
});
