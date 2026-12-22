// Parallel mode (docs/PLAN_PARALLEL.md): shared contract between modal (lead tab), content/steps (every tab) and background.
// Pure helpers only (no chrome.*, no DOM): unit-tested in tests/parallel.test.ts.
import type { PolicyRow } from './excel';
import type { PrintOptions, Result, RunState } from './state';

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
  | { type: 'sess-handover'; url: string }; // -> { made: number }  (content script on /iWrite/main?…authKey=…, right after login)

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

/** Called when every tab has ended (each tab already verified/printed its own rows). Results sorted by original row number. */
export function mergeRun(run: ParRun, now: Date): RunState {
  const ps = run.tabs.map((t) => t.progress);
  const results = ps.flatMap((p) => p?.results ?? []).sort((a, b) => a.row - b.row);
  const errors = ps.flatMap((p, k) => (p?.status === 'error' ? [`Tab ${k + 1}: ${p.error ?? 'error'}`] : []));
  const status = errors.length ? 'error' : run.stop || ps.some((p) => p?.status === 'stopped') ? 'stopped' : 'done';
  return {
    rows: run.rows, i: run.rows.length, step: 'header', post: run.post, nextClicks: 0, polno: '', results, status,
    print: run.print, printFolder: run.printFolder, v: 0, startedAt: run.startedAt, endedAt: now.getTime(), error: errors.join(' | ') || undefined,
  };
}
