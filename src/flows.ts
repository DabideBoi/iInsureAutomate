import { expect, Locator, Page } from '@playwright/test';
import { COMMON, DETAILS, HEADER, LOGIN, MENU } from './selectors';

export type DateInput = { y: number; m: number; d: number } | null; // m = 1-12

export interface AgentInput { branch: string; search: string; code: string }

export interface HeaderInput {
  branch: string; prod: string; paymentPlan: 'E' | 'Q' | 'O';
  inception: DateInput; expiry: DateInput; masterClient: string | null;
  assuredName1: string; assuredName2: string; address1: string; address2: string;
  province: string; postal: string | null;
  contactType: 'H' | 'O' | 'M' | null; contactNumber: string; email: string;
  agent: AgentInput;
}

/** Authenticate dialog values (AL/DS/SI). Codes are the dropdown option values. */
export interface AuthInput { regType: string; mvType: string; taxType: string; mvPremType: string }

export interface RiskInput {
  auth?: AuthInput; // set only for AL/DS/SI rows; authNo is then blank until authenticated
  coverType: '06' | '07'; manualCocNo: string | null; authNo: string;
  assignee1: string | null; assignee2: string;
  plateNumber: string; manufacturer: string; makeModel: string;
  engineCapacity: 'L' | 'M' | 'H'; bodyType: string; color: string;
  yearModel: string; seats: string; engineNumber: string;
  vehicleType: string; chassisNumber: string; mvFileNumber: string;
}

export interface RiskRow {
  assured: string; plate: string; makeModel: string; engine: string;
  chassis: string; cocNo: string; authNo: string; totalAmount: string;
}

// Click something that triggers a full-page post-back and wait until the new page is settled.
async function clickAndWaitForPage(page: Page, target: Locator) {
  const loaded = page.waitForEvent('load');
  await target.click();
  await loaded;
  await page.waitForLoadState('networkidle');
}

// Year and seats inputs have a keypress digit filter, so fill() does not work.
async function typeDigits(field: Locator, value: string) {
  await field.clear();
  await field.pressSequentially(value);
}

export async function assertNoValidationErrors(page: Page, step: string) {
  const texts = [
    ...(await page.getByText(COMMON.validationText).allInnerTexts()),
    ...(await page.locator(COMMON.validationBanner).allInnerTexts()),
  ]
    .map((t) => t.trim())
    .filter(Boolean);
  const unique = [...new Set(texts)];
  if (unique.length) throw new Error(`Validation errors at "${step}": ${unique.join(' | ')}`);
}

// ---------- Phase 3: login ----------

export async function login(page: Page, user: string, password: string) {
  await page.goto('/iInsure/index.action');
  await page.locator(LOGIN.userId).fill(user);
  await page.locator(LOGIN.password).fill(password);
  await page.locator(LOGIN.submit).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/index.action')).catch(() => {});
  if (await page.locator(LOGIN.form).isVisible()) throw new Error('Login failed');
  // The login cookie only covers /iInsure; clicking the iWrite menu item creates the /iWrite session.
  await clickAndWaitForPage(page, page.locator(MENU.iInsureIWrite));
}

export async function openNewCoc(page: Page) {
  await clickAndWaitForPage(page, page.locator(MENU.iWriteCoc));
  if (!(await page.locator(HEADER.form).isVisible())) {
    throw new Error(`COC header form not visible at ${page.url()}`);
  }
}

// ---------- Phase 4: header ----------

async function setDate(
  page: Page,
  sel: { month: string; day: string; year: string },
  date: DateInput,
) {
  if (!date) return;
  await page.locator(sel.month).selectOption(String(date.m - 1)); // 0-based
  // Day label format ("3" vs "03") is not mapped, so match either.
  const dayValue = await page
    .locator(`${sel.day} option`)
    .filter({ hasText: new RegExp(`^\\s*0?${date.d}\\s*$`) })
    .first()
    .getAttribute('value');
  await page.locator(sel.day).selectOption(dayValue ?? { label: String(date.d) });
  await typeDigits(page.locator(sel.year), String(date.y));
}

export async function fillHeader(page: Page, h: HeaderInput) {
  await page.locator(HEADER.branchCode).selectOption(h.branch);
  await page.waitForLoadState('networkidle');
  await page.locator(HEADER.prodcode).selectOption(h.prod);
  await page.waitForLoadState('networkidle');

  await setDate(page, { month: HEADER.inceptionMonth, day: HEADER.inceptionDay, year: HEADER.inceptionYear }, h.inception);
  await page.locator(HEADER.paymentPlan).selectOption(h.paymentPlan);
  await setDate(page, { month: HEADER.expiryMonth, day: HEADER.expiryDay, year: HEADER.expiryYear }, h.expiry);

  if (h.masterClient) await page.locator(HEADER.masterClient).fill(h.masterClient);

  await page.locator(HEADER.assuredName1).fill(h.assuredName1);
  await page.locator(HEADER.assuredName2).fill(h.assuredName2);
  await page.locator(HEADER.address1).fill(h.address1);
  await page.locator(HEADER.address2).fill(h.address2);

  await page.locator(HEADER.province).selectOption({ label: h.province });
  await expect(page.locator(`${HEADER.postal} option`)).not.toHaveCount(1); // AJAX fills postal
  await page.locator(HEADER.postal).selectOption(h.postal ? { label: h.postal } : { index: 1 });

  if (h.contactType) await page.locator(HEADER.contactType).selectOption(h.contactType);
  if (h.contactNumber) await page.locator(HEADER.contactNumber).fill(h.contactNumber);
  if (h.email) await page.locator(HEADER.email).fill(h.email);

  await selectAgent(page, h.agent);
}

/** Next on the header; returns the policy number. A saved policy exists after this call. */
export async function goToDetails(page: Page): Promise<string> {
  let clicks = 0;
  while (clicks < 2 && !(await page.locator(DETAILS.grid).isVisible())) {
    await clickAndWaitForPage(page, page.locator(HEADER.next));
    clicks++;
    await assertNoValidationErrors(page, 'Policy Header');
  }
  console.log(`Next clicks needed: ${clicks}`);
  if (!(await page.locator(DETAILS.grid).isVisible())) {
    throw new Error(`Policy Details grid not visible after ${clicks} Next click(s) at ${page.url()}`);
  }
  return (await page.locator(DETAILS.polno).inputValue()).trim();
}

// ---------- Phase 5: agent ----------

export async function selectAgent(page: Page, a: AgentInput) {
  const dlg = HEADER.agentDialog;
  await page.locator(HEADER.getAgent).click();
  await expect(page.locator(dlg.root)).toBeVisible();
  await page.locator(dlg.branch).selectOption(a.branch);
  // Search box and Submit stay disabled until a category is chosen; 'L' = Last name.
  await page.locator(dlg.category).selectOption('L');
  await page.locator(dlg.search).fill(a.search);
  await page.locator(dlg.submit).click();
  const row = page
    .locator(dlg.resultRows)
    .filter({ has: page.locator('td:first-child', { hasText: new RegExp(`^\\s*${a.code}\\s*$`) }) });
  await row.click();
  await expect(page.locator(HEADER.agentCode)).toHaveValue(a.code);
}

// ---------- Phase 6: risk ----------

export async function addRisk(page: Page, r: RiskInput) {
  await page.locator(DETAILS.newBtn).click();
  await expect(page.locator(DETAILS.plateNumber)).toBeVisible();

  await page.locator(DETAILS.coverType).selectOption(r.coverType);
  if (r.manualCocNo) {
    await page.locator(DETAILS.manualCoc).check();
    await page.locator(DETAILS.cocNumber).fill(r.manualCocNo);
  }

  await page.locator(DETAILS.authNumber).fill(r.authNo);
  if (r.assignee1) await page.locator(DETAILS.assignee1).fill(r.assignee1); // else keep prefilled
  if (r.assignee2) await page.locator(DETAILS.assignee2).fill(r.assignee2);
  await page.locator(DETAILS.plateNumber).fill(r.plateNumber);
  await page.locator(DETAILS.manufacturer).fill(r.manufacturer);
  await page.locator(DETAILS.makeModel).fill(r.makeModel);

  await page.locator(DETAILS.engineCapacity).selectOption(r.engineCapacity);
  await page.locator(DETAILS.bodyType).selectOption(r.bodyType);
  await page.locator(DETAILS.yearModel).selectOption(r.yearModel);
  await page.locator(DETAILS.color).fill(r.color);
  await typeDigits(page.locator(DETAILS.seats), r.seats);

  await page.locator(DETAILS.engineNumber).fill(r.engineNumber);
  await page.locator(DETAILS.vehicleType).selectOption(r.vehicleType);
  await page.locator(DETAILS.chassisNumber).fill(r.chassisNumber);
  const mv = page.locator(DETAILS.mvNumber);
  await mv.fill(r.mvFileNumber);
  await mv.blur();

  await clickAndWaitForPage(page, page.locator(DETAILS.addToList));
  // Checked before the URL so a validation re-render gives a useful message, not a timeout.
  await assertNoValidationErrors(page, 'Car Details');
  // saveRisk briefly shows "Risk successfully created", then redirects here; the banner is gone by then.
  await expect(page).toHaveURL(/\/iWrite\/coc\/viewPolicyDetails.*success=true/);
  await expect(page.locator(DETAILS.rows)).toHaveCount(1);
}

export async function readRiskRow(page: Page, i = 0): Promise<RiskRow> {
  const c = (await page.locator(DETAILS.rows).nth(i).locator('td').allInnerTexts()).map((t) => t.trim());
  return {
    assured: c[2], plate: c[3], makeModel: c[4], engine: c[5],
    chassis: c[6], cocNo: c[7], authNo: c[8],
    totalAmount: await page.locator(DETAILS.totalAmount).inputValue(),
  };
}

// ---------- Phase 7: post (FINAL — never called unless SKIP_POST=false) ----------

export async function postPolicy(page: Page) {
  page.once('dialog', (d) => d.accept()); // safety net; none was seen
  await page.locator(DETAILS.post).click();
  await page.waitForURL(/\/iWrite\/coc\/createNewCocPolicy/);
  await expect(page.locator(COMMON.successBanner)).toContainText('Policy was successfully posted');
}
