import { COC_GRID, COC_MODULE as CM, COMMON, DETAILS, HEADER } from '../../src/selectors';
import { polDigits, type CocFilter } from './verify';
import type { AgentInput, DateInput, HeaderInput, RiskInput } from '../../src/flows';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

// Waits in the service worker: Chrome/Edge throttle timers in background tabs (>=1 s, ~1/min after 5 min hidden), its timers not.
// Plain timer when loaded outside the extension (coc-module.spec injects this file into the page).
const pageSleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const sleep = (ms: number): Promise<unknown> =>
  globalThis.chrome?.runtime?.id ? chrome.runtime.sendMessage({ type: 'sleep', ms }).catch(() => pageSleep(ms)) : pageSleep(ms); // worker restarted: a wait must not fail the row
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel);

export function must<T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Element not found: ${sel}`);
  return el;
}

export const visible = (el: HTMLElement | null) =>
  !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

export async function waitFor<T>(fn: () => T | null | undefined | false, what: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(100);
    document.dispatchEvent(new Event('coc-tick')); // page-hook.ts: moves the page's dialog animations on
  }
}

// Replaces Playwright's networkidle: page-hook.ts (MAIN world) publishes the in-flight XHR count on <html>.
export async function waitIdle() {
  await sleep(200);
  await waitFor(() => Number(document.documentElement.dataset.cocXhr ?? 0) === 0 || null, 'AJAX to finish');
}

export const ready = () => waitFor(() => document.readyState === 'complete' || null, 'page load');

// Native events so jQuery 1.4.2 handlers and inline onchange attributes fire.
function fire(el: Field) {
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function setValue(sel: string, value: string) {
  const el = must<Field>(sel);
  el.focus();
  el.value = value;
  fire(el);
  el.blur();
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

// Options can arrive by AJAX (prod after branch), so wait for the option instead of failing at once.
async function selectBy(sel: string, match: (o: HTMLOptionElement) => boolean, what: string) {
  const el = must<HTMLSelectElement>(sel);
  const opt = await waitFor(() => [...el.options].find(match), `option ${what} in ${sel}`, 10_000);
  el.focus();
  el.value = opt.value;
  fire(el);
  el.blur();
}
export const selectValue = (sel: string, value: string) => selectBy(sel, (o) => o.value === value, `value "${value}"`);
export const selectLabel = (sel: string, label: string) => selectBy(sel, (o) => norm(o.text) === label, `label "${label}"`);

async function setDate(m: string, d: string, y: string, date: DateInput) {
  if (!date) return;
  await selectValue(m, String(date.m - 1)); // month value is 0-based
  await selectBy(d, (o) => new RegExp(`^0?${date.d}$`).test(norm(o.text)), `day ${date.d}`); // "3" or "03"
  setValue(y, String(date.y));
}

export function validationErrors(): string[] {
  const banner = [...document.querySelectorAll(COMMON.validationBanner)].map((e) => norm(e.textContent));
  const inline = [...document.querySelectorAll('body *')]
    .filter((e) => !e.firstElementChild && COMMON.validationText.test(norm(e.textContent)))
    .map((e) => norm(e.textContent));
  return [...new Set([...banner, ...inline].filter(Boolean))];
}

async function selectAgent(a: AgentInput) {
  const dlg = HEADER.agentDialog;
  must(HEADER.getAgent).click();
  await waitFor(() => visible($(dlg.root)), 'agent dialog');
  // Playwright auto-waited here; the dialog's fields can arrive after the dialog opens.
  await waitFor(() => $(dlg.branch) && $(dlg.category) && $(dlg.search) && $(dlg.submit), 'agent dialog fields');
  await selectValue(dlg.branch, a.branch);
  await selectValue(dlg.category, 'L'); // search box and Submit stay disabled until a category is chosen
  setValue(dlg.search, a.search);
  must(dlg.submit).click();
  const row = await waitFor(
    () => [...document.querySelectorAll<HTMLElement>(dlg.resultRows)].find((r) => norm(r.querySelector('td')?.textContent) === a.code),
    `agent ${a.code} in search results`,
  );
  row.click();
  await waitFor(() => must<HTMLInputElement>(HEADER.agentCode).value === a.code || null, `agent code ${a.code} to be set`);
}

export async function fillHeader(h: HeaderInput) {
  // Branch, product and province each start their own lookup (other lists only): all at once, one wait.
  await selectValue(HEADER.branchCode, h.branch);
  await selectValue(HEADER.prodcode, h.prod);
  const postal = must<HTMLSelectElement>(HEADER.postal);
  postal.length = 1; // a retry finds the last try's list; picked from it, the AJAX refill below would blank it ("Please Select Post Code")
  await selectLabel(HEADER.province, h.province);
  await waitIdle();
  await setDate(HEADER.inceptionMonth, HEADER.inceptionDay, HEADER.inceptionYear, h.inception);
  await selectValue(HEADER.paymentPlan, h.paymentPlan);
  await setDate(HEADER.expiryMonth, HEADER.expiryDay, HEADER.expiryYear, h.expiry);
  if (h.masterClient) setValue(HEADER.masterClient, h.masterClient);
  setValue(HEADER.assuredName1, h.assuredName1);
  setValue(HEADER.assuredName2, h.assuredName2);
  setValue(HEADER.address1, h.address1);
  setValue(HEADER.address2, h.address2);
  await waitFor(() => postal.options.length !== 1 || null, 'postal list (AJAX)'); // AJAX fills it
  if (h.postal) await selectLabel(HEADER.postal, h.postal);
  else { postal.selectedIndex = 1; fire(postal); }
  if (h.contactType) await selectValue(HEADER.contactType, h.contactType);
  if (h.contactNumber) setValue(HEADER.contactNumber, h.contactNumber);
  if (h.email) setValue(HEADER.email, h.email);
  await selectAgent(h.agent);
}

/** Opens Car Details and fills it. Does not click Add to List. Safe to run again (steps.ts retries it). */
export async function fillRisk(r: RiskInput) {
  if (!visible($(DETAILS.plateNumber))) must(DETAILS.newBtn).click();
  await waitFor(() => visible($(DETAILS.plateNumber)), 'Car Details form');
  await selectValue(DETAILS.coverType, r.coverType);
  if (r.manualCocNo) {
    const manual = must<HTMLInputElement>(DETAILS.manualCoc);
    if (!manual.checked) manual.click(); // a toggle: a retry must not untick it
    setValue(DETAILS.cocNumber, r.manualCocNo);
  }
  setValue(DETAILS.authNumber, r.authNo);
  if (r.assignee1) setValue(DETAILS.assignee1, r.assignee1); // else keep the prefilled assured name
  if (r.assignee2) setValue(DETAILS.assignee2, r.assignee2);
  setValue(DETAILS.plateNumber, r.plateNumber);
  setValue(DETAILS.manufacturer, r.manufacturer);
  setValue(DETAILS.makeModel, r.makeModel);
  await selectValue(DETAILS.engineCapacity, r.engineCapacity);
  await selectValue(DETAILS.bodyType, r.bodyType);
  await selectValue(DETAILS.yearModel, r.yearModel);
  setValue(DETAILS.color, r.color);
  setValue(DETAILS.seats, r.seats);
  setValue(DETAILS.engineNumber, r.engineNumber);
  await selectValue(DETAILS.vehicleType, r.vehicleType);
  setValue(DETAILS.chassisNumber, r.chassisNumber);
  setValue(DETAILS.mvNumber, r.mvFileNumber);
  await waitIdle();
}

/** Briefly outlines what the extension is touching (2 px, 400 ms). */
export function flash(el: HTMLElement | null) {
  if (!el) return;
  const old = el.style.outline;
  el.style.outline = '2px solid #0b5cad';
  setTimeout(() => { el.style.outline = old; }, 400);
}

// ---- COC Module (/iWrite/generateCsv): verify + print. Read-only except submitPrintDialog(). ----

export interface GridRow { branch: string; prod: string; polno: string; loc: string; risk: string; cocNo: string; authNo: string; plate: string; tr: HTMLElement }

/** Reads the result grid. Empty array for "Nothing found". */
export function parseCocGrid(): GridRow[] {
  return [...document.querySelectorAll<HTMLElement>(CM.gridRows)]
    .filter((tr) => !tr.matches(CM.noData))
    .map((tr) => {
      const c = [...tr.querySelectorAll('td')].map((td) => norm(td.textContent));
      return { branch: c[COC_GRID.branch], prod: c[COC_GRID.prod], polno: c[COC_GRID.polno], loc: c[COC_GRID.loc], risk: c[COC_GRID.risk], cocNo: c[COC_GRID.cocNo], authNo: c[COC_GRID.authNo], plate: c[COC_GRID.plate], tr };
    });
}

/** Policy Number search; resolves once the AJAX result (rows or "nothing found") is in the grid. Read-only. */
export async function searchCoc(polno: string, filter: CocFilter): Promise<GridRow[]> {
  flash($(CM.field));
  await selectValue(CM.field, 'polno');
  flash($(CM.filter));
  await selectValue(CM.filter, filter);
  await waitFor(() => !must<HTMLInputElement>(CM.value).disabled || null, 'search box to enable');
  flash($(CM.value));
  setValue(CM.value, polDigits(polno));
  const previous = $(CM.results)?.firstElementChild; // the AJAX result replaces this node; never read the old grid as the new answer
  must(CM.submit).click();
  await waitIdle();
  await waitFor(
    () => (must<HTMLInputElement>(CM.filterUsed).value === filter && $(CM.results)?.firstElementChild !== previous && ($(CM.noData) || $(CM.rowCheckbox))) || null,
    'COC search result',
  );
  const rows = parseCocGrid();
  rows.forEach((r) => flash(r.tr));
  return rows;
}

/** Ticks only this row, opens "Notice Print Option". Prints nothing. */
export async function openPrintDialog(row: GridRow) {
  document.querySelectorAll<HTMLInputElement>(`${CM.rowCheckbox}:checked`).forEach((cb) => cb.click());
  const cb = must<HTMLInputElement>(CM.rowCheckbox, row.tr);
  flash(cb);
  cb.click(); // native click: its handler fills #policyNumberId
  await waitFor(() => must<HTMLInputElement>(CM.policyNumberId).value || null, 'policy key (#policyNumberId)');
  must(CM.printCoc).click();
  await waitFor(() => visible($(CM.printDialog)), 'Notice Print Option dialog');
}

export function setPrintOptions(o: { letterhead: 'N' | 'Y'; blankDates: 'N' | 'Y' }) {
  flash($(CM.letterhead));
  setValue(CM.letterhead, o.letterhead);
  flash($(CM.blankDates));
  setValue(CM.blankDates, o.blankDates);
}

const dialogButton = (text: string) =>
  [...(must(CM.printDialog).closest('.ui-dialog')?.querySelectorAll<HTMLElement>('button') ?? [])].find((b) => norm(b.textContent) === text);

/** PRINTS (POST /iWrite/printCoc, new tab). Caller must write the `printing` marker first and have Dabs's approval. */
export function submitPrintDialog() {
  const btn = dialogButton('Submit');
  if (!btn) throw new Error('Print dialog Submit button not found');
  document.documentElement.dataset.cocAutoConfirm = '1';
  try { btn.click(); } finally { delete document.documentElement.dataset.cocAutoConfirm; } // the page never reloads, so it would stay on
}

/** Clicks a jQuery UI dialog button (Submit/Cancel/OK) by its text. */
export function clickDialogButton(dialogSel: string, text: string) {
  const btn = [...(must(dialogSel).closest('.ui-dialog')?.querySelectorAll<HTMLElement>('button') ?? [])].find((b) => norm(b.textContent) === text);
  if (!btn) throw new Error(`Button "${text}" not found in ${dialogSel}`);
  btn.click();
}

export function cancelPrintDialog() {
  (dialogButton('Cancel') ?? must(CM.printDialog).closest('.ui-dialog')?.querySelector<HTMLElement>('.ui-dialog-titlebar-close'))?.click();
}
