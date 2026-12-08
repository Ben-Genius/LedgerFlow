/**
 * Team & roles: invite links for new and existing accounts, one-time and expiring tokens,
 * no handing out access you do not hold, company-limited access, suspension, and isolation.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { deleteTestData, ownerPrisma } from './support/db.js';

const run = randomBytes(4).toString('hex');
const suffix = `-${run}@ledgerflow.test`;
const mail = (name: string) => `tm-${name}${suffix}`;
const PASSWORD = 'a-long-test-password';

interface Session {
  token: string;
  orgId: string;
}

describe('Team & roles (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Session & { entityId: string };
  let b: Session & { entityId: string };
  let roleIds: Record<string, string>;

  const call = (s: Session, method: 'get' | 'post' | 'patch' | 'delete', url: string) =>
    http[method](url).set('Authorization', `Bearer ${s.token}`).set('X-Organisation-Id', s.orgId);

  async function register(name: string) {
    const res = await http
      .post('/auth/register')
      .send({ fullName: `User ${name}`, email: mail(name), password: PASSWORD, organisationName: `Team ${name} ${run}` })
      .expect(201);
    return { token: res.body.accessToken as string, orgId: res.body.organisation.id as string, entityId: res.body.legalEntity.id as string };
  }

  async function invite(by: Session, body: Record<string, unknown>) {
    const res = await call(by, 'post', '/team/invitations').send(body).expect(201);
    return res.body as { token: string; invitation: { id: string } };
  }

  async function accept(token: string, body: Record<string, unknown>, status = 200) {
    return http.post('/auth/invitations/accept').send({ token, ...body }).expect(status);
  }

  beforeAll(async () => {
    // This suite accepts more invitations a minute than the sign-in rate limit allows.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    owner = ownerPrisma();
    a = await register('a');
    b = await register('b');
    const roles = await call(a, 'get', '/team/roles').expect(200);
    roleIds = Object.fromEntries(roles.body.roles.map((r: { key: string; id: string }) => [r.key, r.id]));
  });

  afterAll(async () => {
    await deleteTestData(owner, suffix);
    await owner.$disconnect();
    await app.close();
  });

  it('lists the six system roles in order, with grouped permissions', async () => {
    const res = await call(a, 'get', '/team/roles').expect(200);
    expect(res.body.roles.map((r: { key: string }) => r.key)).toEqual(['owner', 'admin', 'accountant', 'approver', 'data_entry', 'viewer']);
    expect(res.body.roles[0]).toMatchObject({ memberCount: 1, assignable: true });
    expect(res.body.groups.length).toBeGreaterThan(3);
  });

  it('invites a new person, who sets a password and joins with the role', async () => {
    const { token } = await invite(a, { email: mail('acc').toUpperCase(), fullName: 'Ama Accountant', roleId: roleIds.accountant });

    const preview = await http.post('/auth/invitations/preview').send({ token }).expect(200);
    expect(preview.body).toMatchObject({ email: mail('acc'), roleName: 'Accountant', state: 'open', accountExists: false });

    await accept(token, { password: 'short' }, 400);
    const joined = await accept(token, { password: PASSWORD, fullName: 'Ama Accountant' });
    expect(joined.body.organisationId).toBe(a.orgId);
    expect(joined.headers['set-cookie']?.[0]).toContain('lf_refresh=');

    const acc = { token: joined.body.accessToken, orgId: a.orgId };
    const me = await http.get('/auth/me').set('Authorization', `Bearer ${acc.token}`).expect(200);
    expect(me.body.organisations[0].roles).toEqual([{ key: 'accountant', name: 'Accountant' }]);

    // Accountants can see the team but not invite.
    await call(acc, 'get', '/team/members').expect(200);
    await call(acc, 'post', '/team/invitations').send({ email: mail('x'), roleId: roleIds.viewer }).expect(403);

    // The link works once.
    const again = await accept(token, { password: PASSWORD }, 400);
    expect(again.body.message).toMatch(/already been used/);
  });

  it('lets an existing account join a second organisation with its own password, limited to one company', async () => {
    const { token } = await invite(a, { email: mail('b'), roleId: roleIds.viewer, allEntities: false, legalEntityIds: [a.entityId] });
    const preview = await http.post('/auth/invitations/preview').send({ token }).expect(200);
    expect(preview.body.accountExists).toBe(true);

    await accept(token, { password: 'wrong-password-123' }, 401);
    await accept(token, { password: PASSWORD });

    const me = await http.get('/auth/me').set('Authorization', `Bearer ${b.token}`).expect(200);
    const joined = me.body.organisations.find((o: { id: string }) => o.id === a.orgId);
    expect(joined.roles[0].key).toBe('viewer');
    expect(joined.legalEntities.map((e: { id: string }) => e.id)).toEqual([a.entityId]);

    const members = await call(a, 'get', '/team/members').expect(200);
    const row = members.body.find((m: { email: string }) => m.email === mail('b'));
    expect(row).toMatchObject({ allEntities: false, role: { key: 'viewer' }, status: 'ACTIVE' });
  });

  it('refuses invites to someone already in the organisation', async () => {
    await call(a, 'post', '/team/invitations').send({ email: mail('b'), roleId: roleIds.viewer }).expect(409);
  });

  it('does not let anyone hand out more access than they hold', async () => {
    const { token } = await invite(a, { email: mail('admin'), fullName: 'Ade Admin', roleId: roleIds.admin });
    const res = await accept(token, { password: PASSWORD });
    const admin = { token: res.body.accessToken, orgId: a.orgId };

    const roles = await call(admin, 'get', '/team/roles').expect(200);
    expect(roles.body.roles.find((r: { key: string }) => r.key === 'owner').assignable).toBe(false);

    await call(admin, 'post', '/team/invitations').send({ email: mail('o2'), roleId: roleIds.owner }).expect(403);
    await invite(admin, { email: mail('v2'), roleId: roleIds.viewer });

    const members = await call(admin, 'get', '/team/members').expect(200);
    const ownerRow = members.body.find((m: { role: { key: string } }) => m.role.key === 'owner');
    const adminRow = members.body.find((m: { isYou: boolean }) => m.isYou);
    await call(admin, 'patch', `/team/members/${ownerRow.id}`).send({ roleId: roleIds.viewer }).expect(403);
    await call(admin, 'patch', `/team/members/${adminRow.id}`).send({ status: 'SUSPENDED' }).expect(400);
  });

  it('cancelled, renewed and expired links stop working', async () => {
    const cancelled = await invite(a, { email: mail('c'), roleId: roleIds.viewer });
    await call(a, 'delete', `/team/invitations/${cancelled.invitation.id}`).expect(204);
    expect((await accept(cancelled.token, { password: PASSWORD, fullName: 'C C' }, 400)).body.message).toMatch(/cancelled/);

    const first = await invite(a, { email: mail('d'), roleId: roleIds.viewer });
    const renewed = (await call(a, 'post', `/team/invitations/${first.invitation.id}/renew`).expect(201)).body;
    await accept(first.token, { password: PASSWORD, fullName: 'D D' }, 404);
    await accept(renewed.token, { password: PASSWORD, fullName: 'D D' });

    const late = await invite(a, { email: mail('e'), roleId: roleIds.viewer });
    await owner.invitation.update({ where: { id: late.invitation.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await accept(late.token, { password: PASSWORD, fullName: 'E E' }, 400)).body.message).toMatch(/expired/);
    expect(await owner.user.count({ where: { email: mail('e') } })).toBe(0);
  });

  it('suspending a member shuts them out of that organisation at once', async () => {
    const { token } = await invite(a, { email: mail('s'), fullName: 'Sam Suspended', roleId: roleIds.accountant });
    const res = await accept(token, { password: PASSWORD });
    const sam = { token: res.body.accessToken, orgId: a.orgId };
    await call(sam, 'get', '/team/members').expect(200);

    const members = await call(a, 'get', '/team/members').expect(200);
    const row = members.body.find((m: { email: string }) => m.email === mail('s'));
    await call(a, 'patch', `/team/members/${row.id}`).send({ status: 'SUSPENDED' }).expect(204);
    await call(sam, 'get', '/team/members').expect(403);

    await call(a, 'patch', `/team/members/${row.id}`).send({ status: 'ACTIVE' }).expect(204);
    await call(sam, 'get', '/team/members').expect(200);
  });

  it('gives data entry staff drafts only: no posting, reports or team', async () => {
    const { token } = await invite(a, { email: mail('clerk'), fullName: 'Cleo Clerk', roleId: roleIds.data_entry });
    const res = await accept(token, { password: PASSWORD });
    const clerk = { token: res.body.accessToken, orgId: a.orgId };
    const entity = `/legal-entities/${a.entityId}`;

    await call(clerk, 'get', `${entity}/transactions`).expect(200);
    await call(clerk, 'get', `${entity}/accounts`).expect(200);
    await call(clerk, 'post', `${entity}/transactions/${a.entityId}/post`).expect(403);
    await call(clerk, 'get', `${entity}/reports/trial-balance`).expect(403);
    await call(clerk, 'get', '/team/members').expect(403);

    // Draft invoices yes (the guard lets it through to validation), issuing no.
    await call(clerk, 'post', `${entity}/invoices`).send({}).expect(400);
    await call(clerk, 'post', `${entity}/invoices/${a.entityId}/issue`).expect(403);
    const issueNow = {
      contactId: a.entityId,
      issueDate: '2026-12-08',
      lines: [{ description: 'Cement', accountId: a.entityId, unitPrice: '10.00' }],
      issue: true,
    };
    await call(clerk, 'post', `${entity}/invoices`).send(issueNow).expect(403);
    await call(clerk, 'post', `${entity}/bills/${a.entityId}/payments`).send({}).expect(403);
  });

  describe('custom roles', () => {
    it('creates a role with what its permissions need, and enforces it at once', async () => {
      const created = await call(a, 'post', '/team/roles')
        .send({ name: 'Sales clerk', description: 'Drafts invoices', permissions: ['receivables.manage'] })
        .expect(201);
      const roles = (await call(a, 'get', '/team/roles').expect(200)).body;
      const role = roles.roles.find((r: { id: string }) => r.id === created.body.id);
      expect(role).toMatchObject({ isSystem: false, editable: true, assignable: true });
      expect(role.permissions).toEqual(['accounting.view', 'receivables.manage', 'receivables.view']);
      expect(roles.requires['receivables.issue']).toEqual(['receivables.manage']);

      await call(a, 'post', '/team/roles').send({ name: 'sales CLERK', permissions: ['reports.view'] }).expect(409);
      await call(a, 'post', '/team/roles').send({ name: 'Nothing', permissions: [] }).expect(400);
      await call(a, 'post', '/team/roles').send({ name: 'Typo', permissions: ['reports.vew'] }).expect(400);

      const { token } = await invite(a, { email: mail('sc'), fullName: 'Sally Sales', roleId: created.body.id });
      const sally = { token: (await accept(token, { password: PASSWORD })).body.accessToken, orgId: a.orgId };
      const entity = `/legal-entities/${a.entityId}`;
      await call(sally, 'get', `${entity}/invoices`).expect(200);
      await call(sally, 'get', `${entity}/reports/trial-balance`).expect(403);

      // Widening the role takes effect on her next request; a role in use cannot be deleted.
      await call(a, 'patch', `/team/roles/${created.body.id}`)
        .send({ name: 'Sales clerk', permissions: ['receivables.manage', 'reports.view'] })
        .expect(204);
      await call(sally, 'get', `${entity}/reports/trial-balance`).expect(200);
      expect((await call(a, 'delete', `/team/roles/${created.body.id}`).expect(409)).body.message).toMatch(/1 member/);
    });

    it('keeps built-in roles fixed and unused roles removable', async () => {
      await call(a, 'patch', `/team/roles/${roleIds.viewer}`).send({ name: 'Viewer', permissions: ['reports.view'] }).expect(400);
      await call(a, 'delete', `/team/roles/${roleIds.viewer}`).expect(400);

      const spare = await call(a, 'post', '/team/roles').send({ name: 'Spare', permissions: ['reports.view'] }).expect(201);
      await call(a, 'delete', `/team/roles/${spare.body.id}`).expect(204);
      await call(a, 'delete', `/team/roles/${spare.body.id}`).expect(404);
    });

    it('does not let anyone grant or change access beyond their own, or edit their own role', async () => {
      const { token } = await invite(a, { email: mail('admin2'), fullName: 'Adwoa Admin', roleId: roleIds.admin });
      const admin = { token: (await accept(token, { password: PASSWORD })).body.accessToken, orgId: a.orgId };

      // Administrators lack organisation.manage, so cannot put it in a role.
      await call(admin, 'post', '/team/roles').send({ name: 'Too much', permissions: ['organisation.manage'] }).expect(403);
      const ownerish = await call(a, 'post', '/team/roles').send({ name: 'Org editor', permissions: ['organisation.manage'] }).expect(201);
      await call(admin, 'patch', `/team/roles/${ownerish.body.id}`).send({ name: 'Org editor', permissions: ['reports.view'] }).expect(403);
      await call(admin, 'delete', `/team/roles/${ownerish.body.id}`).expect(403);

      // Nobody edits the role they hold.
      const own = await call(a, 'post', '/team/roles').send({ name: 'Team lead', permissions: ['roles.manage', 'reports.view'] }).expect(201);
      const lead = await invite(a, { email: mail('lead'), fullName: 'Lee Lead', roleId: own.body.id });
      const leader = { token: (await accept(lead.token, { password: PASSWORD })).body.accessToken, orgId: a.orgId };
      const seen = (await call(leader, 'get', '/team/roles').expect(200)).body.roles;
      expect(seen.find((r: { id: string }) => r.id === own.body.id).editable).toBe(false);
      await call(leader, 'patch', `/team/roles/${own.body.id}`).send({ name: 'Team lead', permissions: ['roles.manage'] }).expect(403);

      // A viewer (b, in a's organisation) has no roles.manage at all.
      await call(b, 'post', '/team/roles').send({ name: 'Other org', permissions: ['reports.view'] }).expect(201);
      await call({ token: b.token, orgId: a.orgId }, 'post', '/team/roles').send({ name: 'Sneaky', permissions: ['reports.view'] }).expect(403);
    });
  });

  it('keeps each organisation’s team private', async () => {
    const pending = await invite(a, { email: mail('private'), roleId: roleIds.viewer });
    const bInvites = await call(b, 'get', '/team/invitations').expect(200);
    expect(bInvites.body.map((i: { email: string }) => i.email)).not.toContain(mail('private'));
    await call(b, 'delete', `/team/invitations/${pending.invitation.id}`).expect(404);

    // b is a viewer in a's organisation: can look, cannot manage.
    await call({ token: b.token, orgId: a.orgId }, 'delete', `/team/invitations/${pending.invitation.id}`).expect(403);
  });
});
