// PLAN_PARALLEL phase 7, MOCKED (nothing printed): each tab of a parallel run verifies and prints its OWN rows, at the same
// time, into ONE BulkPrinting folder; the background merges; the lead tab adopts the merged result.
// State is injected the way the extension leaves it after posting: two tabs at step coc-module (one already-posted policy
// each, from e2e/policies.local.json) + the background's run record. Search in COC Module is real and read-only.
// Here both tabs share one iWrite session (they were not opened by par-start, so no per-tab session): verifyRow filters the
// grid by policy number, so a crossed search could only give 'not found', never a wrong 'verified'.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { printFolderName } from '../src/verify';
import { launchRealChrome } from './real-chrome';

interface Pol { polno: string; branch: string; prod: string; cocNo: string; authNo: string }
const pols: Pol[] = existsSync(join(__dirname, 'policies.local.json')) ? JSON.parse(readFileSync(join(__dirname, 'policies.local.json'), 'utf8')) : [];
test.skip(pols.length < 2, 'needs e2e/policies.local.json (npx tsx scripts/lookup-policies.ts <polno> <polno>)');

const FAKE_PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

test('MOCKED: 2 tabs print their own rows at once into one folder, lead adopts the merge', async () => {
  const rc = await launchRealChrome(9480);
  try {
    const posts: string[] = [];
    await rc.ctx.route('**/iWrite/printCoc', (r) => { posts.push(r.request().method()); return r.fulfill({ status: 200, contentType: 'application/pdf', body: FAKE_PDF }); });
    const print = { enabled: true, letterhead: 'N', blankDates: 'N' };
    const folder = printFolderName(new Date());
    const row = (p: Pol) => ({ header: { branch: p.branch, prod: p.prod }, risk: { authNo: p.authNo } });
    const ids = () => rc.sw.evaluate(async () => (await chrome.tabs.query({ url: '*://*/iWrite/generateCsv*' })).map((t) => t.id!));

    const open = async () => { const p = await rc.ctx.newPage(); await p.goto(`${process.env.BASE_URL}/iWrite/generateCsv`); return p; };
    const a = await open();
    const [idA] = await ids();
    const b = await open();
    const idB = (await ids()).find((i) => i !== idA)!;

    await rc.sw.evaluate((run) => chrome.storage.session.set({ 'coc-par-run': run }), {
      id: 't1', leadTabId: idA, rows: pols.slice(0, 2).map(row), post: true, print, startedAt: Date.now(), stop: false, printFolder: folder,
      tabs: [{ tabId: idA, k: 0, rowNos: [1], claimed: true }, { tabId: idB, k: 1, rowNos: [2], claimed: true }],
    });
    const inject = (p: Page, k: number) => p.evaluate((s) => sessionStorage.setItem('coc-ext-run', JSON.stringify(s)), {
      rows: [row(pols[k])], rowNos: [k + 1], par: 't1', printFolder: folder, i: 1, step: 'coc-module', post: true, nextClicks: 0, polno: '',
      results: [{ row: k + 1, polno: pols[k].polno, cocNo: pols[k].cocNo, status: 'posted', note: 'posted' }],
      status: 'running', print, v: 0, startedAt: Date.now(),
    });
    await inject(a, 0);
    await inject(b, 1);
    await Promise.all([a.reload(), b.reload()]); // both tabs verify + print at the same time

    const st = (p: Page) => p.evaluate(() => JSON.parse(sessionStorage.getItem('coc-ext-run') ?? 'null')).catch(() => null);
    await expect.poll(async () => { const s = await st(a); return !!s && !s.par && s.status !== 'running'; }, { timeout: 120_000, intervals: [1000] }).toBe(true);
    const merged = await st(a);
    console.log('MERGED', merged.status, JSON.stringify(merged.results.map((r: any) => [r.row, r.polno, r.verify, r.print, r.file, r.t])), merged.error ?? '');
    console.log('TAB B', (await st(b))?.status);
    expect(merged.status).toBe('done');
    expect(merged.results.map((r: any) => r.row)).toEqual([1, 2]);
    for (const r of merged.results) expect(r).toMatchObject({ verify: 'verified', print: 'saved' });

    const want = pols.slice(0, 2).map((p) => `COC_${p.cocNo}_${p.branch}-${p.prod}-${p.polno}.pdf`).sort();
    expect(readdirSync(join(rc.downloads, folder)).filter((f) => f.endsWith('.pdf')).sort()).toEqual(want);
    expect(readdirSync(rc.downloads)).toEqual([folder]); // one folder for the whole run
    expect(posts).toEqual(['POST', 'POST']); // one print request per policy, never twice
    expect(await rc.sw.evaluate(async () => (await chrome.storage.session.get('coc-par-run'))['coc-par-run'] ?? null)).toBeNull(); // lead cleared it
  } finally {
    await rc.close();
  }
});
