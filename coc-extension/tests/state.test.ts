import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avgTimings, lap, newRun, toCsv, type Result } from '../src/state';
import type { PolicyRow } from '../src/excel';

const res = (o: Partial<Result> = {}): Result => ({ row: 1, polno: 'P1', cocNo: 'C1', status: 'posted', note: 'posted', ...o });

test('lap: adds time to the key, restarts the clock, copies onto the current row result only', () => {
  const s = newRun([{} as PolicyRow, {} as PolicyRow], true);
  lap(s, 'header', 50); // no clock yet (run from an older version): no-op
  assert.equal(s.rowT, undefined);

  s.rowT = { at: 1000, t: {} };
  lap(s, 'header', 3000);
  assert.deepEqual(s.rowT, { at: 3000, t: { header: 2000 } });

  s.results.push(res({ row: 1 }));
  lap(s, 'risk', 4500);
  assert.deepEqual(s.results[0].t, { header: 2000, risk: 1500 });
  lap(s, 'risk', 5000); // accumulates
  assert.equal(s.results[0].t?.risk, 2000);

  s.i = 1; // row 2: its result does not exist yet, row 1's must not be touched
  s.rowT = { at: 6000, t: {} };
  lap(s, 'header', 7000);
  assert.equal(s.results[0].t?.header, 2000);

  const p = newRun([{} as PolicyRow], true, undefined, { rowNos: [7] }); // parallel chunk: matches by the original row number
  p.rowT = { at: 0, t: {} };
  p.results.push(res({ row: 7 }));
  lap(p, 'post', 900);
  assert.deepEqual(p.results[0].t, { post: 900 });
});

test('avgTimings: mean over rows that have the key, keys without data left out', () => {
  assert.deepEqual(avgTimings([]), {});
  assert.deepEqual(avgTimings([res({ t: { header: 1000, auth: 4000 } }), res({ t: { header: 3000 } }), res()]), { header: 2000, auth: 4000 });
});

test('toCsv: timing columns in seconds with one decimal, empty when absent, formulas escaped', () => {
  const lines = toCsv([res({ note: '=SUM(1)', t: { header: 2149, save: 300 } }), res({ row: 2 })]).split('\r\n');
  assert.equal(lines[0], '"row","policyNo","cocNo","status","note","verify","print","file","t_header","t_risk","t_auth","t_post","t_search","t_dialog","t_pdf","t_save"');
  assert.equal(lines[1], `"1","P1","C1","posted","'=SUM(1)","","","","2.1","","","","","","","0.3"`);
  assert.equal(lines[2], '"2","P1","C1","posted","posted","","","","","","","","","","",""');
});
