/**
 * Gives the restricted "ledgerflow_app" database role a password and points the API at it.
 *
 *   pnpm db:app-role
 *
 * Run once per environment, after `pnpm db:migrate` (the migration creates the role).
 * Running it again rotates the password.
 *
 * - Connects with DIRECT_URL (the owner role, which can manage roles).
 * - Generates a random password; it is never printed.
 * - Rewrites DATABASE_URL in backend/.env to log in as ledgerflow_app, keeping the host,
 *   database and options of the current DATABASE_URL (the pooled Neon address).
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROLE = 'ledgerflow_app';
const envPath = resolve(import.meta.dirname, '..', '.env');

const ownerUrl = process.env.DIRECT_URL;
const currentAppUrl = process.env.DATABASE_URL;
if (!ownerUrl || !currentAppUrl) {
  throw new Error('DIRECT_URL and DATABASE_URL must both be set in backend/.env');
}

const password = randomBytes(32).toString('base64url');

const client = new pg.Client({ connectionString: ownerUrl });
await client.connect();
try {
  const role = await client.query(
    'SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = $1',
    [ROLE],
  );
  if (role.rowCount === 0) {
    throw new Error(`Role ${ROLE} does not exist. Run "pnpm db:migrate" first.`);
  }
  if (role.rows[0].rolbypassrls || role.rows[0].rolsuper) {
    throw new Error(`Role ${ROLE} can bypass RLS. Refusing to use it.`);
  }

  // DDL cannot take bind parameters; format(%L) quotes the password safely.
  const { rows } = await client.query<{ sql: string }>(
    'SELECT format($1, $2::text) AS sql',
    [`ALTER ROLE ${ROLE} WITH LOGIN PASSWORD %L`, password],
  );
  await client.query(rows[0].sql);
} finally {
  await client.end();
}

const appUrl = new URL(currentAppUrl);
appUrl.username = ROLE;
appUrl.password = password;

const lines = readFileSync(envPath, 'utf8').split('\n');
let replaced = false;
const updated = lines.map((line) => {
  if (/^DATABASE_URL\s*=/.test(line)) {
    replaced = true;
    return `DATABASE_URL="${appUrl.toString()}"`;
  }
  return line;
});
if (!replaced) throw new Error('DATABASE_URL line not found in backend/.env');
writeFileSync(envPath, updated.join('\n'));

// Prove the new login works and is restricted.
const check = new pg.Client({ connectionString: appUrl.toString() });
await check.connect();
const who = await check.query<{ current_user: string; visible: number }>(
  'SELECT current_user, (SELECT count(*)::int FROM organisations) AS visible',
);
await check.end();

console.log(
  `DATABASE_URL now logs in as ${who.rows[0].current_user}. ` +
    `Organisations visible without a tenant context: ${who.rows[0].visible} (expected 0).`,
);
