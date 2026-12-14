import { existsSync } from 'node:fs';
import { parse } from 'dotenv';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// End-to-end tests create and delete users and companies, so they must never run against the
// live database. They read backend/.env.test, whose URLs point at the "ledgerflow_test" database.
// Values set here win over backend/.env, because dotenv never overrides a variable already set.
const envFile = new URL('./.env.test', import.meta.url);
if (!existsSync(envFile)) {
  throw new Error(
    'backend/.env.test is missing. Copy backend/.env, point DATABASE_URL and DIRECT_URL at a ' +
      'test-only database (e.g. /ledgerflow_test), then run: pnpm test:e2e:migrate',
  );
}
const testEnv = parse(readFileSync(envFile));
for (const key of ['DATABASE_URL', 'DIRECT_URL'] as const) {
  const dbName = new URL(testEnv[key] ?? 'postgresql://x/').pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `${key} in backend/.env.test must point at a database whose name ends in "_test" (got "${dbName}")`,
    );
  }
}

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: testEnv,
    // These tests talk to a real, remote database: allow for network round trips.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
