// Phase 4: modal print options. UI only: never clicks Run (Run would save real policies).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { login, openNewCoc } from '../../src/flows';

let ctx: BrowserContext;
let page: Page;

test.beforeAll(async () => {
  const dist = resolve(__dirname, '../dist');
  ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'coc-prof-')), {
    channel: 'chromium', // new headless: supports extensions (the headless shell does not)
    headless: process.env.HEADED !== 'true',
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    baseURL: process.env.BASE_URL,
  });
  const browser = await chromium.launch();
  const bootstrap = await browser.newPage({ baseURL: process.env.BASE_URL });
  await login(bootstrap, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(bootstrap);
  await ctx.addCookies((await bootstrap.context().storageState()).cookies);
  await browser.close();
  page = await ctx.newPage();
  await page.goto('/iWrite/coc/createNewCocPolicy');
  await expect(page.locator('#cocHeaderForm')).toBeVisible();
});
test.afterAll(() => ctx?.close());

test('print options appear only with Post ticked, with the plan defaults', async () => {
  const m = (sel: string) => page.locator(`#coc-ext-host ${sel}`); // one selector: chained locators don't pierce the shadow root
  await m('#fab').click();
  await expect(m('#after')).toBeHidden();
  await m('#post').check();
  await expect(m('#after')).toBeVisible();
  await expect(m('#vp')).toBeChecked();
  await expect(m('input[name=lh][value=N]')).toBeChecked();
  await expect(m('input[name=bd][value=N]')).toBeChecked();
  await m('#vp').uncheck();
  await expect(m('#vpopts')).toBeHidden();
  await m('#post').uncheck();
  await expect(m('#after')).toBeHidden();
  expect(await page.evaluate(() => sessionStorage.getItem('coc-ext-run'))).toBeNull(); // nothing started
});
