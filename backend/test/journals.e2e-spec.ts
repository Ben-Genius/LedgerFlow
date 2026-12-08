/**
 * The journal engine: drafts, posting, numbering, periods, reversals, immutability and audit
 * history. Accounting integrity is checked through the API and, where it matters most,
 * directly against the database as the restricted app role.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { appUrl, deleteTestData, ownerPrisma, ownerUrl } from './support/db.js';

const run = randomBytes(4).toString('hex');
const suffix = `-${run}@ledgerflow.test`;
const password = 'a-long-test-password';

const today = new Date().toISOString().slice(0, 10);
const thisMonth = today.slice(0, 7);
/** A month that is always in the past: June of last year. */
const pastDay = `${Number(today.slice(0, 4)) - 1}-06-15`;

interface Account {
  token: string;
  userId: string;
  orgId: string;
  entityId: string;
}

describe('Journal engine (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let owner: PrismaClient;
  let a: Account;
  let b: Account;
  const acct: Record<string, string> = {};

  async function register(name: string): Promise<Account> {
    const res = await http
      .post('/auth/register')
      .send({
        fullName: `User ${name}`,
        email: `je-${name}${suffix}`,
        password,
        organisationName: `Journal Test ${name} ${run}`,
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
  const journals = (acc: Account) => `/legal-entities/${acc.entityId}/journals`;
  const periods = (acc: Account) => `/legal-entities/${acc.entityId}/periods`;
  const accounts = (acc: Account) => `/legal-entities/${acc.entityId}/accounts`;

  const line = (code: string, side: 'debit' | 'credit', amount: string) => ({
    accountId: acct[code],
    [side]: amount,
  });

  /** Posts a simple two-line journal and returns it. */
  async function postJournal(
    debitCode: string,
    creditCode: string,
    amount: string,
    entryDate = today,
  ) {
    const res = await as(a)
      .post(journals(a))
      .send({
        entryDate,
        description: `Test ${amount}`,
        lines: [
          line(debitCode, 'debit', amount),
          line(creditCode, 'credit', amount),
        ],
        post: true,
      });
    return res;
  }

  /** Runs SQL as the restricted app role with A's tenant context, then rolls back. */
  async function asAppRole<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
    const c = new pg.Client({ connectionString: appUrl() });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query(
        "SELECT set_config('app.user_id', $1, true), set_config('app.organisation_id', $2, true)",
        [a.userId, a.orgId],
      );
      return await fn(c);
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      await c.end();
    }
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

    const chart = await as(a).get(accounts(a)).expect(200);
    for (const x of chart.body as { code: string; id: string }[])
      acct[x.code] = x.id;
    const bank = await as(a)
      .post(accounts(a))
      .send({
        code: '1121',
        name: 'GCB Business Account',
        parentId: acct['1120'],
      })
      .expect(201);
    acct['1121'] = bank.body.id;

    const chartB = await as(b).get(accounts(b)).expect(200);
    acct['B:1200'] = chartB.body.find(
      (x: { code: string }) => x.code === '1200',
    ).id;
  });

  afterAll(async () => {
    if (owner) {
      await deleteTestData(owner, suffix);
      await owner.$disconnect();
    }
    await app?.close();
  });

  describe('periods', () => {
    it("opens the current month's period at registration", async () => {
      const res = await as(a).get(periods(a)).expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({ status: 'OPEN', postedJournals: 0 });
      expect(res.body[0].startDate.slice(0, 7)).toBe(thisMonth);
    });
  });

  describe('drafts and posting', () => {
    let draftId: string;

    it('saves an unbalanced draft but shows it is not balanced', async () => {
      const res = await as(a)
        .post(journals(a))
        .send({
          entryDate: today,
          description: 'Consulting invoice',
          reference: 'INV-001',
          lines: [
            line('1200', 'debit', '1000.00'),
            line('4300', 'credit', '900'),
          ],
        })
        .expect(201);
      expect(res.body).toMatchObject({
        status: 'DRAFT',
        number: null,
        periodId: null,
        totalDebit: '1000.00',
        totalCredit: '900.00',
        balanced: false,
        currency: 'GHS',
      });
      expect(
        res.body.lines.map((l: { accountCode: string }) => l.accountCode),
      ).toEqual(['1200', '4300']);
      draftId = res.body.id;
    });

    it('refuses to post an unbalanced journal', async () => {
      const res = await as(a)
        .post(`${journals(a)}/${draftId}/post`)
        .expect(400);
      expect(res.body.message).toMatch(
        /debits \(1000\.00\) and credits \(900\.00\) must be equal/i,
      );
    });

    it('posts once the draft balances, numbering it and filing it in the period', async () => {
      await as(a)
        .patch(`${journals(a)}/${draftId}`)
        .send({
          lines: [
            line('1200', 'debit', '1000.00'),
            line('4300', 'credit', '1000.00'),
          ],
        })
        .expect(200);
      const res = await as(a)
        .post(`${journals(a)}/${draftId}/post`)
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'POSTED',
        number: 'JE-000001',
        totalDebit: '1000.00',
        totalCredit: '1000.00',
        balanced: true,
        postedByUserId: a.userId,
      });
      expect(res.body.periodId).toEqual(expect.any(String));
    });

    it('will not change or delete a posted journal through the API', async () => {
      await as(a)
        .patch(`${journals(a)}/${draftId}`)
        .send({ description: 'Edited' })
        .expect(409);
      await as(a)
        .delete(`${journals(a)}/${draftId}`)
        .expect(409);
      await as(a)
        .post(`${journals(a)}/${draftId}/post`)
        .expect(409);
    });

    it('adds decimals exactly: 0.10 + 0.20 balances 0.30', async () => {
      const res = await as(a)
        .post(journals(a))
        .send({
          entryDate: today,
          description: 'Float trap',
          lines: [
            line('6990', 'debit', '0.30'),
            line('1200', 'credit', '0.10'),
            line('1200', 'credit', '0.20'),
          ],
          post: true,
        })
        .expect(201);
      expect(res.body).toMatchObject({
        status: 'POSTED',
        totalDebit: '0.30',
        totalCredit: '0.30',
      });
    });

    it('numbers journals without gaps or duplicates, even when posted at the same time', async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          postJournal('6990', '1200', `${i + 1}.00`),
        ),
      );
      for (const r of results) expect(r.status).toBe(201);
      const numbers = results.map((r) => r.body.number as string).sort();
      expect(new Set(numbers).size).toBe(5);
      expect(numbers).toEqual([
        'JE-000003',
        'JE-000004',
        'JE-000005',
        'JE-000006',
        'JE-000007',
      ]);
    });

    it('deletes a draft', async () => {
      const draft = await as(a)
        .post(journals(a))
        .send({
          entryDate: today,
          description: 'Throwaway',
          lines: [line('6990', 'debit', '5'), line('1200', 'credit', '5')],
        })
        .expect(201);
      await as(a)
        .delete(`${journals(a)}/${draft.body.id}`)
        .expect(204);
      await as(a)
        .get(`${journals(a)}/${draft.body.id}`)
        .expect(404);
    });
  });

  describe('input rules', () => {
    const send = (lines: unknown[]) =>
      as(a)
        .post(journals(a))
        .send({ entryDate: today, description: 'Bad', lines });

    it('takes money only as strings with at most two decimals', async () => {
      await send([
        { accountId: acct['6990'], debit: 10 },
        line('1200', 'credit', '10'),
      ]).expect(400);
      await send([
        line('6990', 'debit', '10.005'),
        line('1200', 'credit', '10.005'),
      ]).expect(400);
      await send([
        line('6990', 'debit', '-10'),
        line('1200', 'credit', '-10'),
      ]).expect(400);
    });

    it('needs two lines, each either a debit or a credit', async () => {
      await send([line('6990', 'debit', '10')]).expect(400);
      await send([
        { accountId: acct['6990'], debit: '10', credit: '10' },
        line('1200', 'credit', '10'),
      ]).expect(400);
      await send([
        { accountId: acct['6990'] },
        line('1200', 'credit', '10'),
      ]).expect(400);
    });

    it("rejects another company's account", async () => {
      const res = await send([
        line('6990', 'debit', '10'),
        { accountId: acct['B:1200'], credit: '10' },
      ]).expect(400);
      expect(res.body.message).toMatch(/do not belong to this company/);
    });

    it('refuses to post to a header account', async () => {
      const res = await postJournal('1000', '1200', '10.00');
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/account 1000 is a header or archived/i);
    });
  });

  describe('closed periods', () => {
    let pastJournalId: string;
    let pastPeriodId: string;

    it('opens a period automatically for an earlier month', async () => {
      const res = await postJournal('6990', '1200', '50.00', pastDay);
      expect(res.status).toBe(201);
      pastJournalId = res.body.id;
      pastPeriodId = res.body.periodId;
      const list = await as(a).get(periods(a)).expect(200);
      expect(
        list.body.find((p: { id: string }) => p.id === pastPeriodId),
      ).toMatchObject({
        startDate: `${pastDay.slice(0, 7)}-01`,
        status: 'OPEN',
        postedJournals: 1,
      });
    });

    it('rejects postings once the period is closed', async () => {
      const closed = await as(a)
        .post(`${periods(a)}/${pastPeriodId}/close`)
        .expect(200);
      expect(closed.body).toMatchObject({
        status: 'CLOSED',
        closedByUserId: a.userId,
      });
      const res = await postJournal('6990', '1200', '25.00', pastDay);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/is closed/);
    });

    it('reverses a closed-period journal into an open period instead', async () => {
      await as(a)
        .post(`${journals(a)}/${pastJournalId}/reverse`)
        .send({})
        .expect(400);
      const res = await as(a)
        .post(`${journals(a)}/${pastJournalId}/reverse`)
        .send({ entryDate: today })
        .expect(201);
      expect(res.body).toMatchObject({
        source: 'REVERSAL',
        status: 'POSTED',
        entryDate: today,
      });
    });

    it('accepts postings again after reopening', async () => {
      await as(a)
        .post(`${periods(a)}/${pastPeriodId}/reopen`)
        .expect(200);
      const res = await postJournal('6990', '1200', '25.00', pastDay);
      expect(res.status).toBe(201);
    });
  });

  describe('reversals', () => {
    let original: { id: string; number: string };
    let reversal: {
      id: string;
      number: string;
      lines: { accountCode: string; debit: string; credit: string }[];
    };

    it('posts a mirror image of the original', async () => {
      const res = await postJournal('1121', '4300', '500.00');
      original = res.body;
      const rev = await as(a)
        .post(`${journals(a)}/${original.id}/reverse`)
        .send({})
        .expect(201);
      reversal = rev.body;
      expect(rev.body.description).toMatch(
        new RegExp(`^Reversal of ${original.number}`),
      );
      expect(rev.body.reversalOf).toEqual({
        id: original.id,
        number: original.number,
      });
      expect(
        reversal.lines.map((l) => [l.accountCode, l.debit, l.credit]),
      ).toEqual([
        ['1121', '0.00', '500.00'],
        ['4300', '500.00', '0.00'],
      ]);
      const after = await as(a)
        .get(`${journals(a)}/${original.id}`)
        .expect(200);
      expect(after.body.reversedBy).toEqual({
        id: reversal.id,
        number: reversal.number,
      });
    });

    it('reverses a journal only once, and never reverses a reversal', async () => {
      await as(a)
        .post(`${journals(a)}/${original.id}/reverse`)
        .send({})
        .expect(409);
      await as(a)
        .post(`${journals(a)}/${reversal.id}/reverse`)
        .send({})
        .expect(400);
    });
  });

  describe('accounts with postings', () => {
    it('will not archive an account with a balance, or turn a used account into a header', async () => {
      const posted = await postJournal('1121', '4300', '300.00');
      const archive = await as(a)
        .patch(`${accounts(a)}/${acct['1121']}`)
        .send({ status: 'ARCHIVED' })
        .expect(400);
      expect(archive.body.message).toMatch(/balance of 300\.00/);
      await as(a)
        .patch(`${accounts(a)}/${acct['1121']}`)
        .send({ isHeader: true })
        .expect(400);

      await as(a)
        .post(`${journals(a)}/${posted.body.id}/reverse`)
        .send({})
        .expect(201);
      await as(a)
        .patch(`${accounts(a)}/${acct['1121']}`)
        .send({ status: 'ARCHIVED' })
        .expect(200);
    });
  });

  describe('enforced by the database itself', () => {
    let postedId: string;

    beforeAll(async () => {
      postedId = (await postJournal('6990', '1200', '77.00')).body.id;
    });

    it('stops the app role from editing or deleting posted journals and their lines', async () => {
      const attempts = [
        [
          'UPDATE journal_entries SET description = $2 WHERE id = $1',
          [postedId, 'Tampered'],
        ],
        ['DELETE FROM journal_entries WHERE id = $1', [postedId]],
        [
          "UPDATE journal_entries SET status = 'DRAFT' WHERE id = $1",
          [postedId],
        ],
        [
          'UPDATE journal_lines SET debit = 1 WHERE journal_entry_id = $1 AND debit > 0',
          [postedId],
        ],
        ['DELETE FROM journal_lines WHERE journal_entry_id = $1', [postedId]],
        [
          `INSERT INTO journal_lines (organisation_id, legal_entity_id, journal_entry_id, line_number, account_id, debit)
           SELECT organisation_id, legal_entity_id, id, 99, $2, 1 FROM journal_entries WHERE id = $1`,
          [postedId, acct['6990']],
        ],
      ] as const;
      for (const [sql, params] of attempts) {
        await expect(
          asAppRole((c) => c.query(sql, [...params])),
          sql,
        ).rejects.toThrow(/LedgerFlow: .*posted/);
      }
    });

    it('stops anyone, even the owner, from inserting a journal as already posted', async () => {
      await expect(
        owner.$executeRaw`
          INSERT INTO journal_entries (organisation_id, legal_entity_id, entry_date, description, currency, status)
          VALUES (${a.orgId}::uuid, ${a.entityId}::uuid, ${today}::date, 'Sneaky', 'GHS', 'POSTED')`,
      ).rejects.toThrow(/created as a draft/);
      await expect(
        owner.$executeRaw`UPDATE journal_entries SET total_debit = 1 WHERE id = ${postedId}::uuid`,
      ).rejects.toThrow(/cannot be changed/);
    });

    it('keeps the books balanced: total debits equal total credits', async () => {
      const [row] = await owner.$queryRaw<
        { debit: string; credit: string; entries: number }[]
      >`
        SELECT sum(l.debit)::text AS debit, sum(l.credit)::text AS credit, count(DISTINCT j.id)::int AS entries
        FROM journal_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
        WHERE j.legal_entity_id = ${a.entityId}::uuid AND j.status = 'POSTED'`;
      expect(row.entries).toBeGreaterThan(10);
      expect(row.debit).toBe(row.credit);
    });
  });

  it('keeps journal numbers unique past 999,999', async () => {
    const rows = await owner.$queryRaw<{ n: string }[]>`
      SELECT app.journal_number(x) AS n FROM unnest(ARRAY[1, 999999, 1000000, 12345678]::bigint[]) x`;
    expect(rows.map((r) => r.n)).toEqual([
      'JE-000001',
      'JE-999999',
      'JE-1000000',
      'JE-12345678',
    ]);
  });

  describe('audit history', () => {
    it('records who created and posted a journal', async () => {
      const posted = await postJournal('6990', '1200', '12.00');
      const res = await as(a)
        .get(`/audit-logs?tableName=journal_entries&recordId=${posted.body.id}`)
        .expect(200);
      const actions = res.body.items
        .map((i: { action: string }) => i.action)
        .sort();
      expect(actions).toEqual(['INSERT', 'UPDATE']);
      const update = res.body.items.find(
        (i: { action: string }) => i.action === 'UPDATE',
      );
      expect(update.actorUserId).toBe(a.userId);
      expect(update.changes.status).toEqual(['DRAFT', 'POSTED']);
    });

    it('cannot be written, edited or deleted by the app, nor edited by the owner', async () => {
      for (const sql of [
        "INSERT INTO audit_logs (organisation_id, table_name, action, changes) VALUES ($1, 'x', 'INSERT', '{}')",
        "UPDATE audit_logs SET action = 'X' WHERE organisation_id = $1",
        'DELETE FROM audit_logs WHERE organisation_id = $1',
      ]) {
        await expect(
          asAppRole((c) => c.query(sql, [a.orgId])),
          sql,
        ).rejects.toThrow(/permission denied/);
      }
      const owned = new pg.Client({ connectionString: ownerUrl() });
      await owned.connect();
      await expect(
        owned.query(
          "UPDATE audit_logs SET action = 'DELETE' WHERE organisation_id = $1",
          [a.orgId],
        ),
      ).rejects.toThrow(/cannot be edited/);
      await owned.end();
    });

    it("never shows one organisation's history to another", async () => {
      const res = await as(b)
        .get('/audit-logs?tableName=journal_entries')
        .expect(200);
      expect(res.body.total).toBe(0);
    });
  });

  describe('isolation', () => {
    it("keeps one organisation's journals from another", async () => {
      const list = await as(a).get(journals(a)).expect(200);
      const someId = list.body.items[0].id;
      await as(b, a.orgId).get(journals(a)).expect(403);
      await as(b)
        .get(`/legal-entities/${b.entityId}/journals/${someId}`)
        .expect(404);
      const own = await as(b).get(journals(b)).expect(200);
      expect(own.body.total).toBe(0);
    });

    it('pages through journals with totals', async () => {
      const res = await as(a)
        .get(`${journals(a)}?status=POSTED&pageSize=3`)
        .expect(200);
      expect(res.body.items).toHaveLength(3);
      expect(res.body.total).toBeGreaterThan(10);
      expect(res.body.items[0].total).toMatch(/^\d+\.\d{2}$/);
    });
  });
});
