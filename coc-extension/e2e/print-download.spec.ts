// Phase 6 (Approach B): verify -> print -> page-hook captures the PDF -> background saves it. No tab is opened.
// Test 1 MOCKS /iWrite/printCoc (Playwright answers it; nothing reaches the server, nothing is printed).
// Test 2 PRINTS ONE REAL COC. Gated: PRINT_E2E=true, only after Dabs approves the run. No new policy is posted: run state is injected
// for an already-posted policy and the page is opened on the COC Module (the same state nextRow() leaves behind).
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { login, openNewCoc } from '../../src/flows';

const POLNO = '100470960', COC = '091000008218161', AUTH = '712315912311';

const FAKE_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

for (const mock of [true, false]) {
test(mock ? 'MOCKED print: file saved, no tab, one POST' : 'REAL print: file saved, no tab', async () => {
  test.skip(!mock && process.env.PRINT_E2E !== 'true', 'prints a real COC: needs PRINT_E2E=true and approval');
  const dist = resolve(__dirname, '../dist');
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    ignoreDefaultArgs: ['--disable-popup-blocking'], // realistic popup blocker
    baseURL: process.env.BASE_URL,
  });
  const browser = await chromium.launch();
  const bootstrap = await browser.newPage({ baseURL: process.env.BASE_URL });
  await login(bootstrap, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(bootstrap);
  await ctx.addCookies((await bootstrap.context().storageState()).cookies);
  await browser.close();

  const posts: string[] = [];
  if (mock) await ctx.route('**/iWrite/printCoc', (r) => { posts.push(r.request().method()); return r.fulfill({ status: 200, contentType: 'application/pdf', body: FAKE_PDF }); });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  // Playwright renames every download to a GUID, so record what the extension ASKS Chrome to save as.
  await sw.evaluate(() => {
    const orig = chrome.downloads.download.bind(chrome.downloads);
    (self as any).asked = [];
    (chrome.downloads as any).download = (o: any) => { (self as any).asked.push(o); return orig(o); };
  });
  const page = await ctx.newPage();
  await page.goto('/iWrite/generateCsv');
  await page.evaluate(([polno, coc, auth]) => sessionStorage.setItem('coc-ext-run', JSON.stringify({
    rows: [{ header: { branch: 'AL', prod: 'PTP' }, risk: { authNo: auth } }], i: 1, step: 'coc-module', post: true, nextClicks: 0, polno: '',
    results: [{ row: 1, polno, cocNo: coc, status: 'posted', note: 'posted' }], status: 'running',
    print: { enabled: true, letterhead: 'N', blankDates: 'N' }, v: 0,
  })), [POLNO, COC, AUTH]);
  await page.reload(); // the content script resumes the run on load

  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!).status), { timeout: 90_000 }).not.toBe('running');
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!));
  console.log('RESULT', JSON.stringify(s.results), s.error ?? '');
  expect(s.results[0]).toMatchObject({ verify: 'verified', print: 'saved' });

  const [dl] = await sw.evaluate(() => chrome.downloads.search({ orderBy: ['-startTime'], limit: 1 }));
  console.log('DOWNLOAD', dl.filename, dl.mime, dl.fileSize);
  expect(existsSync(dl.filename)).toBe(true);
  expect(readFileSync(dl.filename).subarray(0, 4).toString()).toBe('%PDF');
  const asked = await sw.evaluate(() => (self as any).asked as { filename: string; saveAs: boolean; conflictAction: string; url: string }[]);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ filename: `COC_${COC}_AL-PTP-${POLNO}.pdf`, saveAs: false, conflictAction: 'uniquify' });
  expect(asked[0].url).toMatch(/^data:application\/pdf;base64,/);
  expect(ctx.pages().filter((p) => p.url().includes('/iWrite/printCoc'))).toHaveLength(0); // no print tab
  if (mock) { expect(posts).toEqual(['POST']); await sw.evaluate((id) => chrome.downloads.removeFile(id), dl.id); } // leave no fake file behind
  await ctx.close();
});
}

// MOCKED: the server answers the print with an HTML page (as 4 rows of the 2026-12-22 100-row run did); its text must reach the row.
test('MOCKED print returns HTML 3 times: row fails with the page text, nothing saved', async () => {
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
  let posts = 0;
  await ctx.route('**/iWrite/printCoc', (r) => (posts++, r.fulfill({ status: 200, contentType: 'text/html;charset=ISO-8859-1',
    body: '<html><head><title>Error</title><script>var x = 1;</script></head><body><h1>Struts Problem Report</h1>\n<p>No result defined</p></body></html>' })));
  const page = await ctx.newPage();
  await page.goto('/iWrite/generateCsv');
  await page.evaluate(([polno, coc, auth]) => sessionStorage.setItem('coc-ext-run', JSON.stringify({
    rows: [{ header: { branch: 'AL', prod: 'PTP' }, risk: { authNo: auth } }], i: 1, step: 'coc-module', post: true, nextClicks: 0, polno: '',
    results: [{ row: 1, polno, cocNo: coc, status: 'posted', note: 'posted' }], status: 'running',
    print: { enabled: true, letterhead: 'N', blankDates: 'N' }, v: 0,
  })), [POLNO, COC, AUTH]);
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!).status), { timeout: 90_000 }).not.toBe('running');
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!));
  expect(s.results[0].print).toBe('failed: printCoc returned text/html;charset=ISO-8859-1, not a PDF: Error Struts Problem Report No result defined (3 tries)');
  expect(s.results[0].file).toBeUndefined();
  expect(posts).toBe(3);
  await ctx.close();
});
