import { test } from 'node:test';
import assert from 'node:assert/strict';
import { printFileName, printFolderName, verifyRow, type Cells, type CocFilter } from '../src/verify';

const want: Cells = { branch: 'AL', prod: 'PTP', polno: 'AL-PTP-100000001', cocNo: 'COC1', authNo: 'AUTH1' };
const row = (o: Partial<Cells> = {}): Cells => ({ branch: 'AL', prod: 'PTP', polno: '100000001', cocNo: 'COC1', authNo: 'AUTH1', ...o });
const noWait = async () => {};
// grids: rows the "site" returns per filter; calls records the searches made
const site = (grids: Partial<Record<CocFilter, Cells[]>>) => {
  const calls: CocFilter[] = [];
  return { calls, search: async (f: CocFilter) => { calls.push(f); return grids[f] ?? []; } };
};

test('verified: WA, auth + coc match, polno compared by digits', async () => {
  const s = site({ WA: [row()] });
  const r = await verifyRow(s.search, want, noWait);
  assert.equal(r.verify, 'verified');
  assert.equal(r.match?.cocNo, 'COC1');
  assert.deepEqual(s.calls, ['WA']);
});

test('verified: WO branch when the Excel row has no authNo (auth cell empty)', async () => {
  const s = site({ WO: [row({ authNo: '' })] });
  assert.equal((await verifyRow(s.search, { ...want, authNo: '' }, noWait)).verify, 'verified');
  assert.deepEqual(s.calls, ['WO']);
});

test('mismatch: Auth No differs, COC No differs; never returns a row to print', async () => {
  const a = await verifyRow(site({ WA: [row({ authNo: 'OTHER' })] }).search, want, noWait);
  assert.match(a.verify, /^mismatch: Auth No OTHER on site, expected AUTH1$/);
  const c = await verifyRow(site({ WA: [row({ cocNo: 'X' })] }).search, want, noWait);
  assert.match(c.verify, /^mismatch: COC No X on site, expected COC1$/);
  assert.equal(a.match ?? c.match, undefined);
});

test('rows of another policy / product are ignored', async () => {
  const s = site({ WA: [row({ polno: '100000002' }), row({ prod: 'XXX' })] });
  assert.equal((await verifyRow(s.search, want, noWait)).verify, 'not found');
});

test('found under the other filter: reported, not printable', async () => {
  const r = await verifyRow(site({ WO: [row()] }).search, want, noWait);
  assert.deepEqual(r, { verify: 'found under W/O Auth' });
});

test('not found: one 2 s retry, then reports not found', async () => {
  const s = site({});
  const waits: number[] = [];
  const r = await verifyRow(s.search, want, async (ms) => void waits.push(ms));
  assert.equal(r.verify, 'not found');
  assert.deepEqual(waits, [2000]);
  assert.deepEqual(s.calls, ['WA', 'WO', 'WA']);
});

test('not found at first, found on the retry', async () => {
  let n = 0;
  const r = await verifyRow(async (f) => (f === 'WA' && ++n === 2 ? [row()] : []), want, noWait);
  assert.equal(r.verify, 'verified');
});

test('search errors propagate (the step machine records "error: …")', async () => {
  await assert.rejects(verifyRow(async () => { throw new Error('Timed out waiting for COC search result'); }, want, noWait), /Timed out/);
});

test('printFolderName: padding, AM/PM, midnight = 12AM, noon = 12PM', () => {
  assert.equal(printFolderName(new Date(2026, 11, 9, 15, 42)), 'BulkPrinting_12092026-0342PM');
  assert.equal(printFolderName(new Date(2026, 0, 5, 9, 5)), 'BulkPrinting_01052026-0905AM');
  assert.equal(printFolderName(new Date(2026, 11, 9, 0, 0)), 'BulkPrinting_12092026-1200AM');
  assert.equal(printFolderName(new Date(2026, 11, 9, 12, 0)), 'BulkPrinting_12092026-1200PM');
  assert.equal(printFolderName(new Date(2026, 11, 9, 23, 59)), 'BulkPrinting_12092026-1159PM');
});

test('printFileName: COC_<cocNo>_<branch>-<prod>-<polno digits>.pdf, forbidden characters replaced', () => {
  assert.equal(printFileName({ ...want, cocNo: '091000008218161', polno: 'AL-PTP-100470960' }), 'COC_091000008218161_AL-PTP-100470960.pdf');
  assert.equal(printFileName({ ...want, cocNo: 'A/B:C' }), 'COC_A_B_C_AL-PTP-100000001.pdf');
});

import { fmtDuration } from '../src/state';
test('fmtDuration: seconds under a minute, minutes + seconds + total seconds above', () => {
  assert.equal(fmtDuration(42_400), '42 s');
  assert.equal(fmtDuration(205_000), '3 min 25 s (205 s)');
  assert.equal(fmtDuration(60_000), '1 min 0 s (60 s)');
  assert.equal(fmtDuration(-5), '0 s');
});
