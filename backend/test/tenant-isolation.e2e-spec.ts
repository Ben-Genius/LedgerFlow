/**
 * Row-Level Security, tested directly in SQL as the restricted application role (PRD §21).
 * Fixtures are created with the owner role; every assertion runs as ledgerflow_app over the
 * same pooled connection the API uses.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { appUrl, ownerUrl } from './support/db.js';

const run = randomBytes(4).toString('hex');

/** Tables that are not tenant data and deliberately have no RLS. */
const GLOBAL_TABLES = ['users', 'user_sessions', 'permissions'];

const ids = {
  orgA: randomUUID(),
  orgB: randomUUID(),
  userA: randomUUID(), // active member of A, all entities
  userB: randomUUID(), // active member of B
  userC: randomUUID(), // active member of A, entity A2 only
  userS: randomUUID(), // suspended member of A
  entityA1: randomUUID(),
  entityA2: randomUUID(),
  entityB1: randomUUID(),
  roleA: randomUUID(),
  roleB: randomUUID(),
  membershipC: randomUUID(),
  accountA1: randomUUID(),
  accountA2: randomUUID(),
  accountB1: randomUUID(),
};

describe('Tenant isolation (RLS, as ledgerflow_app)', () => {
  let owner: pg.Client;
  let app: pg.Client;

  /** Runs `fn` in a transaction with the given RLS context, then rolls back. */
  async function as<T>(
    userId: string | null,
    organisationId: string | null,
    fn: (q: pg.Client['query']) => Promise<T>,
  ): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query(
        "SELECT set_config('app.user_id', $1, true), set_config('app.organisation_id', $2, true)",
        [userId ?? '', organisationId ?? ''],
      );
      return await fn(app.query.bind(app) as pg.Client['query']);
    } finally {
      await app.query('ROLLBACK');
    }
  }

  const count = async (q: pg.Client['query'], table: string) =>
    (
      (await q(`SELECT count(*)::int AS n FROM ${table}`)) as pg.QueryResult<{
        n: number;
      }>
    ).rows[0].n;

  beforeAll(async () => {
    owner = new pg.Client({ connectionString: ownerUrl() });
    app = new pg.Client({ connectionString: appUrl() });
    await Promise.all([owner.connect(), app.connect()]);

    const q = (sql: string, params: unknown[]) => owner.query(sql, params);
    for (const [id, name] of [
      [ids.userA, 'a'],
      [ids.userB, 'b'],
      [ids.userC, 'c'],
      [ids.userS, 's'],
    ]) {
      await q('INSERT INTO users (id, email, full_name) VALUES ($1, $2, $3)', [
        id,
        `rls-${name}-${run}@ledgerflow.test`,
        `RLS ${name}`,
      ]);
    }
    await q(
      'INSERT INTO organisations (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6)',
      [
        ids.orgA,
        'RLS Org A',
        `rls-a-${run}`,
        ids.orgB,
        'RLS Org B',
        `rls-b-${run}`,
      ],
    );
    await q(
      `INSERT INTO legal_entities (id, organisation_id, name, is_default) VALUES
         ($1, $4, 'A One', true), ($2, $4, 'A Two', false), ($3, $5, 'B One', true)`,
      [ids.entityA1, ids.entityA2, ids.entityB1, ids.orgA, ids.orgB],
    );
    await q(
      `INSERT INTO memberships (id, organisation_id, user_id, status, all_entities) VALUES
         (gen_random_uuid(), $1, $3, 'ACTIVE', true),
         (gen_random_uuid(), $2, $4, 'ACTIVE', true),
         ($7, $1, $5, 'ACTIVE', false),
         (gen_random_uuid(), $1, $6, 'SUSPENDED', true)`,
      [
        ids.orgA,
        ids.orgB,
        ids.userA,
        ids.userB,
        ids.userC,
        ids.userS,
        ids.membershipC,
      ],
    );
    await q(
      'INSERT INTO entity_access (organisation_id, membership_id, legal_entity_id) VALUES ($1, $2, $3)',
      [ids.orgA, ids.membershipC, ids.entityA2],
    );
    await q(
      `INSERT INTO roles (id, organisation_id, key, name) VALUES ($1, $3, 'r', 'Role A'), ($2, $4, 'r', 'Role B')`,
      [ids.roleA, ids.roleB, ids.orgA, ids.orgB],
    );
    await q(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT r, (SELECT id FROM permissions ORDER BY key LIMIT 1) FROM unnest($1::uuid[]) AS r`,
      [[ids.roleA, ids.roleB]],
    );
    await q(
      `INSERT INTO chart_of_accounts (id, organisation_id, legal_entity_id, code, name, type, normal_balance) VALUES
         ($1, $4, $6, '1000', 'A1 Cash', 'ASSET', 'DEBIT'),
         ($2, $4, $7, '1000', 'A2 Cash', 'ASSET', 'DEBIT'),
         ($3, $5, $8, '1000', 'B1 Cash', 'ASSET', 'DEBIT')`,
      [
        ids.accountA1,
        ids.accountA2,
        ids.accountB1,
        ids.orgA,
        ids.orgB,
        ids.entityA1,
        ids.entityA2,
        ids.entityB1,
      ],
    );
  });

  afterAll(async () => {
    if (owner) {
      const orgs = [ids.orgA, ids.orgB];
      await owner.query('BEGIN');
      await owner.query("SET LOCAL ledgerflow.maintenance = 'on'");
      await owner.query(
        'DELETE FROM chart_of_accounts WHERE organisation_id = ANY($1)',
        [orgs],
      );
      await owner.query(
        'DELETE FROM memberships WHERE organisation_id = ANY($1)',
        [orgs],
      );
      await owner.query('DELETE FROM roles WHERE organisation_id = ANY($1)', [
        orgs,
      ]);
      await owner.query(
        'DELETE FROM legal_entities WHERE organisation_id = ANY($1)',
        [orgs],
      );
      await owner.query('DELETE FROM organisations WHERE id = ANY($1)', [orgs]);
      await owner.query('DELETE FROM users WHERE email LIKE $1', [
        `%-${run}@ledgerflow.test`,
      ]);
      await owner.query(
        'DELETE FROM audit_logs WHERE organisation_id = ANY($1)',
        [orgs],
      );
      await owner.query('COMMIT');
      await owner.end();
    }
    await app?.end();
  });

  describe('database setup', () => {
    it('connects the app as a role that cannot bypass RLS', async () => {
      const { rows } = await app.query(
        'SELECT current_user AS name, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = current_user',
      );
      expect(rows[0]).toEqual({
        name: 'ledgerflow_app',
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
      });
    });

    it('does not let the app role own any table (owners skip RLS)', async () => {
      const { rows } = await owner.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'ledgerflow_app'",
      );
      expect(rows).toEqual([]);
    });

    it('enables and forces RLS on every table the app can reach, except global ones', async () => {
      const { rows } = await owner.query<{
        table: string;
        rls: boolean;
        forced: boolean;
      }>(
        `SELECT c.relname AS table, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r'
           AND has_table_privilege('ledgerflow_app', c.oid, 'SELECT')`,
      );
      const unprotected = rows
        .filter((r) => !GLOBAL_TABLES.includes(r.table) && !(r.rls && r.forced))
        .map((r) => r.table);
      expect(unprotected).toEqual([]);
      // Sanity: the check really looked at the tenant tables.
      expect(rows.map((r) => r.table)).toEqual(
        expect.arrayContaining([
          'organisations',
          'legal_entities',
          'memberships',
          'roles',
        ]),
      );
    });

    it('gives the app no access to the migrations table', async () => {
      await expect(
        app.query('SELECT 1 FROM _prisma_migrations LIMIT 1'),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('reading', () => {
    it('shows nothing at all without a tenant context', async () => {
      await as(null, null, async (q) => {
        for (const t of [
          'organisations',
          'legal_entities',
          'memberships',
          'roles',
          'role_permissions',
          'entity_access',
          'membership_roles',
        ]) {
          expect(await count(q, t)).toBe(0);
        }
      });
    });

    it('shows a user only the organisations they belong to', async () => {
      await as(ids.userA, null, async (q) => {
        const { rows } = await q('SELECT id FROM organisations');
        expect(rows.map((r: { id: string }) => r.id)).toEqual([ids.orgA]);
        expect(
          await count(
            q,
            `legal_entities WHERE organisation_id = '${ids.orgB}'`,
          ),
        ).toBe(0);
      });
    });

    it('shows only the current organisation once one is chosen', async () => {
      await as(ids.userA, ids.orgA, async (q) => {
        expect(await count(q, 'legal_entities')).toBe(2);
        expect(
          await count(q, `legal_entities WHERE id = '${ids.entityB1}'`),
        ).toBe(0);
        expect(await count(q, `roles WHERE id = '${ids.roleB}'`)).toBe(0);
        expect(
          await count(q, `role_permissions WHERE role_id = '${ids.roleB}'`),
        ).toBe(0);
      });
    });

    it('shows nothing when the context names an organisation the user is not in', async () => {
      await as(ids.userA, ids.orgB, async (q) => {
        expect(await count(q, 'organisations')).toBe(0);
        expect(await count(q, 'legal_entities')).toBe(0);
        expect(await count(q, 'roles')).toBe(0);
      });
    });

    it('locks out suspended members', async () => {
      await as(ids.userS, ids.orgA, async (q) => {
        expect(await count(q, 'organisations')).toBe(0);
        expect(await count(q, 'legal_entities')).toBe(0);
      });
    });
  });

  describe('writing', () => {
    it('blocks inserting rows into another organisation', async () => {
      await expect(
        as(ids.userA, ids.orgA, (q) =>
          q(
            "INSERT INTO legal_entities (organisation_id, name) VALUES ($1, 'Sneaky')",
            [ids.orgB],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('blocks inserting into the current organisation for a non-member', async () => {
      await expect(
        as(ids.userB, ids.orgA, (q) =>
          q(
            "INSERT INTO legal_entities (organisation_id, name) VALUES ($1, 'Sneaky')",
            [ids.orgA],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it("cannot update or delete another organisation's rows", async () => {
      await as(ids.userA, ids.orgA, async (q) => {
        const upd = await q(
          "UPDATE legal_entities SET name = 'Hacked' WHERE id = $1",
          [ids.entityB1],
        );
        const del = await q('DELETE FROM legal_entities WHERE id = $1', [
          ids.entityB1,
        ]);
        expect(upd.rowCount).toBe(0);
        expect(del.rowCount).toBe(0);
      });
      const { rows } = await owner.query(
        'SELECT name FROM legal_entities WHERE id = $1',
        [ids.entityB1],
      );
      expect(rows[0].name).toBe('B One');
    });

    it('cannot move a row into another organisation', async () => {
      await expect(
        as(ids.userA, ids.orgA, (q) =>
          q('UPDATE roles SET organisation_id = $1 WHERE id = $2', [
            ids.orgB,
            ids.roleA,
          ]),
        ),
      ).rejects.toThrow(/row-level security|violates foreign key/);
    });

    it("cannot attach permissions to another organisation's role", async () => {
      await expect(
        as(ids.userA, ids.orgA, (q) =>
          q(
            `INSERT INTO role_permissions (role_id, permission_id)
             SELECT $1, id FROM permissions ORDER BY key DESC LIMIT 1`,
            [ids.roleB],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('cannot create organisations outside the context, nor take over a claimed one', async () => {
      await expect(
        as(ids.userB, ids.orgB, (q) =>
          q(
            "INSERT INTO organisations (id, name, slug) VALUES ($1, 'Rogue', $2)",
            [randomUUID(), `rogue-${run}`],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
      await expect(
        as(ids.userB, ids.orgA, (q) =>
          q(
            "INSERT INTO memberships (organisation_id, user_id, status) VALUES ($1, $2, 'ACTIVE')",
            [ids.orgA, ids.userB],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  describe('connection pooling', () => {
    it('forgets the context when the transaction ends', async () => {
      await app.query('BEGIN');
      await app.query(
        "SELECT set_config('app.user_id', $1, true), set_config('app.organisation_id', $2, true)",
        [ids.userA, ids.orgA],
      );
      expect(
        await count(
          app.query.bind(app) as pg.Client['query'],
          'legal_entities',
        ),
      ).toBe(2);
      await app.query('COMMIT');

      const { rows } = await app.query(
        "SELECT coalesce(current_setting('app.user_id', true), '') AS u, coalesce(current_setting('app.organisation_id', true), '') AS o",
      );
      expect(rows[0]).toEqual({ u: '', o: '' });
      expect(
        await count(
          app.query.bind(app) as pg.Client['query'],
          'legal_entities',
        ),
      ).toBe(0);
    });
  });

  describe('legal entity access (for Phase 2 tables)', () => {
    const canAccess = (userId: string, orgId: string, entity: string) =>
      as(userId, orgId, async (q) => {
        const { rows } = await q('SELECT app.can_access_entity($1) AS ok', [
          entity,
        ]);
        return rows[0].ok as boolean;
      });

    it('lets all-entities members reach every company of the current organisation only', async () => {
      expect(await canAccess(ids.userA, ids.orgA, ids.entityA1)).toBe(true);
      expect(await canAccess(ids.userA, ids.orgA, ids.entityA2)).toBe(true);
      expect(await canAccess(ids.userA, ids.orgA, ids.entityB1)).toBe(false);
    });

    it('limits restricted members to the companies granted to them', async () => {
      expect(await canAccess(ids.userC, ids.orgA, ids.entityA1)).toBe(false);
      expect(await canAccess(ids.userC, ids.orgA, ids.entityA2)).toBe(true);
    });
  });

  describe('chart of accounts (rows tied to a legal entity)', () => {
    const accountIds = (q: pg.Client['query']) =>
      q('SELECT id FROM chart_of_accounts ORDER BY id').then((r) =>
        r.rows.map((x: { id: string }) => x.id).sort(),
      );

    it('needs an organisation context: none without one', async () => {
      await as(ids.userA, null, async (q) =>
        expect(await accountIds(q)).toEqual([]),
      );
    });

    it("shows all-entities members every company's accounts in the current organisation", async () => {
      await as(ids.userA, ids.orgA, async (q) =>
        expect(await accountIds(q)).toEqual(
          [ids.accountA1, ids.accountA2].sort(),
        ),
      );
    });

    it('shows restricted members only the companies granted to them', async () => {
      await as(ids.userC, ids.orgA, async (q) =>
        expect(await accountIds(q)).toEqual([ids.accountA2]),
      );
    });

    it('blocks restricted members from writing to other companies', async () => {
      await expect(
        as(ids.userC, ids.orgA, (q) =>
          q(
            "INSERT INTO chart_of_accounts (organisation_id, legal_entity_id, code, name, type, normal_balance) VALUES ($1, $2, '9999', 'X', 'ASSET', 'DEBIT')",
            [ids.orgA, ids.entityA1],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
      await as(ids.userC, ids.orgA, async (q) => {
        const upd = await q(
          "UPDATE chart_of_accounts SET name = 'Hacked' WHERE id = $1",
          [ids.accountA1],
        );
        expect(upd.rowCount).toBe(0);
      });
    });

    it("cannot reach another organisation's accounts, and can never delete accounts", async () => {
      await as(ids.userA, ids.orgA, async (q) => {
        const upd = await q(
          "UPDATE chart_of_accounts SET name = 'Hacked' WHERE id = $1",
          [ids.accountB1],
        );
        expect(upd.rowCount).toBe(0);
      });
      await expect(
        as(ids.userA, ids.orgA, (q) =>
          q('DELETE FROM chart_of_accounts WHERE id = $1', [ids.accountA1]),
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });
});
