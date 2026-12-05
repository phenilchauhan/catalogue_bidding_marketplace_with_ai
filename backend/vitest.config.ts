import { defineConfig } from 'vitest/config';

/**
 * Tests run against a *separate* MySQL database so a test run never touches
 * development data. The env block is applied before any module is imported,
 * which is important because `config.ts` reads `process.env` at import time.
 */
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
    pool: 'forks',
    // Bidding tests open parallel connections; a single fork keeps them on one DB
    poolOptions: { forks: { singleFork: true } },
    env: {
      NODE_ENV: 'test',
      DB_NAME: 'catalogue_bidding_marketplace_with_ai_test',
      JWT_SECRET: 'test-secret',
      AI_PROVIDER: 'heuristic',
    },
  },
});
