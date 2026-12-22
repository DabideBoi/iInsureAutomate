// AL/DS/SI authentication through the extension, on an already-saved UNPOSTED policy. Does NOT post (state.post = false).
// REAL: Submit calls the external authentication API once. Gated: AUTH_E2E=true plus AUTH_POLNO, only with Dabs's approval.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { login, openNewCoc } from '../../src/flows';

test('REAL authenticate: select risk -> Show Details -> Authenticate -> Submit -> Update to List -> verified, not posted', async () => {
  test.skip(process.env.AUTH_E2E !== 'true' || !process.env.AUTH_POLNO, 'real authentication: needs AUTH_E2E=true and AUTH_POLNO');
  const polno = process.env.AUTH_POLNO!;
  const dist = resolve(__dirname, '../dist');
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`], baseURL: process.env.BASE_URL,
  });
  const browser = await chromium.launch();
  const bootstrap = await browser.newPage({ baseURL: process.env.BASE_URL });
  await login(bootstrap, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(bootstrap);
  await ctx.addCookies((await bootstrap.context().storageState()).cookies);
  await browser.close();

  const page = await ctx.newPage();
  const seen: string[] = [];
  page.on('dialog', (d) => { seen.push(`${d.type()}: ${d.message()}`); void d.accept(); });
  await page.goto(`/iWrite/coc/viewPolicyDetails?policy.id.polno=${polno}&policy.id.branchCode=AL&policy.id.prodcode=PTP`);
  // the state the extension has after Add to List -> Show Details click (step show-submitted), injected before the click
  await page.evaluate((p) => sessionStorage.setItem('coc-ext-run', JSON.stringify({
    rows: [{ header: { branch: 'AL', prod: 'PTP' }, risk: { authNo: '', auth: { regType: 'N', mvType: 'C', taxType: '1', mvPremType: '1' } } }],
    i: 0, step: 'show-submitted', post: false, nextClicks: 0, polno: p,
    results: [{ row: 1, polno: p, cocNo: '', status: 'added', note: 'authenticating' }], status: 'running',
    print: { enabled: false, letterhead: 'N', blankDates: 'N' }, v: 0,
  })), polno);
  // plain DOM clicks: Playwright's stability check never passes on this page while the extension's panel is showing
  await page.evaluate(() => { (document.querySelector('input.selected[name=selected]') as HTMLInputElement).checked = true; (document.querySelector('#show') as HTMLElement).click(); });

  // a navigation destroys the evaluate context: keep polling
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!).status).catch(() => 'running'), { timeout: 120_000 }).not.toBe('running');
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!));
  console.log('RESULT', JSON.stringify(s.results), s.error ?? '', 'authNo:', s.rows[0].risk.authNo, 'URL', page.url(), 'DIALOGS', JSON.stringify(seen));
  await page.screenshot({ path: 'test-results/authenticate-final.png', fullPage: true });
  expect(s.status).toBe('done');
  expect(s.results[0].note).toBe('authenticated');
  expect(s.rows[0].risk.authNo).toBeTruthy();
  await ctx.close();
});
