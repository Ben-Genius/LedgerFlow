/**
 * Organisation context, permissions and legal entities through the API, with two separate
 * organisations. The API runs as the restricted database role.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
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
  defaultEntityId: string;
}

describe('Organisation context and legal entities (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Account;
  let b: Account;

  async function register(
    name: string,
    organisationName: string,
  ): Promise<Account> {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: `User ${name}`,
        email: `le-${name}${suffix}`,
        password,
        organisationName,
      })
      .expect(201);
    return {
      token: res.body.accessToken,
      userId: res.body.userId,
      orgId: res.body.organisation.id,
      defaultEntityId: res.body.legalEntity.id,
    };
  }

  const as = (acc: Account, orgId = acc.orgId) => ({
    get: (url: string) =>
      http
        .get(url)
        .set('Authorization', `Bearer ${acc.token}`)
        .set('X-Organisation-Id', orgId),
    post: (url: string) =>
      http
        .post(url)
        .set('Authorization', `Bearer ${acc.token}`)
        .set('X-Organisation-Id', orgId),
    patch: (url: string) =>
      http
        .patch(url)
        .set('Authorization', `Bearer ${acc.token}`)
        .set('X-Organisation-Id', orgId),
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
    a = await register('a', 'Asante Builders');
    b = await register('b', 'Boateng Logistics');
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  it('asks for an organisation when the header is missing', async () => {
    const res = await http
      .get('/legal-entities')
      .set('Authorization', `Bearer ${a.token}`)
      .expect(400);
    expect(res.body.message).toMatch(/x-organisation-id/);
  });

  it("refuses another organisation's id, an unknown id and junk with the same answer", async () => {
    const other = await as(a, b.orgId).get('/legal-entities').expect(403);
    const unknown = await as(a, randomUUID())
      .get('/legal-entities')
      .expect(403);
    const junk = await as(a, 'not-a-uuid').get('/legal-entities').expect(403);
    expect(unknown.body.message).toBe(other.body.message);
    expect(junk.body.message).toBe(other.body.message);
  });

  it('lists the companies of the chosen organisation', async () => {
    const res = await as(a).get('/legal-entities').expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      id: a.defaultEntityId,
      isDefault: true,
      baseCurrency: 'GHS',
    });
  });

  let entityId: string;

  it('creates a company with the organisation defaults', async () => {
    const res = await as(a)
      .post('/legal-entities')
      .send({
        name: 'Asante Energy Ltd',
        taxId: 'C0012345678',
        countryCode: 'gh',
      })
      .expect(201);
    expect(res.body).toMatchObject({
      name: 'Asante Energy Ltd',
      taxId: 'C0012345678',
      countryCode: 'GH',
      baseCurrency: 'GHS',
      fiscalYearStartMonth: 1,
      isDefault: false,
      status: 'ACTIVE',
    });
    entityId = res.body.id;
  });

  it('rejects a duplicate name and invalid input', async () => {
    await as(a)
      .post('/legal-entities')
      .send({ name: 'Asante Energy Ltd' })
      .expect(409);
    const bad = await as(a)
      .post('/legal-entities')
      .send({ name: 'X', baseCurrency: 'cedi', fiscalYearStartMonth: 13 })
      .expect(400);
    expect(JSON.stringify(bad.body)).toMatch(/three-letter currency/);
  });

  it("never shows or changes one organisation's companies from another", async () => {
    const list = await as(b).get('/legal-entities').expect(200);
    expect(list.body.map((e: { id: string }) => e.id)).toEqual([
      b.defaultEntityId,
    ]);

    await as(b)
      .patch(`/legal-entities/${entityId}`)
      .send({ name: 'Taken' })
      .expect(404);
    const check = await owner.legalEntity.findUniqueOrThrow({
      where: { id: entityId },
    });
    expect(check.name).toBe('Asante Energy Ltd');
  });

  it('updates a company but will not deactivate the default one', async () => {
    const res = await as(a)
      .patch(`/legal-entities/${entityId}`)
      .send({ name: 'Asante Energy Limited', fiscalYearStartMonth: 7 })
      .expect(200);
    expect(res.body).toMatchObject({
      name: 'Asante Energy Limited',
      fiscalYearStartMonth: 7,
    });

    await as(a)
      .patch(`/legal-entities/${a.defaultEntityId}`)
      .send({ status: 'INACTIVE' })
      .expect(400);
    await as(a)
      .patch(`/legal-entities/${entityId}`)
      .send({ baseCurrency: 'USD' })
      .expect(400);
  });

  describe('a viewer limited to one company', () => {
    let viewer: Account;

    beforeAll(async () => {
      viewer = await register('viewer', 'Viewer Home Org');
      // Add the viewer to organisation A with the Viewer role and access to one company only.
      const viewerRole = await owner.role.findFirstOrThrow({
        where: { organisationId: a.orgId, key: 'viewer' },
      });
      const membership = await owner.membership.create({
        data: {
          organisationId: a.orgId,
          userId: viewer.userId,
          status: 'ACTIVE',
          allEntities: false,
        },
      });
      await owner.membershipRole.create({
        data: {
          organisationId: a.orgId,
          membershipId: membership.id,
          roleId: viewerRole.id,
        },
      });
      await owner.entityAccess.create({
        data: {
          organisationId: a.orgId,
          membershipId: membership.id,
          legalEntityId: entityId,
        },
      });
    });

    it('sees only the company granted to them', async () => {
      const res = await as(viewer, a.orgId).get('/legal-entities').expect(200);
      expect(res.body.map((e: { id: string }) => e.id)).toEqual([entityId]);
    });

    it('cannot create or change companies without entities.manage', async () => {
      const res = await as(viewer, a.orgId)
        .post('/legal-entities')
        .send({ name: 'Nope Ltd' })
        .expect(403);
      expect(res.body.message).toMatch(/entities\.manage/);
      await as(viewer, a.orgId)
        .patch(`/legal-entities/${entityId}`)
        .send({ name: 'Nope' })
        .expect(403);
    });

    it('sees both organisations in /auth/me', async () => {
      const res = await http
        .get('/auth/me')
        .set('Authorization', `Bearer ${viewer.token}`)
        .expect(200);
      const orgs = res.body.organisations as {
        id: string;
        legalEntities: { id: string }[];
      }[];
      expect(orgs.map((o) => o.id).sort()).toEqual(
        [a.orgId, viewer.orgId].sort(),
      );
      expect(
        orgs.find((o) => o.id === a.orgId)?.legalEntities.map((e) => e.id),
      ).toEqual([entityId]);
    });
  });
});
