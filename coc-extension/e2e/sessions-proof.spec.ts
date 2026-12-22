import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import writeExcelFile from 'write-excel-file/node';
import { login } from '../../src/flows';
import { COC_GRID, COC_MODULE as CM } from '../../src/selectors';
import { COLUMNS } from '../src/excel';
import type { RunState } from '../src/state';

// PLAN_PARALLEL phase 5, step 1: do separate iWrite sessions remove the tab crossover?
// Each tab runs the normal 1-tab extension on ONE row, Post OFF. SAVES REAL UNPOSTED POLICIES (clean up by hand).
// The crossover recipe is forced: every tab's first Next (savePolicy) is held until all tabs have clicked Next, then
// released one by one, each after the previous one was answered (all header GETs happen before any save).
//   MODE=shared   (control): 2 tabs in one profile = one session. Expected: the 2nd tab lands on the 1st tab's policy.
//   MODE=separate:           5 profiles, each with its own session replayed from the login's handover link.
// Gated: SESSIONS_E2E=true for an approved run. DIST overrides the extension folder (a frozen copy while building).
const MODE = process.env.MODE === 'shared' ? 'shared' : 'separate';
test.skip(process.env.SESSIONS_E2E !== 'true', 'saves real policies: set SESSIONS_E2E=true for an approved run');

const N = MODE === 'shared' ? 2 : 5;
const dist = process.env.DIST ?? resolve(__dirname, '../dist');
const token = () => (Date.now().toString(36) + Math.random().toString(36).slice(2)).toUpperCase();
const record = (t: string, k: number): Record<string, string> => ({
  branch: 'AL', prod: 'PTP', paymentPlan: 'O', assuredName1: `DABS SESSION TEST ${k}`, address1: 'Add1', address2: 'Add2',
  province: 'Abra', postal: 'Abra-BANGUED', contactType: 'H', contactNumber: '09121231234',
  agentBranch: 'AL', agentSearch: 'FLORES', agentCode: '10000141',
  coverType: '07', authNo: '', regType: 'N', mvType: 'C', taxType: '1', mvPremType: '1', plateNumber: `P${t.slice(-8)}`, manufacturer: 'TOYOTA', makeModel: 'TOYOTA ALTIS',
  engineCapacity: 'L', bodyType: '150', color: 'RED', yearModel: '2023', seats: '5',
  engineNumber: `E${t.slice(-8)}`, vehicleType: '1', chassisNumber: `C${t.slice(-8)}`, mvFileNumber: `M${t.slice(-8)}`,
});
async function xlsx(r: Record<string, string>) {
  const data = [COLUMNS.map((c) => ({ value: c })), COLUMNS.map((c) => ({ value: r[c] ?? '', type: String }))];
  const file = join(mkdtempSync(join(tmpdir(), 'coc-ses-')), 'policies.xlsx');
  writeFileSync(file, await writeExcelFile([{ data, sheet: 'Policies' }]).toBuffer());
  return file;
}
const extCtx = () => chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
  channel: 'chromium', headless: process.env.HEADED !== 'true',
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  baseURL: process.env.BASE_URL, viewport: { width: 1280, height: 1000 },
});

test(`${MODE}: ${N} tabs, forced crossover order, Post off`, async () => {
  // Login once; the handover link it lands on can be replayed for ~30 s, each replay = a new iWrite session.
  const browser = await chromium.launch();
  const boot = await browser.newPage({ baseURL: process.env.BASE_URL });
  let handover = '';
  boot.on('request', (r) => { if (/\/iWrite\/main\?/.test(r.url())) handover = r.url(); });
  await login(boot, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await browser.close();
  expect(handover, 'handover link captured').not.toBe('');

  const ctxs: BrowserContext[] = [];
  const pages: Page[] = [];
  if (MODE === 'shared') {
    const ctx = await extCtx();
    await ctx.request.get(handover);
    ctxs.push(ctx);
    for (let k = 0; k < N; k++) pages.push(await ctx.newPage());
  } else {
    for (let k = 0; k < N; k++) { const ctx = await extCtx(); await ctx.request.get(handover); ctxs.push(ctx); pages.push(await ctx.newPage()); }
  }
  const sids = await Promise.all(ctxs.map(async (c) => (await c.cookies()).find((x) => x.name === 'JSESSIONID' && x.path === '/iWrite')?.value));
  console.log(`iWrite sessions: ${new Set(sids).size} distinct for ${N} tabs`);

  // Gate: hold each tab's FIRST savePolicy until all N arrived, then release one by one in arrival order.
  const t0 = Date.now();
  const log: string[] = [];
  const held: { k: number; go: () => Promise<void> }[] = [];
  let allArrived!: () => void;
  const arrived = new Promise<void>((r) => (allArrived = r));
  const recs = pages.map((_, k) => record(token(), k + 1));
  await Promise.all(pages.map(async (page, k) => {
    let first = true;
    await page.route('**/iWrite/coc/savePolicy*', async (route) => {
      if (!first || route.request().method() !== 'POST') return route.continue();
      first = false;
      log.push(`${Date.now() - t0}ms tab ${k + 1} Next HELD`);
      await new Promise<void>((done) => {
        held.push({ k, go: async () => { const resp = page.waitForResponse((r) => /savePolicy/.test(r.url()) && r.request().method() === 'POST'); await route.continue(); await resp; done(); } });
        if (held.length === N) allArrived();
      });
    });
    page.on('dialog', (d) => d.accept());
    await page.goto('/iWrite/coc/createNewCocPolicy');
    await page.locator('#coc-ext-host #fab').click();
    await page.locator('#coc-ext-host input[type=file]').setInputFiles(await xlsx(recs[k]));
    await expect(page.locator('#coc-ext-host')).toContainText('1 valid row(s), 0 error(s)');
    await expect(page.locator('#coc-ext-host #post')).not.toBeChecked(); // never Post here
  }));
  await Promise.all(pages.map((p) => p.locator('#coc-ext-host #run').click()));
  await Promise.race([arrived, new Promise((r) => setTimeout(r, 45_000))]); // under the extension's 60 s watchdog
  for (const h of held) { log.push(`${Date.now() - t0}ms tab ${h.k + 1} Next released`); await h.go(); log.push(`${Date.now() - t0}ms tab ${h.k + 1} Next answered`); await new Promise((r) => setTimeout(r, 300)); }

  const state = (p: Page) => p.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run') ?? 'null')).catch(() => null) as Promise<RunState | null>;
  // Ended = done/error/stopped. An unreadable state (page navigating) counts as still running.
  for (const p of pages) await expect.poll(async () => ['done', 'error', 'stopped'].includes((await state(p))?.status ?? ''), { timeout: 150_000, intervals: [1000] }).toBe(true);
  console.log('ORDER\n' + log.join('\n'));

  const out = [];
  for (const [k, p] of pages.entries()) {
    const s = await state(p);
    const r = s?.results[0];
    out.push({ k: k + 1, status: s?.status, polno: r?.polno ?? '', note: r?.note ?? '', error: s?.error ?? '' });
    console.log(`tab ${k + 1}: ${s?.status} policy ${r?.polno ?? '-'} cocNo ${r?.cocNo ?? '-'} ${s?.error ?? ''}`);
  }
  // Independent read in COC Module (read-only), from the first tab's session.
  const cm = await ctxs[0].newPage();
  await cm.goto(CM.url);
  const plates: Record<string, string[]> = {};
  for (const polno of [...new Set(out.map((o) => o.polno).filter(Boolean))]) {
    await cm.selectOption(CM.field, 'polno');
    await cm.selectOption(CM.filter, 'WO');
    await cm.fill(CM.value, polno);
    await cm.click(CM.submit);
    await cm.waitForFunction(([p]) => (document.querySelector('#cocListResult')?.textContent ?? '').includes(p) || !!document.querySelector('#cocListResult tr.nodata'), [polno], { timeout: 15_000 }).catch(() => {});
    const rows = await cm.$$eval(`${CM.gridRows}:not(${CM.noData})`, (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim())));
    plates[polno] = rows.filter((c) => c[COC_GRID.polno] === polno).map((c) => `${c[COC_GRID.plate]} (${c[9]})`);
    console.log(`COC Module ${polno}: ${plates[polno].join('; ') || 'not listed'}`);
  }
  for (const c of ctxs) await c.close();

  const distinct = new Set(out.map((o) => o.polno).filter(Boolean)).size;
  if (MODE === 'shared') {
    expect(distinct, 'control: the forced order must make the tabs share a policy (else the test cannot detect it)').toBeLessThan(N);
  } else {
    expect(out.every((o) => o.status === 'done'), 'every tab finished').toBe(true);
    expect(distinct, 'one policy per tab').toBe(N);
    for (const [k, o] of out.entries()) expect(plates[o.polno]?.[0]?.split(' ')[0], `tab ${k + 1}'s policy holds its own car`).toBe(recs[k].plateNumber);
  }
});
