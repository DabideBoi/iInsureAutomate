// A whole parallel run (post, authenticate, verify, print) in REALLY hidden tabs against a local mock of iWrite: nothing is
// saved, posted or printed for real. Covers what made tabs hang on 2026-12-22: dialogs frozen mid-fade and dead pages.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { readPolicies } from '../src/excel';
import type { RunState } from '../src/state';
import { launchHidden } from './hidden-chrome';
import { startMock, type MockOptions } from './mock-iwrite';

test.skip(spawnSync('which', ['Xvfb']).status !== 0, 'needs Xvfb (headless Chromium has no hidden tabs)');
const HOST = 'http://172.16.29.243';
const FILE = resolve(__dirname, '../template/coc-test-10.xlsx');
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Ctx = { c: Awaited<ReturnType<typeof launchHidden>>; mock: Awaited<ReturnType<typeof startMock>>; box: string };
async function parallelRun(tabs: number, o: Omit<MockOptions, 'rows'>, during?: (x: Ctx) => Promise<void>) {
  const { rows } = await readPolicies(new Blob([readFileSync(FILE)]));
  const mock = await startMock({ rows, ...o });
  const c = await launchHidden(mock.port, 9490, 98);
  try {
    const box = `document.querySelector('#coc-ext-host').shadowRoot`;
    await c.lead.send('Page.navigate', { url: `${HOST}/iWrite/main?umap=x&authKey=y` });
    await later(1500);
    await c.lead.send('Page.navigate', { url: `${HOST}/iWrite/coc/createNewCocPolicy` });
    const opened = Date.now();
    await expect.poll(() => c.lead.run(`!!${box}.getElementById('fab')`).catch(() => false), { timeout: 60_000, intervals: [100] }).toBe(true);
    const buttonMs = Date.now() - opened;
    await c.lead.run(`${box}.getElementById('fab').click()`);
    const { result } = await c.lead.send('Runtime.evaluate', { expression: `${box}.getElementById('file')` });
    await c.lead.send('DOM.setFileInputFiles', { files: [FILE], objectId: result.objectId });
    await expect.poll(() => c.lead.run(`!!${box}.getElementById('tabs')`)).toBe(true);
    await c.lead.run(`(() => { const r = ${box}, t = r.getElementById('tabs'); t.value = '${tabs}'; t.dispatchEvent(new Event('input')); r.getElementById('post').click(); setTimeout(() => r.getElementById('run').click()); })()`);
    await during?.({ c, mock, box });
    let s: RunState | null = null;
    await expect.poll(async () => {
      s = await c.lead.run<RunState | null>(`JSON.parse(sessionStorage.getItem('coc-ext-run'))`).catch(() => null);
      return !!s && !s.par && s.status !== 'running';
    }, { timeout: 240_000, intervals: [500] }).toBe(true);
    const files = readdirSync(c.downloads).flatMap((d) => readdirSync(join(c.downloads, d)));
    return { s: s! as RunState, mock, files, buttonMs };
  } finally {
    c.close();
    mock.close();
  }
}

test('hidden tabs keep pace with the visible one, even when an authentication takes over a minute', async () => {
  const slow = 65_000; // long enough for Chrome to cut the page's timers to ~1 per minute
  const { s, mock, files, buttonMs } = await parallelRun(2, { handoverMs: 4000, authMs: (n) => (n === 2 ? slow : 1000) });
  expect(buttonMs).toBeLessThan(3000); // not held up by the ~16 s of session making after login
  expect(s.status).toBe('done');
  expect(s.results.map((r) => [r.row, r.status, r.verify, r.print])).toEqual(s.rows.map((_, i) => [i + 1, 'posted', 'verified', 'saved']));
  const auth = s.results.map((r) => r.t!.auth!).sort((a, b) => b - a);
  expect(auth[0]).toBeGreaterThan(slow);
  expect(auth[0]).toBeLessThan(slow + 4000);
  expect(auth[1]).toBeLessThan(4000);
  expect(mock.stat).toMatchObject({ posts: 10, auths: 10, prints: 10 });
  expect(files.length).toBe(10);
});

for (const [name, path, note] of [
  ['before Post', '/iWrite/coc/viewRisk', /was saved and is not posted/],
  ['right after Post', '/iWrite/coc/createNewCocPolicy', /Post was clicked for policy \d+: check in iWrite/],
] as const) {
  test(`a tab whose page never loads (${name}) skips that row and the run still ends`, async () => {
    let dead = '', at = 0, posted = '';
    const { s, mock } = await parallelRun(3, {
      drop: (p, session) => {
        if (p === '/iWrite/coc/postPolicy' && session !== 'S1') posted ||= session;
        if (!dead && p === path && session !== 'S1' && (path.endsWith('viewRisk') || session === posted)) { dead = session; at = Date.now(); }
        return p === path && session === dead && Date.now() - at < 45_000;
      },
    });
    expect(dead).not.toBe(''); // the outage did happen
    const failed = s.results.filter((r) => r.status === 'failed');
    expect(failed.length).toBe(1);
    expect(failed[0].note).toMatch(note);
    expect(s.results.length).toBe(10); // the dead tab went on with its other rows
    expect(s.results.filter((r) => r.print === 'saved').length).toBe(9);
    expect(mock.pols.length).toBe(10); // nothing was saved, authenticated or posted twice
    expect(mock.stat.auths).toBe(path.endsWith('viewRisk') ? 9 : 10);
    expect(mock.stat.posts).toBe(path.endsWith('viewRisk') ? 9 : 10);
  });
}

// ---- Hidden printer (docs/PLAN_PRINTER.md)
const at = (mock: Ctx['mock'], path: string) => mock.log.filter((l) => l.path === path);

test('hidden printer: prints while the tabs post, out of sight, and recovers failed prints', async () => {
  let printText = '';
  const { s, mock, files } = await parallelRun(3, { printMs: 2500, printReply: (n) => (n === 1 ? 'html' : n === 3 ? 'hang' : undefined) }, async ({ c, mock, box }) => {
    await expect.poll(() => mock.stat.prints, { timeout: 60_000 }).toBeGreaterThan(1);
    expect((await c.targets()).filter((t) => t.type === 'page').length).toBe(3); // the posting tabs only
    await expect.poll(async () => (printText = await c.lead.run<string>(`${box}.textContent`).catch(() => '')), { timeout: 60_000 }).toMatch(/Printerprinted \d+ of \d+ posted/);
  });
  expect(printText).not.toBe('');
  expect(s.status).toBe('done');
  expect(s.results.map((r) => [r.row, r.status, r.verify, r.print])).toEqual(s.rows.map((_, i) => [i + 1, 'posted', 'verified', 'saved']));
  expect(mock.stat).toMatchObject({ posts: 10, auths: 10, prints: 12 }); // 10 COCs + 2 recovered
  const longest = Math.max(...s.results.map((r) => r.t!.pdf!)); // the unanswered request: given up after 10 s, then printed
  expect(longest).toBeGreaterThan(10_000);
  expect(longest).toBeLessThan(15_000);
  expect(new Set(files).size).toBe(10);
  const prints = at(mock, '/iWrite/printCoc'), posts = at(mock, '/iWrite/coc/postPolicy');
  expect(prints[0].at).toBeLessThan(posts[posts.length - 1].at);
  const printer = new Set(prints.map((p) => p.session));
  expect(printer.size).toBe(1);
  expect(posts.some((p) => printer.has(p.session))).toBe(false); // its own session
});

test('hidden printer: a dead page is opened again and its prints are recovered', async () => {
  const { s, mock, files } = await parallelRun(2, { printMs: 4000 }, async ({ c, mock }) => {
    await expect.poll(() => mock.stat.printsNow, { timeout: 60_000 }).toBeGreaterThan(1);
    await c.sw.run('chrome.offscreen.closeDocument()');
  });
  expect(s.status).toBe('done');
  expect(s.results.every((r) => r.print === 'saved')).toBe(true);
  expect(new Set(files).size).toBe(10);
  expect(mock.stat.posts).toBe(10);
});

test('hidden printer: Stop while only the printer is busy ends the run', async () => {
  const { s, mock } = await parallelRun(5, { printMs: 9000 }, async ({ c, mock, box }) => {
    await expect.poll(() => mock.stat.posts, { timeout: 90_000 }).toBe(10);
    await later(1000); // the last tab reports its row
    await c.lead.run(`${box}.getElementById('stopall').click()`);
  });
  expect(s.status).toBe('stopped');
  const saved = s.results.filter((r) => r.print === 'saved').length;
  expect(saved).toBe(mock.stat.prints); // what was sent was kept
  expect(saved).toBeLessThan(10);
  expect(mock.stat.printsMax).toBe(5); // never more at once
  expect(s.results.filter((r) => !r.print).length).toBe(10 - saved);
});

test('no spare session: each tab prints its own rows, as before', async () => {
  const { s, mock } = await parallelRun(3, { extraSessions: 2 }); // the 2 worker tabs' only
  expect(s.status).toBe('done');
  expect(s.results.every((r) => r.print === 'saved')).toBe(true);
  expect(new Set(at(mock, '/iWrite/printCoc').map((p) => p.session)).size).toBe(3);
});
