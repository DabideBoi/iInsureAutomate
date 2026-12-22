import writeExcelFile from 'write-excel-file/node';
import { COLUMNS, SHEET } from '../src/excel';

// Values copied from data/coc-policy.json. Unique fields get a fresh token per row and per run.
const token = () => (Date.now().toString(36) + Math.random().toString(36).slice(2)).toUpperCase();

function record(n: number): Record<string, string> {
  const t = token();
  return {
    branch: 'AL', prod: 'PTP', paymentPlan: 'O', assuredName1: `SAMPLE TEST ${n}`, address1: 'Add1', address2: 'Add2',
    province: 'Abra', postal: 'Abra-BANGUED', contactType: 'H', contactNumber: '09121231234',
    agentBranch: 'AL', agentSearch: 'FLORES', agentCode: '10000141',
    coverType: '07', authNo: '', regType: 'N', mvType: 'C', taxType: '1', mvPremType: '1', plateNumber: `P${t.slice(-8)}`, manufacturer: 'TOYOTA', makeModel: 'TOYOTA ALTIS',
    engineCapacity: 'L', bodyType: '150', color: 'RED', yearModel: '2023', seats: '5',
    engineNumber: `E${t.slice(-8)}`, vehicleType: '1', chassisNumber: `C${t.slice(-8)}`, mvFileNumber: `M${t.slice(-8)}`,
  };
}

// coc-sample.xlsx (2 rows) and coc-test-<n>.xlsx for timing runs. Unique values are baked into each file: use a file ONCE, then
// run `npm run sample` again for fresh ones. All rows are branch AL, so a run WITH Post authenticates and posts every row.
const make = (file: string, count: number) =>
  writeExcelFile([{
    data: [
      COLUMNS.map((c) => ({ value: c, fontWeight: 'bold' as const })),
      ...Array.from({ length: count }, (_, k) => record(k + 1)).map((r) => COLUMNS.map((c) => ({ value: r[c] ?? '', type: String }))),
    ],
    sheet: SHEET,
  }]).toFile(`template/${file}`);

make('coc-sample.xlsx', 2);
for (const n of [5, 10, 20, 30, 100]) make(`coc-test-${n}.xlsx`, n);
