// Chromium with REALLY hidden background tabs, driven over raw CDP: Playwright forces every page visible, so timer throttling
// (the cause of frozen iWrite dialogs, 2026-12-24) never shows in its tests. With a mock port, iWrite's address is remapped to the mock:
// nothing that browser does can reach the real system. mockPort null = the REAL iWrite (bench-live.spec.ts only).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Target = { id: string; type: string; url: string; webSocketDebuggerUrl: string };

async function attach(t: Target) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0;
  const wait = new Map<number, (m: any) => void>();
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id) wait.get(m.id)?.(m);
    else if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true });
  };
  const send = (method: string, params: object = {}): Promise<any> => new Promise((ok, no) => {
    const id = ++n;
    wait.set(id, (m) => { wait.delete(id); if (m.error) no(new Error(m.error.message)); else ok(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const run = async <T>(expression: string): Promise<T> => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  return { send, run, close: () => ws.close() };
}

export async function launchHidden(mockPort: number | null, port: number, display: number) {
  const profile = mkdtempSync(join(tmpdir(), 'coc-hidden-'));
  const downloads = join(profile, 'dl');
  mkdirSync(join(profile, 'Default'), { recursive: true });
  mkdirSync(downloads);
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }));
  const dist = resolve(__dirname, '../dist');
  const x = spawn('Xvfb', [`:${display}`, '-screen', '0', '1300x1000x24'], { stdio: 'ignore' }); // headless has no hidden tabs
  await later(700);
  const proc = spawn(chromium.executablePath(), [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-sandbox',
    `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, ...(mockPort === null ? [] : [`--host-resolver-rules=MAP 172.16.29.243:80 127.0.0.1:${mockPort}`, '--no-proxy-server',
      '--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/2']), // Chrome waits 5 min before ~1 timer/min; here 2 s
    'about:blank'], { stdio: 'ignore', env: { ...process.env, DISPLAY: `:${display}` } });
  const targets = async (): Promise<Target[]> => (await fetch(`http://127.0.0.1:${port}/json`)).json() as Promise<Target[]>;
  const find = async (f: (t: Target) => boolean, script?: string) => {
    for (let i = 0; i < 60; i++) {
      for (const t of (await targets().catch(() => [])).filter(f)) {
        const a = await attach(t);
        if (!script || (await a.run(script).catch(() => false))) return a;
        a.close();
      }
      await later(250);
    }
    throw new Error('target not found');
  };
  const lead = await find((t) => t.type === 'page' && t.url === 'about:blank');
  await lead.send('Page.enable');
  const sw = await find((t) => t.type === 'service_worker' && t.url.endsWith('/background.js'), `chrome.runtime.getManifest().name === 'COC Bulk Poster'`); // Chromium's built-in extensions have a background.js too
  return { lead, sw, targets, attach, downloads, close: () => { proc.kill(); x.kill(); } };
}
