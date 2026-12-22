// Read-only: a REAL login (form + iWrite menu click) in a browser with the extension loaded. Does the extension make its
// extra iWrite sessions at login, and are they still valid? No Run, nothing saved.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { LOGIN, MENU } from '../../src/selectors';

test('real login makes the extra sessions', async () => {
  const dist = resolve(__dirname, '../dist');
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`], baseURL: process.env.BASE_URL,
  });
  try {
    const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
    const page = await ctx.newPage();
    const logs: string[] = [];
    sw.on('console', (m) => logs.push(`sw: ${m.text()}`));
    page.on('console', (m) => { if (/coc|sess/i.test(m.text())) logs.push(`page: ${m.text()}`); });
    await page.goto('/iInsure/index.action');
    await page.fill(LOGIN.userId, process.env.IINSURE_USER!);
    await page.fill(LOGIN.password, process.env.IINSURE_PASSWORD!);
    await Promise.all([page.waitForEvent('load'), page.click(LOGIN.submit)]);
    await page.waitForSelector(MENU.iInsureIWrite, { timeout: 15_000 });
    const nav: string[] = [];
    const bodies: Promise<string>[] = [];
    ctx.on('response', (r) => { if (r.request().serviceWorker() && /iWrite\/main/.test(r.url())) bodies.push(r.text().then((t) => { const ids = new Set([...t.matchAll(/;jsessionid=([A-Za-z0-9._-]+)/gi)].map((m) => m[1])); return `status ${r.status()} len ${t.length} ids ${ids.size} fromCache ${r.fromServiceWorker()} title ${/<title>([^<]*)/i.exec(t)?.[1]?.trim()} login-form ${/userLogin/.test(t)}`; }).catch((e) => `body error ${e.message}`)); });
    ctx.on('request', (r) => { if (/systemRedirect|iWrite\/main/.test(r.url())) nav.push(`${r.method()} ${r.url().replace(/\?.*/, '')} (${r.serviceWorker() ? "background" : "tab"})`); });
    await page.click(MENU.iInsureIWrite);
    await page.waitForTimeout(1500);
    if (!/iWrite/.test(page.url())) await page.evaluate(() => (window as unknown as { systemRedirect: (s: string) => void }).systemRedirect('iWrite')); // test-browser quirk: the click does nothing here
    await page.waitForTimeout(8000);
    console.log('after click:', nav.join(' | ') || 'no request', '| tabs:', ctx.pages().map((p) => p.url().replace(/\?.*/, '')).join(', '));
    await page.waitForURL(/\/iWrite\/main/, { timeout: 5_000, waitUntil: 'commit' });
    console.log('landed on', page.url().replace(/(authKey|umap)=[^&]*/g, '$1=…'));
    const read = () => sw.evaluate(async () => (await chrome.storage.session.get('coc-sessions'))['coc-sessions'] ?? null) as Promise<{ ids: string[]; at: number } | null>;
    await expect.poll(async () => (await read())?.ids.length ?? -1, { timeout: 20_000 }).not.toBe(-1);
    const s = await read();
    console.log('sessions made:', s?.ids.length, 'distinct:', new Set(s?.ids).size);
    const ok = await sw.evaluate(async (ids) => Promise.all(ids.map(async (id) => (await (await fetch(`http://172.16.29.243/iWrite/coc/createNewCocPolicy;jsessionid=${id}`, { credentials: 'omit' })).text()).includes('cocHeaderForm'))), s?.ids ?? []);
    console.log('valid now:', ok.filter(Boolean).length);
    console.log('background responses:\n' + (await Promise.all(bodies)).join('\n'));
    console.log(logs.join('\n'));
    expect(ok.filter(Boolean).length).toBe(4);
  } finally {
    await ctx.close();
  }
});
