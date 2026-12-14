/**
 * Chart of accounts through the API: the default chart created with each company, adding and
 * changing accounts, the tree rules, and isolation between organisations and companies.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  GHANA_SME_TEMPLATE,
  SYSTEM_ACCOUNT_KEYS,
} from '../src/accounting/chart-of-accounts/ghana-sme.template.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { deleteTestData, ownerPrisma } from './support/db.js';

const run = randomBytes(4).toString('hex');
const suffix = `-${run}@ledgerflow.test`;
const password = 'a-long-test-password';

interface Account {
  token: string;
  userId: string;
  orgId: string;
  entityId: string;
}

interface LedgerAccount {
  id: string;
  code: string;
  type: string;
  normalBalance: string;
  parentId: string | null;
  isPostable: boolean;
  systemKey: string | null;
  isSystem: boolean;
  status: string;
  currency: string | null;
}

describe('Chart of accounts (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Account;
  let b: Account;
  let chart: LedgerAccount[];
  const byCode = (code: string) => chart.find((x) => x.code === code)!;

  async function register(name: string): Promise<Account> {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: `User ${name}`,
        email: `coa-${name}${suffix}`,
        password,
        organisationName: `Chart Test ${name} ${run}`,
      })
      .expect(201);
    return {
      token: res.body.accessToken,
      userId: res.body.userId,
      orgId: res.body.organisation.id,
      entityId: res.body.legalEntity.id,
    };
  }

  const as = (acc: Account, orgId = acc.orgId) => {
    const auth = (r: request.Test) =>
      r
        .set('Authorization', `Bearer ${acc.token}`)
        .set('X-Organisation-Id', orgId);
    return {
      get: (url: string) => auth(http.get(url)),
      post: (url: string) => auth(http.post(url)),
      patch: (url: string) => auth(http.patch(url)),
      delete: (url: string) => auth(http.delete(url)),
    };
  };
  const accountsUrl = (entityId: string) =>
    `/legal-entities/${entityId}/accounts`;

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
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  describe('default chart', () => {
    it('is created with the company at registration', async () => {
      const res = await as(a).get(accountsUrl(a.entityId)).expect(200);
      chart = res.body;
      expect(chart).toHaveLength(GHANA_SME_TEMPLATE.length);
      const codes = chart.map((x) => x.code);
      expect(codes).toEqual(codes.toSorted((x, y) => x.localeCompare(y)));
    });

    it('contains every system account once, marked as system', () => {
      const keyed = chart.filter((x) => x.systemKey);
      const byName = (x: string, y: string) => x.localeCompare(y);
      expect(keyed.map((x) => x.systemKey!).toSorted(byName)).toEqual(
        SYSTEM_ACCOUNT_KEYS.toSorted(byName),
      );
      expect(keyed.every((x) => x.isSystem)).toBe(true);
    });

    it('keeps the tree and the normal balances of the template', () => {
      const ids = new Map(chart.map((x) => [x.id, x]));
      for (const template of GHANA_SME_TEMPLATE) {
        const row = byCode(template.code);
        expect(row.isPostable, template.code).toBe(!template.header);
        expect(
          row.parentId ? ids.get(row.parentId)?.code : undefined,
          template.code,
        ).toBe(template.parent);
      }
      expect(byCode('1590').normalBalance).toBe('CREDIT'); // accumulated depreciation
      expect(byCode('6100').normalBalance).toBe('DEBIT');
      expect(byCode('2110').normalBalance).toBe('CREDIT');
    });
  });

  describe('isolation', () => {
    it("refuses another organisation's header", async () => {
      await as(b, a.orgId).get(accountsUrl(a.entityId)).expect(403);
    });

    it("hides another organisation's company inside your own organisation", async () => {
      await as(b).get(accountsUrl(a.entityId)).expect(404);
      await as(b)
        .patch(`${accountsUrl(a.entityId)}/${byCode('6100').id}`)
        .send({ name: 'Hacked' })
        .expect(404);
      await as(b)
        .patch(`${accountsUrl(b.entityId)}/${byCode('6100').id}`)
        .send({ name: 'Hacked' })
        .expect(404);
    });
  });

  describe('adding accounts', () => {
    let bankAccountId: string;

    it('adds a postable account under a header, inheriting its type', async () => {
      const res = await as(a)
        .post(accountsUrl(a.entityId))
        .send({
          code: '1121',
          name: 'GCB Business Account',
          parentId: byCode('1120').id,
          currency: 'ghs',
        })
        .expect(201);
      expect(res.body).toMatchObject({
        code: '1121',
        type: 'ASSET',
        normalBalance: 'DEBIT',
        isPostable: true,
        isSystem: false,
        currency: 'GHS',
      });
      bankAccountId = res.body.id;
    });

    it('rejects a duplicate code within the company', async () => {
      await as(a)
        .post(accountsUrl(a.entityId))
        .send({ code: '1121', name: 'Again', parentId: byCode('1120').id })
        .expect(409);
    });

    it('rejects a postable parent, a type mismatch and a missing type', async () => {
      const postable = await as(a)
        .post(accountsUrl(a.entityId))
        .send({ code: '1201', name: 'Under AR', parentId: byCode('1200').id })
        .expect(400);
      expect(postable.body.message).toMatch(/header/);

      const mismatch = await as(a)
        .post(accountsUrl(a.entityId))
        .send({
          code: '1122',
          name: 'Wrong type',
          type: 'EXPENSE',
          parentId: byCode('1120').id,
        })
        .expect(400);
      expect(mismatch.body.message).toMatch(/same type/);

      await as(a)
        .post(accountsUrl(a.entityId))
        .send({ code: '9000', name: 'No type' })
        .expect(400);
    });

    it("rejects a parent from another company's chart", async () => {
      const res = await as(a)
        .post(accountsUrl(a.entityId))
        .send({
          code: '1123',
          name: 'Foreign parent',
          parentId: '00000000-0000-4000-8000-000000000000',
        })
        .expect(400);
      expect(res.body.message).toMatch(/Parent account not found/);
    });

    it('moves an account to another header of the same type', async () => {
      const res = await as(a)
        .patch(`${accountsUrl(a.entityId)}/${bankAccountId}`)
        .send({ parentId: byCode('1110').id })
        .expect(200);
      expect(res.body.parentId).toBe(byCode('1110').id);
    });

    it('archives an account and hides it unless asked', async () => {
      await as(a)
        .patch(`${accountsUrl(a.entityId)}/${bankAccountId}`)
        .send({ status: 'ARCHIVED' })
        .expect(200);
      const active = await as(a).get(accountsUrl(a.entityId)).expect(200);
      expect(
        active.body.some((x: LedgerAccount) => x.id === bankAccountId),
      ).toBe(false);
      const all = await as(a)
        .get(`${accountsUrl(a.entityId)}?includeArchived=true`)
        .expect(200);
      expect(
        all.body.find((x: LedgerAccount) => x.id === bankAccountId)?.status,
      ).toBe('ARCHIVED');
    });

    it('deletes an unused account, but not a system account or a header with sub-accounts', async () => {
      const created = await as(a)
        .post(accountsUrl(a.entityId))
        .send({ code: '1129', name: 'Opened by mistake', parentId: byCode('1120').id })
        .expect(201);
      await as(a).delete(`${accountsUrl(a.entityId)}/${created.body.id}`).expect(204);
      const all = await as(a)
        .get(`${accountsUrl(a.entityId)}?includeArchived=true`)
        .expect(200);
      expect(all.body.some((x: LedgerAccount) => x.id === created.body.id)).toBe(false);

      const system = await as(a)
        .delete(`${accountsUrl(a.entityId)}/${byCode('1200').id}`)
        .expect(400);
      expect(system.body.message).toMatch(/used by LedgerFlow/);
      const header = await as(a)
        .delete(`${accountsUrl(a.entityId)}/${byCode('6000').id}`)
        .expect(400);
      expect(header.body.message).toMatch(/sub-accounts/);
    });
  });

  describe('protecting the tree', () => {
    it('will not archive a system account or a header with active sub-accounts', async () => {
      const system = await as(a)
        .patch(`${accountsUrl(a.entityId)}/${byCode('1200').id}`)
        .send({ status: 'ARCHIVED' })
        .expect(400);
      expect(system.body.message).toMatch(/used by LedgerFlow/);
      await as(a)
        .patch(`${accountsUrl(a.entityId)}/${byCode('6000').id}`)
        .send({ status: 'ARCHIVED' })
        .expect(400);
    });

    it('will not place an account under its own sub-account', async () => {
      const res = await as(a)
        .patch(`${accountsUrl(a.entityId)}/${byCode('1100').id}`)
        .send({ parentId: byCode('1120').id })
        .expect(400);
      expect(res.body.message).toMatch(/own sub-accounts/);
    });

    it('will not turn a header with sub-accounts into a postable account', async () => {
      const header = await as(a)
        .post(accountsUrl(a.entityId))
        .send({
          code: '1150',
          name: 'Other Current Assets',
          parentId: byCode('1100').id,
          isHeader: true,
        })
        .expect(201);
      await as(a)
        .post(accountsUrl(a.entityId))
        .send({ code: '1151', name: 'Deposits', parentId: header.body.id })
        .expect(201);
      await as(a)
        .patch(`${accountsUrl(a.entityId)}/${header.body.id}`)
        .send({ isHeader: false })
        .expect(400);
    });

    it('is enforced by the database too, not only the API', async () => {
      const entityAccounts = await owner.ledgerAccount.findMany({
        where: { legalEntityId: a.entityId, code: { in: ['1200', '6100'] } },
      });
      const ar = entityAccounts.find((x) => x.code === '1200')!;
      const salaries = entityAccounts.find((x) => x.code === '6100')!;
      // Owner connection: no RLS, no API checks. Only the trigger stands in the way.
      await expect(
        owner.$executeRaw`
          INSERT INTO chart_of_accounts (organisation_id, legal_entity_id, code, name, type, normal_balance, parent_id)
          VALUES (${a.orgId}::uuid, ${a.entityId}::uuid, '1299', 'Under a postable account', 'ASSET', 'DEBIT', ${ar.id}::uuid)`,
      ).rejects.toThrow(/parent must be a header/);
      await expect(
        owner.$executeRaw`UPDATE chart_of_accounts SET parent_id = ${byCode('1000').id}::uuid WHERE id = ${salaries.id}::uuid`,
      ).rejects.toThrow(/same type/);
    });
  });

  describe('each company keeps its own chart', () => {
    it('gives a new company a fresh default chart that shares nothing with the first', async () => {
      const entity = await as(a)
        .post('/legal-entities')
        .send({ name: `Second Co ${run}` })
        .expect(201);
      const second = await as(a).get(accountsUrl(entity.body.id)).expect(200);
      expect(second.body).toHaveLength(GHANA_SME_TEMPLATE.length);
      const firstIds = new Set(chart.map((x) => x.id));
      expect(second.body.some((x: LedgerAccount) => firstIds.has(x.id))).toBe(
        false,
      );

      // Codes are unique per company, not per organisation.
      await as(a)
        .post(accountsUrl(entity.body.id))
        .send({
          code: '1121',
          name: 'Ecobank Operations',
          parentId: second.body.find((x: LedgerAccount) => x.code === '1120')
            .id,
        })
        .expect(201);
    });
  });

  describe('permissions', () => {
    let viewer: Account;

    beforeAll(async () => {
      viewer = await register('viewer');
      const role = await owner.role.findFirstOrThrow({
        where: { organisationId: a.orgId, key: 'viewer' },
      });
      const membership = await owner.membership.create({
        data: {
          organisationId: a.orgId,
          userId: viewer.userId,
          status: 'ACTIVE',
          allEntities: true,
        },
      });
      await owner.membershipRole.create({
        data: {
          organisationId: a.orgId,
          membershipId: membership.id,
          roleId: role.id,
        },
      });
    });

    it('lets a viewer read the chart but not change it', async () => {
      await as(viewer, a.orgId).get(accountsUrl(a.entityId)).expect(200);
      const res = await as(viewer, a.orgId)
        .post(accountsUrl(a.entityId))
        .send({ code: '6991', name: 'Nope', parentId: byCode('6000').id })
        .expect(403);
      expect(res.body.message).toMatch(/accounting\.manage/);
    });
  });
});
