import { test } from 'node:test';
import assert from 'node:assert/strict';
import writeExcelFile from 'write-excel-file/node';
import { COLUMNS, parsePolicies, readPolicies } from '../src/excel';

const good: Record<string, unknown> = {
  branch: 'AL', prod: 'PTP', paymentPlan: 'O', assuredName1: 'DABS TEST', address1: 'Add1', address2: 'Add2',
  province: 'Abra', postal: 'Abra-BANGUED', contactType: 'H', contactNumber: '09121231234',
  agentBranch: 'AL', agentSearch: 'FLORES', agentCode: '10000141',
  coverType: '07', authNo: '123456789012', plateNumber: 'P1', manufacturer: 'TOYOTA', makeModel: 'TOYOTA ALTIS',
  engineCapacity: 'L', bodyType: '150', color: 'RED', yearModel: '2023', seats: '5',
  engineNumber: 'E1', vehicleType: '1', chassisNumber: 'C1', mvFileNumber: 'M1',
};
const sheet = (...recs: Record<string, unknown>[]) => [
  [...COLUMNS] as unknown[],
  ...recs.map((r) => COLUMNS.map((c) => r[c] ?? null)),
];
const msgs = (d: unknown[][]) => parsePolicies(d).errors.map((e) => `${e.row}: ${e.message}`);

test('good row parses; optional blanks become null / empty', () => {
  const { rows, errors } = parsePolicies(sheet(good));
  assert.deepEqual(errors, []);
  assert.equal(rows[0].header.masterClient, null);
  assert.equal(rows[0].header.inception, null);
  assert.equal(rows[0].risk.assignee1, null);
  assert.equal(rows[0].risk.assignee2, '');
});

test('coverType 6 (Excel dropped the zero) becomes 06', () => {
  assert.equal(parsePolicies(sheet({ ...good, coverType: 6 })).rows[0].risk.coverType, '06');
});

test('bad authNo, bad enum, missing required are reported with the Excel row', () => {
  assert.deepEqual(msgs(sheet({ ...good, authNo: '12345678901', engineCapacity: 'X', color: '' })), [
    '2: color is required',
    '2: engineCapacity must be L, M or H',
    '2: authNo must be exactly 12 characters',
  ]);
});

test('duplicate plate across rows is rejected, case-insensitively', () => {
  const second = { ...good, plateNumber: 'p1', engineNumber: 'E2', chassisNumber: 'C2', mvFileNumber: 'M2', authNo: '123456789013' };
  assert.deepEqual(msgs(sheet(good, second)), ['3: plateNumber "p1" is already used on row 2']);
});

test('missing column and empty sheet', () => {
  assert.match(msgs([['branch']])[0], /Missing column "prod"/);
  assert.deepEqual(msgs(sheet()), ['2: No policy rows found']);
});

test('non-date in a date column is rejected', () => {
  assert.deepEqual(msgs(sheet({ ...good, inception: 'tomorrow' })), ['2: inception must be an Excel date']);
});

test('xlsx round trip: file -> readPolicies, including a real Excel date', async () => {
  const data = [
    COLUMNS.map((c) => ({ value: c })),
    COLUMNS.map((c) => (c === 'inception' ? { value: new Date(Date.UTC(2026, 11, 3)), type: Date, format: 'yyyy-mm-dd' } : { value: String(good[c] ?? ''), type: String })),
  ];
  const buf = await writeExcelFile([{ data, sheet: 'Policies' }]).toBuffer();
  const { rows, errors } = await readPolicies(new Blob([new Uint8Array(buf)]));
  assert.deepEqual(errors, []);
  assert.deepEqual(rows[0].header.inception, { y: 2026, m: 12, d: 3 });
});
