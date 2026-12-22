import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRun, sessionIdFrom, splitRows, type ParRun, type TabProgress } from '../src/parallel';
import type { PolicyRow } from '../src/excel';
import type { Result } from '../src/state';

test('splitRows: round-robin, clamped, no empty chunks', () => {
  assert.deepEqual(splitRows(5, 5), [[0], [1], [2], [3], [4]]);
  assert.deepEqual(splitRows(6, 5), [[0, 5], [1], [2], [3], [4]]);
  assert.deepEqual(splitRows(2, 5), [[0], [1]]);
  assert.deepEqual(splitRows(4, 1), [[0, 1, 2, 3]]);
  assert.deepEqual(splitRows(7, 9), [[0, 5], [1, 6], [2], [3], [4]]); // MAX_TABS
  assert.deepEqual(splitRows(3, 0), [[0, 1, 2]]);
});

const res = (row: number, status: Result['status'] = 'posted'): Result => ({ row, polno: `P${row}`, cocNo: `C${row}`, status, note: '' });
const prog = (status: TabProgress['status'], results: Result[], error?: string): TabProgress => ({ status, i: results.length, n: results.length, step: 'header', polno: '', results, error });
const NOW = new Date(2026, 11, 18, 15, 42);
function run(progs: TabProgress[], o: Partial<ParRun> = {}): ParRun {
  return {
    id: 'x', leadTabId: 1, rows: Array.from({ length: 4 }, () => ({}) as PolicyRow), post: true,
    print: { enabled: true, letterhead: 'N', blankDates: 'N' }, startedAt: 1000, stop: false,
    tabs: progs.map((progress, k) => ({ tabId: k + 1, k, rowNos: [], claimed: true, progress })), ...o,
  };
}

test('mergeRun: tabs verified/printed their own rows -> one ended run, results sorted, folder kept', () => {
  const v = (row: number): Result => ({ ...res(row), verify: 'verified', print: 'saved', file: `F/${row}.pdf` });
  const s = mergeRun(run([prog('done', [v(1), v(3)]), prog('done', [v(2), v(4)])], { printFolder: 'BulkPrinting_12182026-0342PM' }), NOW);
  assert.deepEqual(s.results.map((r) => r.row), [1, 2, 3, 4]);
  assert.deepEqual(s.results.map((r) => r.print), ['saved', 'saved', 'saved', 'saved']);
  assert.equal(s.status, 'done');
  assert.notEqual(s.step, 'coc-module'); // no second verify phase
  assert.equal(s.i, 4);
  assert.equal(s.startedAt, 1000);
  assert.equal(s.endedAt, NOW.getTime());
  assert.equal(s.printFolder, 'BulkPrinting_12182026-0342PM');
  assert.equal(s.par, undefined);
  assert.equal(s.rowNos, undefined);
});

test('mergeRun: an error ends the run, errors joined, no verify', () => {
  const s = mergeRun(run([prog('error', [res(1, 'failed')], 'Row 1: boom'), prog('done', [res(2)]), prog('error', [], 'tab closed')]), NOW);
  assert.equal(s.status, 'error');
  assert.equal(s.error, 'Tab 1: Row 1: boom | Tab 3: tab closed');
  assert.notEqual(s.step, 'coc-module');
  assert.equal(s.endedAt, NOW.getTime());
});

test('mergeRun: a stopped tab or run.stop -> stopped', () => {
  assert.equal(mergeRun(run([prog('stopped', [res(1)]), prog('done', [res(2)])]), NOW).status, 'stopped');
  assert.equal(mergeRun(run([prog('done', [res(1)])], { stop: true }), NOW).status, 'stopped');
});

test('mergeRun: post without print, or nothing posted -> done', () => {
  const noPrint = mergeRun(run([prog('done', [res(1)])], { print: { enabled: false, letterhead: 'N', blankDates: 'N' } }), NOW);
  assert.equal(noPrint.status, 'done');
  assert.equal(noPrint.error, undefined);
  const added = mergeRun(run([prog('done', [res(1, 'added')])], { post: false }), NOW);
  assert.equal(added.status, 'done');
  assert.equal(mergeRun(run([prog('done', [res(1, 'failed')])]), NOW).status, 'done');
});

test('sessionIdFrom: one id in rewritten links, else null', () => {
  assert.equal(sessionIdFrom('<a href="/iWrite/coc/x;jsessionid=AB12.n1?y=1">x</a><form action="/iWrite/z;jsessionid=AB12.n1">'), 'AB12.n1');
  assert.equal(sessionIdFrom('<a href="/iWrite/x">no session</a>'), null);
  assert.equal(sessionIdFrom(';jsessionid=A ;jsessionid=B'), null); // ambiguous: never guess
});
