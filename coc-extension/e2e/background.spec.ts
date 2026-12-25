// Phase 6 (no print): the service worker starts and the manifest carries only the agreed permissions.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';

test('service worker starts; permissions: downloads, storage, offscreen, DNR with host access + the iWrite host only (no tabs)', async () => {
  const dist = resolve(__dirname, '../dist');
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', headless: true, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  expect(sw.url()).toMatch(/background\.js$/);
  const m = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
  expect(m.permissions).toEqual(['downloads', 'storage', 'offscreen', 'declarativeNetRequestWithHostAccess']);
  expect(m.host_permissions).toEqual(['http://172.16.29.243/*']);
  await ctx.close();
});
