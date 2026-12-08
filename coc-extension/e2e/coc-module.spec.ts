// Phase 2: read-only checks on the live COC Module. Searches, opens the print dialog, sets options, CANCELS.
// Never calls submitPrintDialog(): nothing is printed.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { login, openNewCoc } from '../../src/flows';

const POLNO = '100470960'; // already posted, has Auth No 712315912311 (plan section 8)
const AUTH = '712315912311';

let ctx: BrowserContext;
let page: Page;
const extraPages: string[] = [];

test.beforeAll(async () => {
  const dist = resolve(__dirname, '../dist');
  ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', // new headless: supports extensions (the headless shell does not)
    headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    baseURL: process.env.BASE_URL,
  });
  const browser = await chromium.launch();
  const bootstrap = await browser.newPage({ baseURL: process.env.BASE_URL });
  await login(bootstrap, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(bootstrap); // creates the /iWrite session cookie
  await ctx.addCookies((await bootstrap.context().storageState()).cookies);
  await browser.close();
  page = await ctx.newPage();
  ctx.on('page', (p) => extraPages.push(p.url())); // a print would open a new tab
  await page.goto('/iWrite/generateCsv'); // direct navigation (Phase 0 item 7)
  await expect(page.locator('#fieldToSearch')).toBeVisible();
  const bundle = await build({ entryPoints: ['src/dom.ts'], bundle: true, format: 'iife', globalName: 'cocDom', write: false });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
});
test.afterAll(() => ctx?.close());

test('WA finds the policy, WO finds nothing', async () => {
  const wa = await page.evaluate((p) => (window as any).cocDom.searchCoc(p, 'WA').then((r: any[]) => r.map(({ tr, ...x }) => x)), POLNO);
  console.log('WA rows:', JSON.stringify(wa)); // lets us confirm what Branch/Product cells really hold
  expect(wa).toHaveLength(1);
  expect(wa[0].authNo).toBe(AUTH);
  const wo = await page.evaluate((p) => (window as any).cocDom.searchCoc(p, 'WO').then((r: any[]) => r.length), POLNO);
  expect(wo).toBe(0);
  expect(page.url()).toContain('/iWrite/generateCsv'); // no reload happened
});

test('print dialog opens, options set, cancelled: nothing printed', async () => {
  const opts = await page.evaluate(async (p) => {
    const d = (window as any).cocDom;
    const rows = await d.searchCoc(p, 'WA');
    await d.openPrintDialog(rows[0]);
    d.setPrintOptions({ letterhead: 'Y', blankDates: 'Y' });
    const out = {
      letterhead: (document.querySelector('#letterheadValidation') as HTMLSelectElement).value,
      blank: (document.querySelector('#dateValidation') as HTMLSelectElement).value,
      key: (document.querySelector('#policyNumberId') as HTMLInputElement).value,
      autoConfirm: document.documentElement.dataset.cocAutoConfirm ?? null,
    };
    d.cancelPrintDialog();
    return out;
  }, POLNO);
  console.log('dialog state:', JSON.stringify(opts));
  expect(opts).toMatchObject({ letterhead: 'Y', blank: 'Y', autoConfirm: null });
  expect(opts.key).toContain(POLNO);
  await expect(page.locator('#printNoticeDialog')).toBeHidden();
  expect(extraPages).toEqual([]); // no new tab = no print
});
