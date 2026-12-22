// Phase 7 (debug/e2e only, no UI): verify + print for ALREADY-POSTED policies, no new Post. Run state is injected the way
// nextRow() leaves it. Policies come from e2e/policies.local.json (gitignored; made by scripts/lookup-policies.ts).
// MOCKED tests: Playwright answers /iWrite/printCoc with a fake PDF (nothing printed). REAL tests: PRINT_E2E=true only.
// Downloads keep their real names here (see real-chrome.ts), so the folder and file names are observed for real.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { printFolderName } from '../src/verify';
import { launchRealChrome } from './real-chrome';

interface Pol { polno: string; branch: string; prod: string; cocNo: string; authNo: string }
const pols: Pol[] = existsSync(join(__dirname, 'policies.local.json')) ? JSON.parse(readFileSync(join(__dirname, 'policies.local.json'), 'utf8')) : [];
test.skip(pols.length < 2, 'needs e2e/policies.local.json (npx tsx scripts/lookup-policies.ts <polno> <polno>)');

const FAKE_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
let port = 9400;

for (const mock of [true, false]) {
  for (const batch of [true, false]) {
    test(`${mock ? 'MOCKED' : 'REAL'} ${batch ? '2 policies -> one BulkPrinting folder' : '1 policy -> Downloads root'}`, async () => {
      test.skip(!mock && process.env.PRINT_E2E !== 'true', 'prints real COCs: needs PRINT_E2E=true and approval');
      const use = batch ? pols.slice(0, 2) : pols.slice(0, 1);
      const chrome = await launchRealChrome(port++);
      try {
        const posts: string[] = [];
        const spans: [number, number][] = []; // [start, end] of each POST
        // 1st POST gets an HTML page (page-hook must POST again); the rest a PDF after 3 s, so overlapping prints are visible.
        if (mock) await chrome.ctx.route('**/iWrite/printCoc', async (r) => {
          posts.push(r.request().method());
          if (posts.length === 1) return r.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>busy</body></html>' });
          const start = Date.now();
          await new Promise((ok) => setTimeout(ok, 3000));
          spans.push([start, Date.now()]);
          return r.fulfill({ status: 200, contentType: 'application/pdf', body: FAKE_PDF });
        });
        const page = await chrome.ctx.newPage();
        await page.goto(`${process.env.BASE_URL}/iWrite/generateCsv`);
        const folder = batch ? printFolderName(new Date()) : undefined; // nextRow() does this for 2+ rows
        await page.evaluate(([list, folder]) => sessionStorage.setItem('coc-ext-run', JSON.stringify({
          rows: (list as Pol[]).map((p) => ({ header: { branch: p.branch, prod: p.prod }, risk: { authNo: p.authNo } })),
          i: (list as Pol[]).length, step: 'coc-module', post: true, nextClicks: 0, polno: '',
          results: (list as Pol[]).map((p, n) => ({ row: n + 1, polno: p.polno, cocNo: p.cocNo, status: 'posted', note: 'posted' })),
          status: 'running', print: { enabled: true, letterhead: 'N', blankDates: 'N' }, v: 0, printFolder: folder,
        })), [use, folder] as const);
        await page.reload();
        await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!).status), { timeout: 120_000 }).not.toBe('running');
        const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run')!));
        console.log('RESULT', JSON.stringify(s.results.map((r: any) => [r.polno, r.verify, r.print, r.file])), s.error ?? '');
        for (const r of s.results) expect(r).toMatchObject({ verify: 'verified', print: 'saved' });

        const dir = folder ? join(chrome.downloads, folder) : chrome.downloads;
        const want = use.map((p) => `COC_${p.cocNo}_${p.branch}-${p.prod}-${p.polno}.pdf`).sort();
        const got = readdirSync(dir).filter((f) => f.endsWith('.pdf')).sort();
        expect(got).toEqual(want);
        for (const f of got) expect(readFileSync(join(dir, f)).subarray(0, 4).toString()).toBe('%PDF');
        if (folder) expect(readdirSync(chrome.downloads)).toEqual([folder]); // nothing else in Downloads root
        expect(s.results.map((r: any) => r.file).sort()).toEqual(want.map((f) => (folder ? `${folder}/${f}` : f)));
        if (mock) {
          expect(posts).toEqual([...use.map(() => 'POST'), 'POST']); // one retry after the HTML reply
          if (batch) expect(spans[1][0]).toBeLessThan(spans[0][1]); // 2nd print's POST started before the 1st PDF came back
          console.log('PRINT DIALOG VISIBLE AT END', await page.evaluate(() => { const d = document.querySelector('#printNoticeDialog'); return !!d && d.getClientRects().length > 0; }));
        }
        expect(chrome.ctx.pages().filter((p) => p.url().includes('/iWrite/printCoc'))).toHaveLength(0);
        rmSync(chrome.downloads, { recursive: true, force: true });
      } finally {
        await chrome.close();
      }
    });
  }
}
