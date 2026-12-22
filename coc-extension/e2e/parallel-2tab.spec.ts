import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';
import writeExcelFile from 'write-excel-file/node';
import { login, openNewCoc } from '../../src/flows';
import { COC_GRID, COC_MODULE as CM, DETAILS } from '../../src/selectors';
import { COLUMNS } from '../src/excel';

// Parallel-mode probe: can 2 tabs on ONE login run the extension at the same time without mixing up policies?
// SAVES 2 REAL UNPOSTED POLICIES (clean up by hand). Never Posts (Post unticked => no authentication either).
// Worst case forced: each tab's Add to List (saveRisk) is held until BOTH tabs have saved their header, so the
// server sees savePolicy A, savePolicy B, saveRisk A/B. If iWrite kept "the current policy" in the HTTP session,
// one tab's car would land on the other tab's policy.
test.skip(process.env.PARALLEL_E2E !== 'true', 'saves real policies: set PARALLEL_E2E=true for an approved run');

const token = () => (Date.now().toString(36) + Math.random().toString(36).slice(2)).toUpperCase();
const record = (t: string): Record<string, string> => ({
  branch: 'AL', prod: 'PTP', paymentPlan: 'O', assuredName1: 'DABS PARALLEL TEST', address1: 'Add1', address2: 'Add2',
  province: 'Abra', postal: 'Abra-BANGUED', contactType: 'H', contactNumber: '09121231234',
  agentBranch: 'AL', agentSearch: 'FLORES', agentCode: '10000141',
  coverType: '07', authNo: '', regType: 'N', mvType: 'C', taxType: '1', mvPremType: '1', plateNumber: `P${t.slice(-8)}`, manufacturer: 'TOYOTA', makeModel: 'TOYOTA ALTIS',
  engineCapacity: 'L', bodyType: '150', color: 'RED', yearModel: '2023', seats: '5',
  engineNumber: `E${t.slice(-8)}`, vehicleType: '1', chassisNumber: `C${t.slice(-8)}`, mvFileNumber: `M${t.slice(-8)}`,
});
async function makeXlsx(r: Record<string, string>) {
  const data = [COLUMNS.map((c) => ({ value: c })), COLUMNS.map((c) => ({ value: r[c] ?? '', type: String }))];
  const file = join(mkdtempSync(join(tmpdir(), 'coc-par-')), 'policies.xlsx');
  writeFileSync(file, await writeExcelFile([{ data, sheet: 'Policies' }]).toBuffer());
  return file;
}

test('2 tabs, one login, no Post: each policy gets its own car', async () => {
  const dist = resolve(__dirname, '../dist');
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    baseURL: process.env.BASE_URL, viewport: { width: 1280, height: 1000 },
  });
  const browser = await chromium.launch(); // login outside (see extension.spec.ts), hand over cookies
  const boot = await browser.newPage({ baseURL: process.env.BASE_URL });
  await login(boot, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(boot);
  await ctx.addCookies((await boot.context().storageState()).cookies);
  await browser.close();

  const t0 = Date.now();
  const log: string[] = [];
  let headersSaved = 0;
  let releaseRisk!: () => void;
  const bothHeaders = new Promise<void>((r) => (releaseRisk = r));
  const tabs = await Promise.all(['A', 'B'].map(async (name) => {
    const page = await ctx.newPage();
    const rec = record(token());
    page.on('request', (r) => { if (/\/iWrite\/coc\/(savePolicy|saveRisk|viewPolicy)/.test(r.url())) log.push(`${Date.now() - t0}ms ${name} ${r.method()} ${new URL(r.url()).pathname}`); });
    page.on('requestfinished', (r) => {
      if (/\/iWrite\/coc\/savePolicy/.test(r.url()) && r.method() === 'POST' && ++headersSaved === 2) releaseRisk();
    });
    await page.route('**/iWrite/coc/saveRisk*', async (route) => {
      log.push(`${Date.now() - t0}ms ${name} saveRisk HELD`);
      await Promise.race([bothHeaders, new Promise((r) => setTimeout(r, 30_000))]); // under the extension's 60 s watchdog
      log.push(`${Date.now() - t0}ms ${name} saveRisk released`);
      await route.continue();
    });
    page.on('dialog', (d) => d.accept()); // Run confirm
    await page.goto('/iWrite/coc/createNewCocPolicy');
    await page.locator('#coc-ext-host #fab').click();
    await page.locator('#coc-ext-host input[type=file]').setInputFiles(await makeXlsx(rec));
    await expect(page.locator('#coc-ext-host')).toContainText('1 valid row(s), 0 error(s)');
    await expect(page.locator('#coc-ext-host #post')).not.toBeChecked(); // never Post here
    return { name, page, rec };
  }));

  await Promise.all(tabs.map((t) => t.page.locator('#coc-ext-host #run').click())); // both start at once
  for (const t of tabs) await expect(t.page.locator('#coc-ext-host')).toContainText(/Finished|Stopped with an error/, { timeout: 240_000 });
  console.log('REQUEST ORDER\n' + log.join('\n'));

  const seen: { name: string; polno: string; plate: string }[] = [];
  for (const t of tabs) {
    console.log(`--- tab ${t.name} (plate ${t.rec.plateNumber}, engine ${t.rec.engineNumber})\n` + (await t.page.locator('#coc-ext-host .box').innerText()));
    const polno = (await t.page.locator(DETAILS.polno).inputValue().catch(() => '')).trim();
    const rows = await t.page.locator(DETAILS.rows).evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim() ?? '')));
    console.log(`tab ${t.name}: page shows policy ${polno}, vehicle rows: ${JSON.stringify(rows.map((c) => ({ plate: c[3], engine: c[5], chassis: c[6], coc: c[7] })))}`);
    seen.push({ name: t.name, polno, plate: rows[0]?.[3] ?? '' });
  }

  // Independent read: COC Module (read-only search) for each policy, fresh tab.
  const cm = await ctx.newPage();
  await cm.goto(CM.url);
  for (const s of seen.filter((x) => x.polno)) {
    for (const filter of ['WO', 'WA']) {
      await cm.selectOption(CM.field, 'polno');
      await cm.selectOption(CM.filter, filter);
      await cm.fill(CM.value, s.polno);
      await cm.click(CM.submit);
      await cm.waitForFunction(([sel, f, p]) => (document.querySelector(sel) as HTMLInputElement)?.value === f && (document.querySelector('#cocListResult')?.textContent ?? '').includes(p) || !!document.querySelector('#cocListResult tr.nodata'), [CM.filterUsed, filter, s.polno] as const).catch(() => {});
      const rows = await cm.$$eval(`${CM.gridRows}:not(${CM.noData})`, (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim())));
      const mine = rows.filter((c) => c[COC_GRID.polno] === s.polno);
      console.log(`COC Module ${filter} ${s.polno}: ${mine.length ? mine.map((c) => `plate ${c[COC_GRID.plate]}, coc ${c[COC_GRID.cocNo]}`).join('; ') : 'not listed'}`);
      if (mine.length) break;
    }
  }
  await ctx.close();

  for (const t of tabs) await expect(t.page.locator('#coc-ext-host')).toContainText('Finished: 1 of 1').catch(() => {});
  const [a, b] = seen;
  expect(a.polno, 'two different policies').not.toBe(b.polno);
  for (const [s, t] of [[a, tabs[0]], [b, tabs[1]]] as const) expect(s.plate, `tab ${s.name}'s policy holds its own car`).toBe(t.rec.plateNumber);
});
