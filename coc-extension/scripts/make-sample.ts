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
    coverType: '07', authNo: t.slice(-12), plateNumber: `P${t.slice(-8)}`, manufacturer: 'TOYOTA', makeModel: 'TOYOTA ALTIS',
    engineCapacity: 'L', bodyType: '150', color: 'RED', yearModel: '2023', seats: '5',
    engineNumber: `E${t.slice(-8)}`, vehicleType: '1', chassisNumber: `C${t.slice(-8)}`, mvFileNumber: `M${t.slice(-8)}`,
  };
}

const recs = [record(1), record(2)];
const data = [
  COLUMNS.map((c) => ({ value: c, fontWeight: 'bold' as const })),
  ...recs.map((r) => COLUMNS.map((c) => ({ value: r[c] ?? '', type: String }))),
];

writeExcelFile([{ data, sheet: SHEET }]).toFile('template/coc-sample.xlsx');
