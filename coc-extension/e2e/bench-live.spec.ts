// REAL run on iWrite: POSTS and PRINTS `ROWS` policies in `TABS` tabs and records the times. Final, uses up auth numbers.
// Only for a run Dabs approved: BENCH_E2E=true TABS=3 ROWS=10 OUT=<dir> npx playwright test -c playwright.config.ts e2e/bench-live.spec.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import writeExcelFile from 'write-excel-file/node';
import { login } from '../../src/flows';
import { COLUMNS } from '../src/excel';
import { toCsv, type RunState } from '../src/state';
import { launchHidden } from './hidden-chrome';

test.skip(process.env.BENCH_E2E !== 'true', 'posts and prints real policies: needs BENCH_E2E=true and approval');
const ROWS = Number(process.env.ROWS ?? 10), TABS = Number(process.env.TABS ?? 3);
const token = () => (Date.now().toString(36) + Math.random().toString(36).slice(2)).toUpperCase().slice(-8);
const record = (n: number, t = token()): Record<string, string> => ({ // same values as scripts/make-sample.ts
  branch: 'AL', prod: 'PTP', paymentPlan: 'O', assuredName1: `SAMPLE TEST ${n}`, address1: 'Add1', address2: 'Add2',
  province: 'Abra', postal: 'Abra-BANGUED', contactType: 'H', contactNumber: '09121231234', agentBranch: 'AL', agentSearch: 'FLORES', agentCode: '10000141',
  coverType: '07', authNo: '', regType: 'N', mvType: 'C', taxType: '1', mvPremType: '1', plateNumber: `P${t}`, manufacturer: 'TOYOTA', makeModel: 'TOYOTA ALTIS',
  engineCapacity: 'L', bodyType: '150', color: 'RED', yearModel: '2023', seats: '5', engineNumber: `E${t}`, vehicleType: '1', chassisNumber: `C${t}`, mvFileNumber: `M${t}`,
});

test(`REAL: ${ROWS} rows in ${TABS} tab(s), Post + print`, async () => {
  test.setTimeout(3_600_000);
  const out = join(process.env.OUT!, `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${TABS}tab`);
  mkdirSync(out, { recursive: true });
  const recs = Array.from({ length: ROWS }, (_, i) => record(i + 1));
  const file = join(out, 'policies.xlsx');
  writeFileSync(file, await writeExcelFile([{ data: [COLUMNS.map((c) => ({ value: c })), ...recs.map((r) => COLUMNS.map((c) => ({ value: r[c] ?? '', type: String })))], sheet: 'Policies' }]).toBuffer());

  const c = await launchHidden(null, 9495, 97);
  try {
    const browser = await chromium.launch(); // the menu click does nothing in the extension's test browser: log in here, open the handover link there
    const boot = await browser.newPage({ baseURL: process.env.BASE_URL });
    let handover = '';
    boot.on('request', (r) => { if (/\/iWrite\/main\?/.test(r.url())) handover = r.url(); });
    await login(boot, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
    await browser.close();
    expect(handover !== '', 'handover link captured').toBe(true);
    await c.lead.send('Page.navigate', { url: handover });
    await expect.poll(() => c.sw.run(`chrome.storage.session.get('coc-sessions').then((x) => x['coc-sessions']?.ids.length ?? 0)`), { timeout: 40_000 }).toBeGreaterThanOrEqual(TABS);

    const box = `document.querySelector('#coc-ext-host').shadowRoot`;
    await c.lead.send('Page.navigate', { url: `${process.env.BASE_URL}/iWrite/coc/createNewCocPolicy` });
    await expect.poll(() => c.lead.run(`!!${box}.getElementById('fab')`).catch(() => false), { timeout: 60_000 }).toBe(true);
    await c.lead.run(`${box}.getElementById('fab').click()`);
    const { result } = await c.lead.send('Runtime.evaluate', { expression: `${box}.getElementById('file')` });
    await c.lead.send('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
    await expect.poll(() => c.lead.run<string>(`${box}.textContent`)).toContain(`${ROWS} valid row(s), 0 error(s)`);
    await c.lead.run(`(() => { const r = ${box}, t = r.getElementById('tabs'); t.value = '${TABS}'; t.dispatchEvent(new Event('input')); r.getElementById('post').click(); setTimeout(() => r.getElementById('run').click()); })()`);
    let s: RunState | null = null;
    let hiddenPrinter = false;
    await expect.poll(async () => {
      hiddenPrinter ||= await c.sw.run<boolean>(`chrome.storage.session.get('coc-par-run').then((x) => !!x['coc-par-run']?.printer)`).catch(() => false);
      s = await c.lead.run<RunState | null>(`JSON.parse(sessionStorage.getItem('coc-ext-run'))`).catch(() => null);
      if (s) writeFileSync(join(out, 'state.json'), JSON.stringify(s)); // whatever happens, the policy numbers are kept
      return !!s && !s.par && s.status !== 'running';
    }, { timeout: 3_300_000, intervals: [1000] }).toBe(true);
    const run = s! as RunState;
    writeFileSync(join(out, 'results.csv'), toCsv(run.results));

    const pdfs = readdirSync(c.downloads).flatMap((d) => (statSync(join(c.downloads, d)).isDirectory() ? readdirSync(join(c.downloads, d)).map((f) => join(c.downloads, d, f)) : []));
    const wrong = pdfs.filter((f) => !execFileSync('pdftotext', ['-layout', f, '-']).toString().includes(/COC_(\d+)_/.exec(f)![1])).map((f) => f.split('/').pop());
    const count = (f: (r: RunState['results'][number]) => boolean) => run.results.filter(f).length;
    const times = pdfs.map((f) => (statSync(f).mtimeMs - run.startedAt!) / 1000).sort((a, b) => a - b);
    const sum = { tabs: TABS, rows: ROWS, status: run.status, error: run.error, hiddenPrinter, seconds: (run.endedAt! - run.startedAt!) / 1000, posted: count((r) => r.status === 'posted'), saved: count((r) => r.print === 'saved'),
      policies: new Set(run.results.map((r) => r.polno)).size, pdfs: pdfs.length, wrong, firstPdf: times[0], lastPdf: times[times.length - 1],
      problems: run.results.filter((r) => r.status !== 'posted' || r.print !== 'saved').map((r) => [r.row, r.polno, r.status, r.note, r.verify, r.print]) };
    writeFileSync(join(out, 'summary.json'), JSON.stringify(sum, null, 1));
    console.log(JSON.stringify(sum, null, 1));
    console.log(toCsv(run.results).split('\r\n').map((l) => l.replace(/"/g, '').split(',')).map((l) => [l[0], l[1], l[3], l[5], l[6], ...l.slice(8)].join(' | ')).join('\n'));
  } finally {
    c.close();
  }
});
