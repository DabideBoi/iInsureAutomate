// Pure logic for the verify/print phase (no DOM): unit-tested in tests/verify.test.ts.
export type CocFilter = 'WA' | 'WO';
export interface Cells { branch: string; prod: string; polno: string; cocNo: string; authNo: string }

// The COC Module search box and grid use digits only ("100470960"), not "AL-PTP-100470960".
export const polDigits = (p: string) => p.replace(/^.*-/, '').trim();

/** BulkPrinting_MMDDYYYY-hhmmAM|PM, local time, 12-hour: 15:42 on 2026-12-09 -> BulkPrinting_12092026-0342PM. */
export function printFolderName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `BulkPrinting_${p(d.getMonth() + 1)}${p(d.getDate())}${d.getFullYear()}-${p(d.getHours() % 12 || 12)}${p(d.getMinutes())}${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

const label = (f: CocFilter) => (f === 'WA' ? 'W/ Auth' : 'W/O Auth');
const ownRows = <T extends Cells>(rows: T[], w: Cells) =>
  rows.filter((r) => r.branch === w.branch && r.prod === w.prod && polDigits(r.polno) === polDigits(w.polno));

/**
 * Plan section 5. `search` is read-only, so the 2 s retry and the other-filter search are safe.
 * Returns the verify text and, only for 'verified', the grid row to print.
 */
export async function verifyRow<T extends Cells>(
  search: (f: CocFilter) => Promise<T[]>,
  want: Cells,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<{ verify: string; match?: T }> {
  const expected: CocFilter = want.authNo ? 'WA' : 'WO';
  const other: CocFilter = expected === 'WA' ? 'WO' : 'WA';

  let found = ownRows(await search(expected), want);
  if (!found.length && ownRows(await search(other), want).length) return { verify: `found under ${label(other)}` };
  if (!found.length) { await wait(2000); found = ownRows(await search(expected), want); }
  if (!found.length) return { verify: 'not found' };

  const hit = found.find((r) => r.cocNo === want.cocNo) ?? found[0];
  const diffs: string[] = [];
  if (hit.cocNo !== want.cocNo) diffs.push(`COC No ${hit.cocNo || '(empty)'} on site, expected ${want.cocNo || '(empty)'}`);
  if (hit.authNo !== want.authNo) diffs.push(`Auth No ${hit.authNo || '(empty)'} on site, expected ${want.authNo || '(empty)'}`);
  return diffs.length ? { verify: `mismatch: ${diffs.join('; ')}` } : { verify: 'verified', match: hit };
}

/** COC_<cocNo>_<branch>-<prod>-<polno>.pdf. Characters Windows forbids in file names become "_". */
export const printFileName = (c: Cells) => `COC_${c.cocNo}_${c.branch}-${c.prod}-${polDigits(c.polno)}.pdf`.replace(/[^\w.\-]/g, '_');

// content -> background: { type: 'print-save', url (data: URL of the PDF), folder?, fileName } -> PrintReply
export type PrintReply = { type: 'print-saved'; downloadId: number; fileName: string } | { type: 'print-failed'; reason: string };
