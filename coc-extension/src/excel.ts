import { readSheet } from 'read-excel-file/web-worker'; // web-worker entry: no Worker spawn, so page CSP can't block it
import type { AuthInput, DateInput, HeaderInput, RiskInput } from '../../src/flows';

export interface PolicyRow { header: HeaderInput; risk: RiskInput }
export interface RowError { row: number; message: string } // row = Excel row number (header is row 1)

export const SHEET = 'Policies';

// Column titles in the template, in order. The parser matches them case-insensitively.
export const COLUMNS = [
  'branch', 'prod', 'paymentPlan', 'inception', 'expiry', 'masterClient',
  'assuredName1', 'assuredName2', 'address1', 'address2', 'province', 'postal',
  'contactType', 'contactNumber', 'email', 'agentBranch', 'agentSearch', 'agentCode',
  'coverType', 'manualCocNo', 'authNo', 'assignee1', 'assignee2', 'plateNumber',
  'manufacturer', 'makeModel', 'engineCapacity', 'bodyType', 'color', 'yearModel', 'seats',
  'engineNumber', 'vehicleType', 'chassisNumber', 'mvFileNumber',
  'regType', 'mvType', 'taxType', 'mvPremType',
] as const;
type Col = (typeof COLUMNS)[number];

const REQUIRED: Col[] = [
  'branch', 'prod', 'paymentPlan', 'assuredName1', 'address1', 'address2', 'province',
  'agentBranch', 'agentSearch', 'agentCode', 'coverType', 'plateNumber',
  'manufacturer', 'makeModel', 'engineCapacity', 'bodyType', 'color', 'yearModel', 'seats',
  'engineNumber', 'vehicleType', 'chassisNumber', 'mvFileNumber',
];
// These branches authenticate through the site before Post: authNo stays blank and the four auth columns are required.
export const AUTH_BRANCHES = ['AL', 'DS', 'SI'];
// Dropdown option values of the Authenticate dialog (docs/SELECTORS_LOG.md 2026-12-15).
const AUTH_CODES = {
  regType: ['N', 'R'],
  mvType: ['C', 'HB', 'LE', 'M', 'MO', 'MS', 'NC', 'NV', 'OB', 'SB', 'SV', 'TB', 'TC', 'TK', 'TL', 'UV'],
  taxType: ['1', '2', '3', '0'],
  mvPremType: ['1', '2', '3', '4', '5', '6', '7'],
} as const;
// Each of these must be unique across the file: the site checks them per policy and every run saves a real one.
const UNIQUE: Col[] = ['plateNumber', 'engineNumber', 'chassisNumber', 'mvFileNumber', 'authNo'];

function text(v: unknown): string {
  if (v == null) return '';
  // shortcut: cells over 15 digits lose precision in Excel itself; users must format those as text.
  return v instanceof Date ? '' : String(v).trim();
}

function toDate(v: unknown): DateInput | 'bad' {
  if (v == null || v === '') return null;
  if (!(v instanceof Date) || isNaN(+v)) return 'bad';
  return { y: v.getUTCFullYear(), m: v.getUTCMonth() + 1, d: v.getUTCDate() }; // m = 1-12
}

function oneOf<T extends string>(v: string, allowed: readonly T[]): v is T {
  return (allowed as readonly string[]).includes(v);
}

export function parsePolicies(data: unknown[][]): { rows: PolicyRow[]; errors: RowError[] } {
  const errors: RowError[] = [];
  const rows: PolicyRow[] = [];
  const titles = (data[0] ?? []).map((t) => text(t).toLowerCase());
  const idx = new Map<Col, number>();
  for (const c of COLUMNS) {
    const i = titles.indexOf(c.toLowerCase());
    if (i < 0) errors.push({ row: 1, message: `Missing column "${c}"` });
    else idx.set(c, i);
  }
  if (errors.length) return { rows, errors };

  const seen = new Map<string, number>(); // "col=value" -> first Excel row
  data.slice(1).forEach((cells, k) => {
    const row = k + 2;
    const start = errors.length;
    if (cells.every((c) => c == null || text(c) === '')) return; // blank line
    const v = (c: Col) => text(cells[idx.get(c)!]);
    const err = (m: string) => errors.push({ row, message: m });

    for (const c of REQUIRED) if (!v(c)) err(`${c} is required`);
    const coverType = v('coverType').padStart(2, '0'); // Excel turns 06 into 6
    if (v('coverType') && !oneOf(coverType, ['06', '07'])) err('coverType must be 06 or 07');
    if (v('paymentPlan') && !oneOf(v('paymentPlan'), ['E', 'Q', 'O'])) err('paymentPlan must be E, Q or O');
    if (v('engineCapacity') && !oneOf(v('engineCapacity'), ['L', 'M', 'H'])) err('engineCapacity must be L, M or H');
    if (v('contactType') && !oneOf(v('contactType'), ['H', 'O', 'M'])) err('contactType must be H, O or M');
    const needsAuth = AUTH_BRANCHES.includes(v('branch').toUpperCase());
    if (needsAuth) {
      if (v('authNo')) err(`authNo must be blank for branch ${v('branch')} (it is authenticated on the site)`);
      for (const c of Object.keys(AUTH_CODES) as (keyof typeof AUTH_CODES)[]) {
        if (!v(c)) err(`${c} is required for branch ${v('branch')}`);
        else if (!oneOf(v(c).toUpperCase(), AUTH_CODES[c])) err(`${c} must be one of ${AUTH_CODES[c].join(', ')}`);
      }
    } else if (!v('authNo')) err('authNo is required');
    else if (v('authNo').length !== 12) err('authNo must be exactly 12 characters');
    if (v('yearModel') && !/^\d{4}$/.test(v('yearModel'))) err('yearModel must be 4 digits');
    if (v('seats') && !/^\d+$/.test(v('seats'))) err('seats must be digits only');

    const inception = toDate(cells[idx.get('inception')!]);
    const expiry = toDate(cells[idx.get('expiry')!]);
    if (inception === 'bad') err('inception must be an Excel date');
    if (expiry === 'bad') err('expiry must be an Excel date');

    for (const c of UNIQUE) {
      if (!v(c)) continue;
      const key = `${c}=${v(c).toUpperCase()}`;
      const first = seen.get(key);
      if (first) err(`${c} "${v(c)}" is already used on row ${first}`);
      else seen.set(key, row);
    }

    if (errors.length !== start || inception === 'bad' || expiry === 'bad') return;
    rows.push({
      header: {
        branch: v('branch'), prod: v('prod'), paymentPlan: v('paymentPlan') as HeaderInput['paymentPlan'],
        inception, expiry, masterClient: v('masterClient') || null,
        assuredName1: v('assuredName1'), assuredName2: v('assuredName2'),
        address1: v('address1'), address2: v('address2'),
        province: v('province'), postal: v('postal') || null,
        contactType: (v('contactType') || null) as HeaderInput['contactType'],
        contactNumber: v('contactNumber'), email: v('email'),
        agent: { branch: v('agentBranch'), search: v('agentSearch'), code: v('agentCode') },
      },
      risk: {
        coverType: coverType as RiskInput['coverType'], manualCocNo: v('manualCocNo') || null, authNo: v('authNo'),
        auth: needsAuth ? (Object.fromEntries(Object.keys(AUTH_CODES).map((c) => [c, v(c as Col).toUpperCase()])) as unknown as AuthInput) : undefined,
        assignee1: v('assignee1') || null, assignee2: v('assignee2'),
        plateNumber: v('plateNumber'), manufacturer: v('manufacturer'), makeModel: v('makeModel'),
        engineCapacity: v('engineCapacity') as RiskInput['engineCapacity'], bodyType: v('bodyType'),
        color: v('color'), yearModel: v('yearModel'), seats: v('seats'),
        engineNumber: v('engineNumber'), vehicleType: v('vehicleType'),
        chassisNumber: v('chassisNumber'), mvFileNumber: v('mvFileNumber'),
      },
    });
  });
  if (!rows.length && !errors.length) errors.push({ row: 2, message: 'No policy rows found' });
  return { rows, errors };
}

export async function readPolicies(file: Blob) {
  return parsePolicies((await readSheet(file, SHEET)) as unknown[][]);
}
