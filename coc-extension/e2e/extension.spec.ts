import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import writeExcelFile from 'write-excel-file/node';
import { login, openNewCoc } from '../../src/flows';
import { COLUMNS, parsePolicies } from '../src/excel';

// Each run that passes Next saves REAL policies. Post only with EXT_POST=true, set by the developer for that run.
const POST = process.env.EXT_POST === 'true';
const token = () => (Date.now().toString(36) + Math.random().toString(36).slice(2)).toUpperCase();

function record(t: string): Record<string, string> {
  return {
    branch: 'AL', prod: 'PTP', paymentPlan: 'O', assuredName1: 'DABS EXT TEST', address1: 'Add1', address2: 'Add2',
    province: 'Abra', postal: 'Abra-BANGUED', contactType: 'H', contactNumber: '09121231234',
    agentBranch: 'AL', agentSearch: 'FLORES', agentCode: '10000141',
    coverType: '07', authNo: '', regType: 'N', mvType: 'C', taxType: '1', mvPremType: '1', plateNumber: `P${t.slice(-8)}`, manufacturer: 'TOYOTA', makeModel: 'TOYOTA ALTIS',
    engineCapacity: 'L', bodyType: '150', color: 'RED', yearModel: '2023', seats: '5',
    engineNumber: `E${t.slice(-8)}`, vehicleType: '1', chassisNumber: `C${t.slice(-8)}`, mvFileNumber: `M${t.slice(-8)}`,
  };
}

async function makeXlsx(recs: Record<string, string>[]) {
  const data = [COLUMNS.map((c) => ({ value: c })), ...recs.map((r) => COLUMNS.map((c) => ({ value: r[c] ?? '', type: String })))];
  const file = join(mkdtempSync(join(tmpdir(), 'coc-ext-')), 'policies.xlsx');
  writeFileSync(file, await writeExcelFile([{ data, sheet: 'Policies' }]).toBuffer());
  return file;
}

let ctx: BrowserContext;
let page: Page;

test.beforeAll(async () => {
  const dist = resolve(__dirname, '../dist');
  ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', // new headless: supports extensions (headless shell does not)
    headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    baseURL: process.env.BASE_URL,
    viewport: { width: 1280, height: 1000 },
  });
  // The iInsure menu click does nothing in a persistent context (extensions need one), so log in with a
  // normal browser and hand its session cookies over. The extension never sees credentials.
  const browser = await chromium.launch();
  const bootstrap = await browser.newPage({ baseURL: process.env.BASE_URL });
  await login(bootstrap, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(bootstrap);
  await ctx.addCookies((await bootstrap.context().storageState()).cookies);
  await browser.close();
  page = await ctx.newPage();
  await page.goto('/iWrite/coc/createNewCocPolicy');
  await expect(page.locator('#cocHeaderForm')).toBeVisible();
});
test.afterAll(() => ctx?.close());

test('invalid file is rejected before anything is saved', async () => {
  await page.locator('#coc-ext-host #fab').click();
  const bad = { ...record(token()), authNo: '123' };
  await page.locator('#coc-ext-host input[type=file]').setInputFiles(await makeXlsx([bad]));
  await expect(page.locator('#coc-ext-host')).toContainText('authNo must be exactly 12 characters');
  await expect(page.locator('#coc-ext-host #run')).toBeDisabled();
  await page.locator('#coc-ext-host #close').click();
});

// Branch 'ZZ' does not exist, so every row fails at the first field, before Next: nothing is saved. Each row is tried 3 times
// (fillHeader is harmless to repeat), then skipped; the 3rd failed row in a row stops posting (row 4 never runs).
test('failing rows are retried, skipped, and 3 in a row stop posting (nothing saved)', async () => {
  test.setTimeout(240_000);
  const row = { header: { branch: 'ZZ', prod: 'PTP' }, risk: {} };
  const fake = { rows: [row, row, row, row], i: 0, step: 'header', post: false, nextClicks: 0, polno: '', results: [], status: 'running', print: { enabled: false } };
  await page.evaluate((s) => sessionStorage.setItem('coc-ext-run', JSON.stringify(s)), fake);
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!).status), { timeout: 200_000 }).not.toBe('running');
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!));
  expect(s.status).toBe('error');
  expect(s.error).toMatch(/^Stopped posting: 3 rows in a row failed; the 1 row\(s\) after row 3 were not run\. Row 3: /);
  expect(s.results.map((r: any) => [r.row, r.status, r.polno])).toEqual([[1, 'failed', ''], [2, 'failed', ''], [3, 'failed', '']]);
  for (const r of s.results) expect(r.note).toMatch(/option .*ZZ.* \(3 tries\)$/);
  await page.locator('#coc-ext-host #clear').click();
});

// Agent 99999999 does not exist: fillHeader fails at the last field (before Next: nothing saved), so it is tried 3 times and
// each try selects the province again. The Post Code must survive that (0.3.0 run: "Please Select Post Code" after a retry).
test('retried header keeps its Post Code (nothing saved)', async () => {
  test.setTimeout(180_000);
  const rec: Record<string, string> = { ...record(token()), agentCode: '99999999' };
  const { rows, errors } = parsePolicies([[...COLUMNS], COLUMNS.map((c) => rec[c] ?? '')]);
  expect(errors).toEqual([]);
  const fake = { rows, i: 0, step: 'header', post: false, nextClicks: 0, polno: '', results: [], status: 'running', print: { enabled: false } };
  await page.evaluate((s) => sessionStorage.setItem('coc-ext-run', JSON.stringify(s)), fake);
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!).status), { timeout: 150_000 }).not.toBe('running');
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!));
  expect(s.results[0].note).toMatch(/agent 99999999 .*\(3 tries\)$/);
  await page.waitForTimeout(1000); // let any late province AJAX land
  expect(await page.locator('#postal option:checked').textContent()).toBe('Abra-BANGUED'); // the page stays: last row, no reload
  await page.locator('#coc-ext-host #clear').click();
});

test('interrupted row is skipped and never re-runs a step', async () => {
  const fake = { rows: [], i: 0, step: 'header-submitted', post: false, nextClicks: 1, polno: '', results: [], status: 'running', print: { enabled: false } };
  await page.evaluate((s) => sessionStorage.setItem('coc-ext-run', JSON.stringify(s)), fake);
  await page.reload();
  await expect(page.locator('#coc-ext-host')).toContainText('Interrupted');
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!));
  expect(s).toMatchObject({ status: 'done', step: 'header-submitted', nextClicks: 0 }); // skipped: no Next re-clicked
  expect(s.results).toMatchObject([{ row: 1, status: 'failed' }]);
  await page.locator('#coc-ext-host #clear').click();
  await expect(page.locator('#coc-ext-host #fab')).toBeVisible();
});

test(`upload ${POST ? 'and POST' : '(no Post)'} 2 policies`, async () => {
  const t = token();
  const second = token();
  const file = await makeXlsx([record(t), record(second)]);
  await page.locator('#coc-ext-host #fab').click();
  await page.locator('#coc-ext-host input[type=file]').setInputFiles(file);
  await expect(page.locator('#coc-ext-host')).toContainText('2 valid row(s), 0 error(s)');
  if (POST) await page.locator('#coc-ext-host #post').check();
  page.once('dialog', (d) => d.accept());
  await page.locator('#coc-ext-host #run').click();
  await expect(page.locator('#coc-ext-host')).toContainText(/Finished|Stopped with an error/, { timeout: 240_000 });
  console.log(await page.locator('#coc-ext-host .box').innerText());
  await expect(page.locator('#coc-ext-host')).toContainText('Finished: 2 of 2');
  await expect(page.locator('#coc-ext-host')).toContainText(POST ? 'posted' : 'saved, not posted');
});
