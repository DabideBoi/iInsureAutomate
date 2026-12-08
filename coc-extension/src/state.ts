import type { PolicyRow } from './excel';

// *-submitted = the click was made; the next page load must be the expected page or the run stops.
export type Step = 'header' | 'header-submitted' | 'risk-submitted' | 'post-submitted';

export interface Result {
  row: number; // 1-based position in the run
  polno: string;
  cocNo: string;
  status: 'added' | 'posted' | 'failed';
  note: string;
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
}

// sessionStorage: survives full-page post-backs in this tab, gone when the tab closes, so no auto-resume later.
const KEY = 'coc-ext-run';

export function loadState(): RunState | null {
  const raw = sessionStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as RunState) : null;
}
export const saveState = (s: RunState) => sessionStorage.setItem(KEY, JSON.stringify(s));
export const clearState = () => sessionStorage.removeItem(KEY);

export function newRun(rows: PolicyRow[], post: boolean): RunState {
  return { rows, i: 0, step: 'header', post, nextClicks: 0, polno: '', results: [], status: 'running' };
}

export function toCsv(results: Result[]): string {
  // Leading = + - @ would run as a formula when opened in Excel.
  const cell = (v: string | number) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  return [['row', 'policyNo', 'cocNo', 'status', 'note'], ...results.map((r) => [r.row, r.polno, r.cocNo, r.status, r.note])]
    .map((r) => r.map(cell).join(','))
    .join('\r\n');
}
