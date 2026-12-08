import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // These tests talk to a real, remote database: allow for network round trips.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
