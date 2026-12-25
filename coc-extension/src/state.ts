import type { PolicyRow } from './excel';
import type { ParMsg, TabProgress } from './parallel';

// *-submitted = the click was made; the next page load must be the expected page or the run stops.
// coc-* = verify/print phase after the last row: runs on /iWrite/generateCsv, which never reloads between rows.
export type Step = 'header' | 'header-submitted' | 'risk-submitted' | 'show-submitted' | 'auth-submitted' | 'update-submitted' | 'post-submitted' | 'coc-module' | 'coc-search' | 'coc-print';

export type TimingKey = 'header' | 'risk' | 'auth' | 'post' | 'search' | 'dialog' | 'pdf' | 'save';
export type Timings = Partial<Record<TimingKey, number>>; // ms per step
export const TIMING_KEYS: TimingKey[] = ['header', 'risk', 'auth', 'post', 'search', 'dialog', 'pdf', 'save'];

export interface PrintOptions { enabled: boolean; letterhead: 'N' | 'Y'; blankDates: 'N' | 'Y' }

export interface Result {
  row: number; // 1-based Excel row (rowNos in a parallel chunk)
  polno: string;
  cocNo: string;
  authNo?: string; // set when the run authenticated this row: the hidden printer searches and compares by it
  status: 'added' | 'posted' | 'failed';
  note: string;
  verify?: string; // 'verified' | 'mismatch: …' | 'found under …' | 'not found' | 'error: …' | 'skipped – not posted'
  print?: 'printing' | 'saved' | `retry ${string}` | `failed: ${string}` | 'skipped';
  file?: string; // folder/fileName as saved
  t?: Timings;
}

export interface RunState {
  rows: PolicyRow[];
  i: number;
  step: Step;
  post: boolean;
  nextClicks: number;
  polno: string; // policy saved by the current row ('' until Next has saved it)
  results: Result[];
  status: 'running' | 'done' | 'error' | 'stopped';
  error?: string;
  print: PrintOptions;
  printFolder?: string; // batch (2+ rows) only
  v: number; // index into results being verified/printed
  startedAt?: number; // ms epoch of the Run click
  endedAt?: number; // stamped by saveState the first time status is no longer 'running'
  par?: string; // parallel run id (docs/PLAN_PARALLEL.md): this tab works one chunk, reports to the background, never verifies/prints
  rowNos?: number[]; // original 1-based Excel row number of rows[i] (parallel chunks); absent = i + 1
  rowT?: { at: number; t: Timings }; // current row's step clock: kept here because the page reloads between steps
  tabs?: number; // tabs in this parallel run: they share the server's print capacity
  skips?: number; // rows failed in a row (reset by a row that finishes); 3 stops the run
}

// sessionStorage: survives full-page post-backs in this tab, gone when the tab closes, so no auto-resume later.
const KEY = 'coc-ext-run';

export function loadState(): RunState | null {
  const raw = sessionStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as RunState) : null;
}
export function saveState(s: RunState) {
  if (s.status !== 'running' && !s.endedAt) s.endedAt = Date.now();
  sessionStorage.setItem(KEY, JSON.stringify(s));
  if (s.par) report(s);
}

// Parallel run: tell the background, and obey its pull-based "Stop all" (same semantics as the modal's Stop button).
// No loop: the write-back is 'stopped', so its own report never triggers another write.
function report(s: RunState) {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return; // unit tests, or the extension was reloaded
  const progress: TabProgress = { status: s.status, i: s.i, n: s.rows.length, step: s.step, polno: s.polno, results: s.results, error: s.error, startedAt: s.startedAt, endedAt: s.endedAt, v: s.v };
  try {
    chrome.runtime.sendMessage<ParMsg, { stop: boolean }>({ type: 'par-update', id: s.par!, progress }).then((r) => {
      const cur = loadState();
      if (r?.stop && cur?.status === 'running' && cur.par === s.par) saveState({ ...cur, status: 'stopped' });
    }, () => {}); // page navigating away: the next save reports again
  } catch { /* extension context invalidated: the run itself must not break */ }
}

/** 205 s -> "3 min 25 s (205 s)"; under a minute -> "42 s". */
export function fmtDuration(ms: number): string {
  const t = Math.max(0, Math.round(ms / 1000));
  return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${t % 60} s (${t} s)`;
}
export const clearState = () => sessionStorage.removeItem(KEY);

/** The row a result belongs to (results carry the original Excel row number; a parallel chunk holds only its own rows). */
export const rowOf = (s: RunState, rowNo: number) => s.rows[s.rowNos ? s.rowNos.indexOf(rowNo) : rowNo - 1];

const NO_PRINT: PrintOptions = { enabled: false, letterhead: 'N', blankDates: 'N' };

export function newRun(rows: PolicyRow[], post: boolean, print: PrintOptions = NO_PRINT, opts?: { par?: string; rowNos?: number[]; printFolder?: string; tabs?: number }): RunState {
  return { rows, i: 0, step: 'header', post, nextClicks: 0, polno: '', results: [], status: 'running', print, v: 0, startedAt: Date.now(), ...opts };
}

/** Adds the time since the last lap to `key`, restarts the clock, and copies the row's timings onto its result once that exists. */
export function lap(s: RunState, key: TimingKey, now = Date.now()) {
  if (!s.rowT) return; // run started before this version loaded
  const t = s.rowT.t;
  t[key] = (t[key] ?? 0) + now - s.rowT.at;
  s.rowT.at = now;
  const r = s.results[s.results.length - 1];
  if (r?.row === (s.rowNos?.[s.i] ?? s.i + 1)) r.t = { ...r.t, ...t };
}

/** Mean ms per key over the results that have it; keys without data are left out. */
export function avgTimings(results: Result[]): Timings {
  const avg: Timings = {};
  for (const k of TIMING_KEYS) {
    const v = results.map((r) => r.t?.[k]).filter((x): x is number => x !== undefined);
    if (v.length) avg[k] = v.reduce((a, b) => a + b, 0) / v.length;
  }
  return avg;
}

export function toCsv(results: Result[]): string {
  // Leading = + - @ would run as a formula when opened in Excel.
  const cell = (v: string | number) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const sec = (ms?: number) => (ms === undefined ? '' : (ms / 1000).toFixed(1));
  return [
    ['row', 'policyNo', 'cocNo', 'status', 'note', 'verify', 'print', 'file', ...TIMING_KEYS.map((k) => `t_${k}`)],
    ...results.map((r) => [r.row, r.polno, r.cocNo, r.status, r.note, r.verify ?? '', r.print ?? '', r.file ?? '', ...TIMING_KEYS.map((k) => sec(r.t?.[k]))]),
  ]
    .map((r) => r.map(cell).join(','))
    .join('\r\n');
}
