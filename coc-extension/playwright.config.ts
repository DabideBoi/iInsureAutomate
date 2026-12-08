// Run through the repo-root Playwright (resolved from ../node_modules). Credentials come from ../.env.
import { defineConfig } from '@playwright/test';
import { config } from 'dotenv';

config({ path: '../.env', quiet: true });

export default defineConfig({
  testDir: './e2e',
  timeout: 300_000,
  retries: 0, // the flow is not idempotent
  workers: 1,
  reporter: [['list']],
  use: { baseURL: process.env.BASE_URL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
