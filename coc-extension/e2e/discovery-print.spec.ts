// Phase 5 discovery (plan 6.3). PRINTS ONE REAL COC. Only runs with DISCOVERY_PRINT=true, after Dabs's approval.
// Prints exactly once; never re-submits. Response body goes to OUT (outside the repo).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';
import { login, openNewCoc } from '../../src/flows';

const POLNO = '100470960';
const OUT = process.env.DISCOVERY_OUT!;
test.skip(process.env.DISCOVERY_PRINT !== 'true' || !OUT, 'needs DISCOVERY_PRINT=true and DISCOVERY_OUT');

test('discovery: print one COC and record what happens', async () => {
  const dist = resolve(__dirname, '../dist');
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    ignoreDefaultArgs: ['--disable-popup-blocking'], // realistic: let the popup blocker act
    acceptDownloads: true, baseURL: process.env.BASE_URL,
  });
  const browser = await chromium.launch();
  const bootstrap = await browser.newPage({ baseURL: process.env.BASE_URL });
  await login(bootstrap, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(bootstrap);
  await ctx.addCookies((await bootstrap.context().storageState()).cookies);
  await browser.close();

  const log: Record<string, unknown> = { requests: [], newPages: [], downloads: [], dialogs: [] };
  const opened: Page[] = [];
  // Wrap window.print in every page/frame so an automatic print() call is recorded, not shown.
  await ctx.addInitScript(() => { const w = window as any; const n = w.print; w.print = () => { (w.__printCalls = (w.__printCalls || 0) + 1); }; w.__origPrint = n; });
  ctx.on('request', (r) => { if (/printCoc/.test(r.url())) (log.requests as unknown[]).push({ method: r.method(), url: r.url(), fields: [...new URLSearchParams(r.postData() ?? '').keys()] }); });
  ctx.on('response', async (r) => {
    if (!/printCoc/.test(r.url())) return;
    const h = await r.allHeaders();
    const n = ((log.responses as unknown[]) ??= []).length; // one entry per response: the POST and any later GET
    const entry: Record<string, unknown> = { n, method: r.request().method(), status: r.status(), headers: h };
    (log.responses as unknown[]).push(entry);
    try { const b = await r.body(); writeFileSync(join(OUT, `response-${n}.bin`), b); entry.bytes = b.length; entry.head = b.subarray(0, 8).toString('latin1'); } catch (e) { entry.bodyError = String(e); }
  });
  const page = await ctx.newPage(); // created before the listener so the opener is not counted as a new tab
  ctx.on('page', (p) => { opened.push(p); (log.newPages as unknown[]).push({ url: p.url() }); p.on('download', (d) => { (log.downloads as unknown[]).push({ name: d.suggestedFilename() }); void d.saveAs(join(OUT, 'download-' + d.suggestedFilename())); }); p.on('dialog', (d) => { (log.dialogs as unknown[]).push({ type: d.type(), msg: d.message() }); void d.dismiss(); }); });

  page.on('download', (d) => { (log.downloads as unknown[]).push({ name: d.suggestedFilename(), onOpener: true }); void d.saveAs(join(OUT, 'download-' + d.suggestedFilename())); });
  await page.goto('/iWrite/generateCsv');
  await expect(page.locator('#fieldToSearch')).toBeVisible();
  const { build } = await import('esbuild');
  const bundle = await build({ entryPoints: ['src/dom.ts'], bundle: true, format: 'iife', globalName: 'cocDom', write: false });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const before = await page.evaluate(async (p) => { const d = (window as any).cocDom; const rows = await d.searchCoc(p, 'WA'); await d.openPrintDialog(rows[0]); d.setPrintOptions({ letterhead: 'N', blankDates: 'N' }); return rows.map(({ tr, ...r }: any) => r); }, POLNO);
  log.gridBefore = before;
  expect(before).toHaveLength(1);

  // THE ONE PRINT.
  await page.evaluate(() => (window as any).cocDom.submitPrintDialog());
  await page.waitForTimeout(8000);

  for (const [i, p] of opened.entries()) {
    const info: Record<string, unknown> = { url: p.url(), closed: p.isClosed() };
    if (!p.isClosed()) {
      info.title = await p.title().catch(() => null);
      info.printCalls = await p.evaluate(() => (window as any).__printCalls ?? 0).catch(() => null);
      info.contentType = await p.evaluate(() => document.contentType).catch(() => null);
      info.bodyStart = await p.evaluate(() => document.body?.innerText?.slice(0, 120) ?? null).catch(() => null);
      info.extensionHostPresent = await p.evaluate(() => !!document.getElementById('coc-ext-host')).catch(() => null);
      info.sessionRunState = await p.evaluate(() => sessionStorage.getItem('coc-ext-run') !== null).catch(() => null);
    }
    (log.newPages as any)[i] = info;
  }
  log.openerStillOnGenerateCsv = page.url().includes('/iWrite/generateCsv');
  log.autoConfirmFlagCleared = await page.evaluate(() => document.documentElement.dataset.cocAutoConfirm ?? null);
  // Does printing change the COC Module grid? (read-only search)
  await page.evaluate(() => { document.querySelectorAll('.ui-dialog').forEach(() => {}); });
  log.gridAfter = await page.evaluate(async (p) => (await (window as any).cocDom.searchCoc(p, 'WA')).map(({ tr, ...r }: any) => r), POLNO).catch((e) => String(e));
  console.log('DISCOVERY ' + JSON.stringify(log, null, 1));
  writeFileSync(join(OUT, 'log.json'), JSON.stringify(log, null, 1));
  await ctx.close();
});
