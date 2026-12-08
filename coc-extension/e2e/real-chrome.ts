// Launches Chromium ourselves and attaches over CDP, because Playwright's own launch renames every download to a GUID
// and hides the real path. Here the profile's download folder is a scratch dir and downloads keep their real names.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContext, type Worker } from '@playwright/test';
import { login, openNewCoc } from '../../src/flows';

export interface RealChrome { ctx: BrowserContext; sw: Worker; downloads: string; close: () => Promise<void> }

export async function launchRealChrome(port: number): Promise<RealChrome> {
  const profile = mkdtempSync(join(tmpdir(), 'coc-real-'));
  const downloads = join(profile, 'dl');
  mkdirSync(join(profile, 'Default'), { recursive: true });
  mkdirSync(downloads);
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }));
  const dist = resolve(__dirname, '../dist');
  const proc: ChildProcess = spawn(chromium.executablePath(), ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run', '--window-size=1280,1000', 'about:blank'], { stdio: 'ignore' });
  let browser;
  for (let i = 0; !browser && i < 30; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => undefined);
    if (!browser) await new Promise((r) => setTimeout(r, 500));
  }
  if (!browser) { proc.kill(); throw new Error('Chromium did not start'); }
  await (await browser.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'default' } as never); // undo Playwright's interception
  const ctx = browser.contexts()[0];

  // login in a normal browser and hand over the session cookies (see extension.spec.ts for why)
  const b2 = await chromium.launch();
  const boot = await b2.newPage({ baseURL: process.env.BASE_URL });
  await login(boot, process.env.IINSURE_USER!, process.env.IINSURE_PASSWORD!);
  await openNewCoc(boot);
  await ctx.addCookies((await boot.context().storageState()).cookies);
  await b2.close();

  let sw: Worker | undefined;
  for (let i = 0; !sw && i < 30; i++) {
    for (const w of ctx.serviceWorkers()) if ((await w.evaluate(() => chrome.runtime.getManifest().name).catch(() => '')) === 'COC Bulk Poster') sw = w;
    if (!sw) await new Promise((r) => setTimeout(r, 300));
  }
  if (!sw) { proc.kill(); throw new Error('extension service worker not found'); }
  return { ctx, sw, downloads, close: async () => { await browser.close().catch(() => {}); proc.kill(); } };
}
