// Parallel mode (docs/PLAN_PARALLEL.md): shared contract between modal (lead tab), content/steps (every tab) and background.
// Pure helpers only (no chrome.*, no DOM): unit-tested in tests/parallel.test.ts.
import type { PolicyRow } from './excel';
import type { PrintOptions, Result, RunState, TimingKey, Timings } from './state';
import type { Cells } from './verify';

export const MAX_TABS = 5;

/** What a tab reports on every saveState while it is part of a parallel run. */
export interface TabProgress {
  status: RunState['status'];
  i: number; // index into the tab's own chunk
  n: number; // chunk size
  step: RunState['step'];
  polno: string;
  results: Result[]; // rows carry ORIGINAL Excel row numbers
  error?: string;
  startedAt?: number;
  endedAt?: number;
  v?: number; // verify/print phase: index into results
}

export interface ParTab { tabId: number; k: number; rowNos: number[]; claimed: boolean; progress?: TabProgress }

/** Background's record, kept in chrome.storage.session under PAR_KEY. */
export interface ParRun {
  id: string;
  leadTabId: number;
  rows: PolicyRow[]; // all rows, original order
  post: boolean;
  print: PrintOptions;
  startedAt: number;
  stop: boolean;
  printFolder?: string; // one BulkPrinting_… folder per Run (2+ rows), shared by every tab
  tabs: ParTab[]; // k = 0 is the lead tab
  printer?: Printer; // absent = each tab verifies/prints its own rows
  merged?: RunState; // set once every tab has ended; the lead adopts it, then sends par-clear
}
export const PAR_KEY = 'coc-par-run';
// Extra iWrite sessions made from the login's handover link (phase 5): one per worker tab, so tabs never share the
// server session that holds the policy being edited (proof: e2e/sessions-proof.spec.ts).
export const SESS_KEY = 'coc-sessions';
export interface Sessions { ids: string[]; at: number }

// content/modal -> background (chrome.runtime.sendMessage). Replies in comments.
export type ParMsg =
  | { type: 'par-start'; rows: PolicyRow[]; post: boolean; print: PrintOptions; tabs: number } // -> ParChunk (the lead's own chunk)
  | { type: 'par-claim' } // -> ParChunk | null  (sender.tab.id must be a created, unclaimed tab)
  | { type: 'par-update'; id: string; progress: TabProgress } // -> { stop: boolean }
  | { type: 'par-status' } // -> ParRun | null
  | { type: 'par-stop' } // -> { ok: true }
  | { type: 'par-clear' } // -> { ok: true }
  // The hidden printer (docs/PLAN_PRINTER.md). first = the page has just loaded: prints it had in flight are lost.
  | { type: 'par-print-next'; first: boolean } // -> PrintJob | 'wait' | 'end'
  | { type: 'par-print-done'; row: number; outcome: PrintOutcome } // -> { ok: true }
  | { type: 'par-print-alive' } // -> { ok: true }
  | { type: 'sess-handover'; url: string }; // -> { made: number }  (content script on /iWrite/main?…authKey=…, right after login)

// ---- Hidden printer (docs/PLAN_PRINTER.md): one queue for the whole run, kept in the background's record.
// 320 real reprints, 2026-12-25: 2/3/4/5 at once gave a PDF per 6.4/4.4/3.3/2.5 s, each still ~6 s, with no more unanswered requests.
// Not tried above 5; 15 at once overloaded the server (0.3.0).
export const PRINTS_AT_ONCE = 5;
export const MAX_PRINT_TRIES = 8; // ~1 request in 4 is never answered, whatever the load: 5 tries lost 2 of those 320
export const PRINT_REPLY_MS = 15_000; // per print request when a tab prints its own rows; the hidden printer: PrintJob.replyMs

export interface PrintJobState { state: 'printing' | 'retry' | 'done'; tries: number; verify?: string; print?: Result['print']; file?: string; error?: string; t: Timings }
export interface Printer { restarts: number; gaveUp?: string; jobs: Record<number, PrintJobState> } // jobs: by Excel row number
export interface PrintJob { row: number; want: Cells; print: PrintOptions; folder?: string; replyMs: number }
export interface PrintOutcome { verify?: string; print?: Result['print']; file?: string; error?: string; t: Timings } // error = try again

export const postedRows = (run: ParRun) =>
  run.tabs.flatMap((t) => t.progress?.results ?? []).filter((r) => r.status === 'posted').sort((a, b) => a.row - b.row);

/** The next COC to print: failed ones first ("recover"), then new ones by row number. Marks it as printing. */
export function takePrint(run: ParRun): PrintJob | null {
  const jobs = run.printer?.jobs;
  if (!jobs || run.stop) return null;
  const posted = postedRows(run);
  const r = posted.find((x) => jobs[x.row]?.state === 'retry') ?? posted.find((x) => !jobs[x.row]);
  if (!r) return null;
  const j = (jobs[r.row] ??= { state: 'printing', tries: 0, t: {} });
  j.state = 'printing';
  j.tries++;
  const { header, risk } = run.rows[r.row - 1];
  return { row: r.row, want: { branch: header.branch, prod: header.prod, polno: r.polno, cocNo: r.cocNo, authNo: r.authNo ?? risk.authNo }, print: run.print, folder: run.printFolder,
    // 348 of 350 answered prints took under 10 s (2026-12-25), so give up early at first; longer later, for a day when the server is slow.
    replyMs: j.tries <= 2 ? 10_000 : 20_000 };
}

export function endPrint(run: ParRun, row: number, o: PrintOutcome) {
  const j = run.printer?.jobs[row];
  if (j?.state !== 'printing') return; // reported twice
  for (const [k, ms] of Object.entries(o.t) as [TimingKey, number][]) j.t[k] = (j.t[k] ?? 0) + ms;
  if (o.verify) j.verify = o.verify;
  if (o.error && j.tries < MAX_PRINT_TRIES) { j.state = 'retry'; j.error = o.error; return; }
  j.state = 'done';
  j.print = o.error ? `failed: ${o.error} (${j.tries} tries)` : o.print;
  j.file = o.file;
}

/** The printer page is gone: whatever it was printing counts as one failed try. */
export function requeue(run: ParRun) {
  for (const [row, j] of Object.entries(run.printer?.jobs ?? {})) {
    if (j.state === 'printing') endPrint(run, Number(row), { error: 'the hidden printer page stopped', t: {} });
  }
}

export function printsPending(run: ParRun): boolean {
  const p = run.printer;
  if (!p || p.gaveUp) return false;
  if (run.stop) return Object.values(p.jobs).some((j) => j.state === 'printing'); // already sent: let them finish
  return postedRows(run).some((r) => p.jobs[r.row]?.state !== 'done');
}

/** Results with the printer's side filled in. ended: the run is over, so nothing is waiting or retried any more. */
export function withPrints(run: ParRun, results: Result[], ended = false): Result[] {
  const p = run.printer;
  if (!p) return results;
  return results.map((r): Result => {
    if (r.status !== 'posted') return ended ? { ...r, verify: 'skipped – not posted', print: 'skipped' } : r;
    const j = p.jobs[r.row];
    const why = j?.error ?? p.gaveUp;
    const print: Result['print'] = j?.state === 'done' ? j.print : j?.state === 'printing' ? 'printing'
      : ended ? (why ? `failed: ${why}` : undefined) : j ? `retry ${j.tries + 1} of ${MAX_PRINT_TRIES} waiting: ${j.error}` : undefined;
    return { ...r, verify: j?.verify, print, file: j?.file, t: { ...r.t, ...j?.t } };
  });
}

/** A tab's chunk: it starts newRun(rows, post, print, { par: id, rowNos, printFolder }) and verifies/prints its own rows. */
export interface ParChunk { id: string; k: number; rows: PolicyRow[]; rowNos: number[]; post: boolean; print: PrintOptions; printFolder?: string; tabs: number }

/** A cookie-less page from iWrite carries its new session id in its links (Tomcat URL rewriting): `…;jsessionid=ID`. */
export function sessionIdFrom(html: string): string | null {
  const ids = new Set([...html.matchAll(/;jsessionid=([A-Za-z0-9._-]+)/gi)].map((m) => m[1]));
  return ids.size === 1 ? [...ids][0] : null;
}

/** Round-robin: row r (0-based) goes to tab r % tabs. Returns 0-based row indexes per tab; no empty chunks. */
export function splitRows(count: number, tabs: number): number[][] {
  const n = Math.max(1, Math.min(MAX_TABS, count, Math.floor(tabs) || 1));
  const out: number[][] = Array.from({ length: n }, () => []);
  for (let r = 0; r < count; r++) out[r % n].push(r);
  return out.filter((c) => c.length);
}

/** Called when every tab and the printer have ended. Results sorted by original row number. */
export function mergeRun(run: ParRun, now: Date): RunState {
  const ps = run.tabs.map((t) => t.progress);
  const results = withPrints(run, ps.flatMap((p) => p?.results ?? []).sort((a, b) => a.row - b.row), true);
  const errors = ps.flatMap((p, k) => (p?.status === 'error' ? [`Tab ${k + 1}: ${p.error ?? 'error'}`] : []));
  const status = errors.length ? 'error' : run.stop || ps.some((p) => p?.status === 'stopped') ? 'stopped' : 'done';
  return {
    rows: run.rows, i: run.rows.length, step: 'header', post: run.post, nextClicks: 0, polno: '', results, status,
    print: run.print, printFolder: run.printFolder, v: 0, startedAt: run.startedAt, endedAt: now.getTime(), error: errors.join(' | ') || undefined,
  };
}
