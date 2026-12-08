import writeExcelFile from 'write-excel-file/node';
import { COLUMNS, SHEET } from '../src/excel';

// Reference codes for the template users. Partial lists: the site's dropdowns are the source of truth.
const lists = [
  ['Field', 'Value', 'Meaning'],
  ['coverType', '06', 'CTPL + PL'], ['coverType', '07', 'CTPL only'],
  ['paymentPlan', 'E', 'Evenly'], ['paymentPlan', 'Q', 'Taxes on 1st'], ['paymentPlan', 'O', 'One-time'],
  ['engineCapacity', 'L', 'Low'], ['engineCapacity', 'M', 'Medium'], ['engineCapacity', 'H', 'High'],
  ['contactType', 'H', 'Home'], ['contactType', 'O', 'Office'], ['contactType', 'M', 'Mobile'],
  ['bodyType', '84', 'Hatchback'], ['bodyType', '203', 'Hybrid'], ['bodyType', '150', 'Sedan'], ['bodyType', '161', 'Sports car'],
  ['vehicleType', '1', 'Private'], ['vehicleType', '2', 'Commercial'], ['vehicleType', '18', 'Tricycle'], ['vehicleType', '88', 'Private'],
  ['authNo', '', 'Exactly 12 characters'],
  ['inception / expiry', '', 'Optional. Use an Excel date, or leave blank'],
].map((r, n) => r.map((value) => ({ value, type: String, fontWeight: n === 0 ? ('bold' as const) : undefined })));

const header = COLUMNS.map((c) => ({ value: c, fontWeight: 'bold' as const }));

writeExcelFile([ // no top-level await: package is CommonJS
  { data: [header], sheet: SHEET },
  { data: lists, sheet: 'Lists' },
]).toFile('template/coc-template.xlsx');
