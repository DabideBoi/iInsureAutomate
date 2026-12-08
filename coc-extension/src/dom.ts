import { COMMON, DETAILS, HEADER } from '../../src/selectors';
import type { AgentInput, DateInput, HeaderInput, RiskInput } from '../../src/flows';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel);

export function must<T extends HTMLElement = HTMLElement>(sel: string): T {
  const el = $<T>(sel);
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
  await selectValue(HEADER.branchCode, h.branch);
  await waitIdle();
  await selectValue(HEADER.prodcode, h.prod);
  await waitIdle();
  await setDate(HEADER.inceptionMonth, HEADER.inceptionDay, HEADER.inceptionYear, h.inception);
  await selectValue(HEADER.paymentPlan, h.paymentPlan);
  await setDate(HEADER.expiryMonth, HEADER.expiryDay, HEADER.expiryYear, h.expiry);
  if (h.masterClient) setValue(HEADER.masterClient, h.masterClient);
  setValue(HEADER.assuredName1, h.assuredName1);
  setValue(HEADER.assuredName2, h.assuredName2);
  setValue(HEADER.address1, h.address1);
  setValue(HEADER.address2, h.address2);
  await selectLabel(HEADER.province, h.province);
  const postal = must<HTMLSelectElement>(HEADER.postal);
  await waitFor(() => postal.options.length !== 1 || null, 'postal list (AJAX)'); // AJAX fills it
  if (h.postal) await selectLabel(HEADER.postal, h.postal);
  else { postal.selectedIndex = 1; fire(postal); }
  if (h.contactType) await selectValue(HEADER.contactType, h.contactType);
  if (h.contactNumber) setValue(HEADER.contactNumber, h.contactNumber);
  if (h.email) setValue(HEADER.email, h.email);
  await selectAgent(h.agent);
}

/** Opens Car Details and fills it. Does not click Add to List. */
export async function fillRisk(r: RiskInput) {
  must(DETAILS.newBtn).click();
  await waitFor(() => visible($(DETAILS.plateNumber)), 'Car Details form');
  await selectValue(DETAILS.coverType, r.coverType);
  if (r.manualCocNo) {
    must(DETAILS.manualCoc).click();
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
