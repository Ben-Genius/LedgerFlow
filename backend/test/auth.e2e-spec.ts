/**
 * End-to-end test of registration, onboarding and sessions against a real database.
 * The API runs as the restricted role (DATABASE_URL). Checks and clean-up use the owner role
 * (DIRECT_URL), because RLS hides tenant rows from anything without a tenant context.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PERMISSIONS, SYSTEM_ROLES } from '../src/auth/permissions.catalog.js';
import { configureApp } from '../src/configure-app.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { deleteTestData, ownerPrisma } from './support/db.js';

const run = randomBytes(4).toString('hex');
const email = `e2e-${run}@ledgerflow.test`;
const password = 'a-long-test-password';

function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('lf_refresh='));
  if (!cookie) throw new Error('No refresh cookie set');
  return cookie;
}
const cookiePair = (setCookie: string) => setCookie.split(';')[0];

describe('Auth and onboarding (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;
  let userId: string | undefined;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = ownerPrisma();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    if (prisma) {
      await deleteTestData(prisma, `-${run}@ledgerflow.test`);
      await prisma.$disconnect();
    }
    await app?.close();
  });

  it('serves public routes and protects the rest', async () => {
    await http.get('/').expect(200);
    await http.get('/auth/me').expect(401);
    await http
      .get('/auth/me')
      .set('Authorization', 'Bearer not-a-token')
      .expect(401);
  });

  it('rejects an invalid registration with readable messages', async () => {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: 'A',
        email: 'nope',
        password: 'short',
        organisationName: '',
      })
      .expect(400);
    const text = JSON.stringify(res.body);
    expect(text).toContain('valid email');
    expect(text).toContain('at least 10 characters');
  });

  let accessToken: string;

  it('registers a user with a ready-to-use organisation', async () => {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: '  Ama Mensah ',
        email: `  E2E-${run}@LedgerFlow.test `,
        password,
        organisationName: 'Mensah Engineering Group',
        companyName: 'Mensah Engineering Ltd',
      })
      .expect(201);

    expect(res.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    expect(res.body).not.toHaveProperty('refreshToken');
    expect(res.body.organisation.slug).toMatch(/^mensah-engineering-group/);
    expect(res.body.legalEntity.name).toBe('Mensah Engineering Ltd');

    const cookie = refreshCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/auth/);
    expect(cookie).toMatch(/SameSite=Lax/i);

    accessToken = res.body.accessToken;
    userId = res.body.userId;

    // What PRD §3.1 says registration must create, checked in the database.
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.email).toBe(email);
    expect(user.fullName).toBe('Ama Mensah');
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);

    const orgId = res.body.organisation.id;
    const entities = await prisma.legalEntity.findMany({
      where: { organisationId: orgId },
    });
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      isDefault: true,
      baseCurrency: 'GHS',
      countryCode: 'GH',
    });

    const roles = await prisma.role.findMany({
      where: { organisationId: orgId },
      include: { _count: { select: { permissions: true } } },
    });
    expect(roles.map((r) => r.key).sort()).toEqual(
      SYSTEM_ROLES.map((r) => r.key).sort(),
    );
    const owner = roles.find((r) => r.key === 'owner');
    expect(owner?._count.permissions).toBe(Object.keys(PERMISSIONS).length);

    const membership = await prisma.membership.findFirstOrThrow({
      where: { organisationId: orgId, userId },
      include: { roles: { include: { role: true } } },
    });
    expect(membership).toMatchObject({ status: 'ACTIVE', allEntities: true });
    expect(membership.roles.map((r) => r.role.key)).toEqual(['owner']);
  });

  it('refuses a second account with the same email, whatever its capitals', async () => {
    await http
      .post('/auth/register')
      .send({
        fullName: 'Someone Else',
        email: email.toUpperCase(),
        password,
        organisationName: 'Other',
      })
      .expect(409);
  });

  it('returns the user, their organisations, companies and permissions', async () => {
    const res = await http
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(res.body.user).toMatchObject({
      email,
      fullName: 'Ama Mensah',
      emailVerified: false,
    });
    expect(res.body.organisations).toHaveLength(1);
    const [org] = res.body.organisations;
    expect(org.roles).toEqual([{ key: 'owner', name: 'Owner' }]);
    expect(org.permissions).toContain('organisation.manage');
    expect(org.legalEntities).toEqual([
      expect.objectContaining({
        name: 'Mensah Engineering Ltd',
        isDefault: true,
      }),
    ]);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await http
      .post('/auth/login')
      .send({ email, password: 'wrong-password!!' })
      .expect(401);
    const unknown = await http
      .post('/auth/login')
      .send({ email: `nobody-${run}@ledgerflow.test`, password })
      .expect(401);
    expect(wrong.body.message).toBe('Invalid email or password');
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it('rotates refresh tokens and signs everything out when an old one is reused', async () => {
    const login = await http
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    const firstCookie = cookiePair(refreshCookie(login));
    const loginToken = login.body.accessToken as string;

    const refreshed = await http
      .post('/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(200);
    const secondCookie = cookiePair(refreshCookie(refreshed));
    expect(secondCookie).not.toBe(firstCookie);
    await http
      .get('/auth/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(200);

    // The first cookie was already swapped: treat it as stolen.
    await http.post('/auth/refresh').set('Cookie', firstCookie).expect(401);

    // Every session of the user is now closed, including the newest one.
    await http.post('/auth/refresh').set('Cookie', secondCookie).expect(401);
    await http
      .get('/auth/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(401);
    await http
      .get('/auth/me')
      .set('Authorization', `Bearer ${loginToken}`)
      .expect(401);
    await http
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);
  });

  it('signs out immediately on logout', async () => {
    const login = await http
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    const cookie = cookiePair(refreshCookie(login));
    const token = login.body.accessToken as string;

    await http
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const out = await http
      .post('/auth/logout')
      .set('Cookie', cookie)
      .expect(204);
    expect(refreshCookie(out)).toMatch(/lf_refresh=;/);

    await http
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    await http.post('/auth/refresh').set('Cookie', cookie).expect(401);
  });
});
