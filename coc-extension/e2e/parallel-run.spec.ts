import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';
import writeExcelFile from 'write-excel-file/node';
import { login } from '../../src/flows';
import { COC_GRID, COC_MODULE as CM } from '../../src/selectors';
import { COLUMNS } from '../src/excel';
import type { RunState } from '../src/state';

// Parallel mode through the real UI: 6 rows in 5 tabs, one iWrite session per tab (phase 5), Post OFF.
// SAVES 6 REAL UNPOSTED POLICIES (clean up by hand). Gated: PARALLEL_E2E=true for an approved run.
test.skip(process.env.PARALLEL_E2E !== 'true', 'saves real policies: set PARALLEL_E2E=true for an approved run');

const ROWS = 6, TABS = 5;
const token = () => (Date.now().toString(36) + Math.random().toString(36).slice(2)).toUpperCase();
const record = (t: string): Record<string, string> => ({
  branch: 'AL', prod: 'PTP', paymentPlan: 'O', assuredName1: 'DABS PARALLEL TEST', address1: 'Add1', address2: 'Add2',
  province: 'Abra', postal: 'Abra-BANGUED', contactType: 'H', contactNumber: '09121231234',
  agentBranch: 'AL', agentSearch: 'FLORES', agentCode: '10000141',
  coverType: '07', authNo: '', regType: 'N', mvType: 'C', taxType: '1', mvPremType: '1', plateNumber: `P${t.slice(-8)}`, manufacturer: 'TOYOTA', makeModel: 'TOYOTA ALTIS',
  engineCapacity: 'L', bodyType: '150', color: 'RED', yearModel: '2023', seats: '5',
  engineNumber: `E${t.slice(-8)}`, vehicleType: '1', chassisNumber: `C${t.slice(-8)}`, mvFileNumber: `M${t.slice(-8)}`,
});

test(`${ROWS} rows in ${TABS} tabs, no Post: every policy gets its own car`, async () => {
  const recs = [...Array(ROWS)].map(() => record(token()));
  const data = [COLUMNS.map((c) => ({ value: c })), ...recs.map((r) => COLUMNS.map((c) => ({ value: r[c] ?? '', type: String })))];
  const file = join(mkdtempSync(join(tmpdir(), 'coc-par-')), 'policies.xlsx');
  writeFileSync(file, await writeExcelFile([{ data, sheet: 'Policies' }]).toBuffer());

  const dist = resolve(__dirname, '../dist');
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    baseURL: process.env.BASE_URL, viewport: { width: 1280, height: 1000 },
  });
  // Log in, then open the login's handover link in the extension's browser (as a user lands after login): that gives the lead
  // tab its session, and the extension makes the extra per-tab sessions from the same link (valid ~30 s).
  const browser = await chromium.launch();
  const boot = await browser.newPage({ baseURL: process.env.BASE_URL });
  let handover = '';
  boot.on('request', (r) => { if (/\/iWrite\/main\?/.test(r.url())) handover = r.url(); });
  await login(boot, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await browser.close();
  expect(handover, 'handover link captured').not.toBe('');

  const lead = await ctx.newPage();
  const t0 = Date.now();
  const log: string[] = [];
  ctx.on('page', (p) => log.push(`${Date.now() - t0}ms new tab`));
  ctx.on('request', (r) => { if (/\/iWrite\/coc\/(savePolicy|saveRisk)/.test(r.url())) log.push(`${Date.now() - t0}ms ${r.method()} ${new URL(r.url()).pathname}`); });
  ctx.on('page', (p) => p.on('dialog', (d) => d.accept()));
  lead.on('dialog', (d) => d.accept()); // Run confirm
  await lead.goto(handover);
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  await expect.poll(() => sw.evaluate(async () => ((await chrome.storage.session.get('coc-sessions'))['coc-sessions'] as { ids: string[] } | undefined)?.ids.length ?? 0), { timeout: 20_000 }).toBeGreaterThanOrEqual(TABS - 1);

  // Force the crossover order that broke one shared session (sessions-proof.spec.ts): every tab's FIRST Next is held until
  // all tabs have clicked Next, then released one by one, each after the previous one was answered.
  const seen = new Set<Page>();
  const held: { go: () => Promise<void>; name: string }[] = [];
  let allArrived!: () => void;
  const arrived = new Promise<void>((r) => (allArrived = r));
  await ctx.route('**/iWrite/coc/savePolicy*', async (route) => {
    const page = route.request().frame().page();
    if (seen.has(page) || route.request().method() !== 'POST') return route.continue();
    seen.add(page);
    const name = page === lead ? 'lead' : `tab ${seen.size}`;
    log.push(`${Date.now() - t0}ms ${name} Next HELD`);
    await new Promise<void>((done) => {
      held.push({ name, go: async () => { const resp = page.waitForResponse((r) => /savePolicy/.test(r.url()) && r.request().method() === 'POST'); await route.continue(); await resp; done(); } });
      if (held.length === TABS) allArrived();
    });
  });
  void Promise.race([arrived, new Promise((r) => setTimeout(r, 45_000))]).then(async () => { // under the 60 s watchdog
    for (const h of held) { log.push(`${Date.now() - t0}ms ${h.name} Next released`); await h.go(); await new Promise((r) => setTimeout(r, 300)); }
  });
  await lead.goto('/iWrite/coc/createNewCocPolicy');
  await lead.locator('#coc-ext-host #fab').click();
  await lead.locator('#coc-ext-host input[type=file]').setInputFiles(file);
  await expect(lead.locator('#coc-ext-host')).toContainText(`${ROWS} valid row(s), 0 error(s)`);
  await expect(lead.locator('#coc-ext-host #post')).not.toBeChecked(); // never Post here
  await lead.locator('#coc-ext-host #tabs').fill(String(TABS));
  await lead.locator('#coc-ext-host #run').click();

  // Wait for the lead to adopt the MERGED state (no par, not running); "Finished" alone also appears per tab in the combined view.
  await expect.poll(() => lead.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('coc-ext-run') ?? 'null'); return !!s && !s.par && s.status !== 'running'; }).catch(() => false), { timeout: 280_000, intervals: [1000] }).toBe(true);
  await expect(lead.locator('#coc-ext-host')).toContainText(/Finished|Stopped/);
  console.log('TIMELINE\n' + log.join('\n'));
  console.log('LEAD VIEW\n' + (await lead.locator('#coc-ext-host .box').innerText()));
  const s = await lead.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run') ?? 'null')) as RunState;
  console.log(`tabs open: ${ctx.pages().length}`);

  // Independent read: COC Module (read-only search) for each saved policy.
  const cm = await ctx.newPage();
  await cm.goto(CM.url);
  const bad: string[] = [];
  for (const r of s.results) {
    let plate = '';
    for (const filter of ['WO', 'WA']) {
      await cm.selectOption(CM.field, 'polno');
      await cm.selectOption(CM.filter, filter);
      await cm.fill(CM.value, r.polno);
      await cm.click(CM.submit);
      await cm.waitForFunction(([sel, f, p]) => (document.querySelector(sel) as HTMLInputElement)?.value === f && ((document.querySelector('#cocListResult')?.textContent ?? '').includes(p) || !!document.querySelector('#cocListResult tr.nodata')), [CM.filterUsed, filter, r.polno] as const, { timeout: 15_000 }).catch(() => {});
      const rows = await cm.$$eval(`${CM.gridRows}:not(${CM.noData})`, (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim())));
      plate = rows.find((c) => c[COC_GRID.polno] === r.polno)?.[COC_GRID.plate] ?? '';
      if (plate) break;
    }
    const want = recs[r.row - 1].plateNumber;
    console.log(`row ${r.row}: policy ${r.polno}, COC ${r.cocNo}, plate on site ${plate || '(not listed)'}, expected ${want}`);
    if (plate !== want) bad.push(`row ${r.row}`);
  }
  await ctx.close();

  expect(s.status).toBe('done');
  expect(s.results.map((r) => r.row)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(new Set(s.results.map((r) => r.polno)).size, 'distinct policies').toBe(ROWS);
  expect(new Set(s.results.map((r) => r.cocNo)).size, 'distinct COC numbers').toBe(ROWS);
  expect(bad, 'every policy holds its own car').toEqual([]);
});
