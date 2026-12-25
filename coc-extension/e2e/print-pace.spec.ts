// REAL prints, no posting: the hidden printer reprints already-posted TEST policies, to measure the print server's pace.
// Only for a run Dabs approved: PACE_E2E=true FROM=<state.json of a bench-live run> COUNT=40 OUT=<file> (PRINTS_AT_ONCE is whatever dist/ was built with).
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { login } from '../../src/flows';
import type { ParRun } from '../src/parallel';
import type { RunState } from '../src/state';
import { launchHidden } from './hidden-chrome';

test.skip(process.env.PACE_E2E !== 'true', 'prints real COCs: needs PACE_E2E=true and approval');

test('REAL: hidden printer pace', async () => {
  test.setTimeout(1_200_000);
  const atOnce = Number(/PRINTS_AT_ONCE = (\d+)/.exec(readFileSync(resolve(__dirname, '../dist/content.js'), 'utf8'))![1]);
  const src = (JSON.parse(readFileSync(process.env.FROM!, 'utf8')) as RunState).results.filter((r) => r.status === 'posted' && r.authNo);
  const from = Number(process.env.SKIP ?? 0);
  const results = src.slice(from, from + Number(process.env.COUNT ?? 40)).map((r, i) => ({ row: i + 1, polno: r.polno, cocNo: r.cocNo, authNo: r.authNo, status: 'posted' as const, note: '' }));
  const c = await launchHidden(null, 9497, 95);
  try {
    const browser = await chromium.launch();
    const boot = await browser.newPage({ baseURL: process.env.BASE_URL });
    let handover = '';
    boot.on('request', (r) => { if (/\/iWrite\/main\?/.test(r.url())) handover = r.url(); });
    await login(boot, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
    await browser.close();
    await c.lead.send('Page.navigate', { url: handover });
    await expect.poll(() => c.sw.run<number>(`chrome.storage.session.get('coc-sessions').then((x) => x['coc-sessions']?.ids.length ?? 0)`), { timeout: 40_000 }).toBeGreaterThan(0);
    const run = { id: 'pace', leadTabId: -5, rows: results.map(() => ({ header: { branch: 'AL', prod: 'PTP' }, risk: { authNo: '' } })), post: true, startedAt: Date.now(), stop: false, printFolder: 'pace',
      print: { enabled: true, letterhead: 'N', blankDates: 'N' }, printer: { restarts: 0, jobs: {} },
      tabs: [{ tabId: -5, k: 0, rowNos: [], claimed: true, progress: { status: 'done', i: 0, n: 0, step: 'header', polno: '', results } }] };
    await c.sw.run(`(async () => {
      const o = 'http://172.16.29.243', id = (await chrome.storage.session.get('coc-sessions'))['coc-sessions'].ids[0];
      const action = { type: 'modifyHeaders', requestHeaders: [{ header: 'cookie', operation: 'set', value: 'JSESSIONID=' + id }], responseHeaders: [{ header: 'set-cookie', operation: 'remove' }] };
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1, 2], addRules: [
        { id: 1, action, condition: { tabIds: [-1], urlFilter: '|' + o + '/iWrite/', resourceTypes: ['sub_frame'] } },
        { id: 2, action, condition: { tabIds: [-1], urlFilter: '|' + o + '/iWrite/', resourceTypes: ['script', 'stylesheet', 'image', 'xmlhttprequest', 'other'], initiatorDomains: ['172.16.29.243'] } }] });
      await chrome.storage.session.set({ 'coc-par-run': ${JSON.stringify(run)} });
      await chrome.offscreen.createDocument({ url: 'printer.html?origin=' + encodeURIComponent(o), reasons: ['IFRAME_SCRIPTING'], justification: 'pace test' });
    })()`);
    const t0 = Date.now();
    let r: ParRun | null = null;
    await expect.poll(async () => { r = await c.sw.run<ParRun>(`chrome.storage.session.get('coc-par-run').then((x) => x['coc-par-run'])`); return !!r.merged; }, { timeout: 1_000_000, intervals: [500] }).toBe(true);
    const seconds = (Date.now() - t0) / 1000;
    const jobs = Object.values(r!.printer!.jobs);
    const first = jobs.filter((j) => j.tries === 1).map((j) => j.t.pdf! / 1000).sort((a, b) => a - b);
    const dir = join(c.downloads, 'pace');
    const wrong = readdirSync(dir).filter((f) => !execFileSync('pdftotext', ['-layout', join(dir, f), '-']).toString().includes(/COC_(\d+)_/.exec(f)![1])).length;
    const sum = { atOnce, prints: jobs.length, saved: jobs.filter((j) => j.print === 'saved').length, wrong, seconds: Math.round(seconds), secondsPerPrint: +(seconds / jobs.length).toFixed(2),
      unanswered: jobs.reduce((n, j) => n + j.tries - 1, 0), pdfMedian: first[Math.floor(first.length / 2)], pdfMax: first[first.length - 1], tries: jobs.map((j) => j.tries).join(''), errors: [...new Set(jobs.map((j) => j.error).filter(Boolean))] };
    console.log(JSON.stringify(sum));
    appendFileSync(process.env.OUT!, JSON.stringify(sum) + '\n');
    expect(sum.saved).toBe(results.length);
  } finally {
    c.close();
  }
});
