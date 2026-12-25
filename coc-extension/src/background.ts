// Service worker: saves the PDF the content script captured (plan 6.5, Approach B) into Downloads/<folder>/.
import { endPrint, MAX_TABS, mergeRun, PAR_KEY, printsPending, requeue, takePrint, SESS_KEY, sessionIdFrom, splitRows, type ParChunk, type ParMsg, type ParRun, type ParTab, type Sessions } from './parallel';
import { printFolderName, type PrintReply } from './verify';

async function save(m: { url: string; folder?: string; fileName: string }): Promise<PrintReply> {
  try {
    const id = await chrome.downloads.download({
      url: m.url, // data: URL with the PDF bytes
      filename: m.folder ? `${m.folder}/${m.fileName}` : m.fileName, // relative to Downloads; Chrome creates the subfolder
      saveAs: false, // no per-file location prompt
      conflictAction: 'uniquify',
    });
    // Polling instead of onChanged: a small file can finish before a listener is attached.
    for (let i = 0; i < 150; i++) {
      const [d] = await chrome.downloads.search({ id });
      if (d?.state === 'complete') return { type: 'print-saved', downloadId: id, fileName: d.filename.split(/[\\/]/).pop() ?? m.fileName };
      if (d?.state === 'interrupted') return { type: 'print-failed', reason: `download interrupted: ${d.error ?? 'unknown'}` };
      await new Promise((r) => setTimeout(r, 200));
    }
    return { type: 'print-failed', reason: 'download did not finish within 30 s' };
  } catch (e) {
    return { type: 'print-failed', reason: `download failed: ${(e as Error).message}` };
  }
}

chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (m?.type !== 'print-save') return;
  void save(m).then(send);
  return true; // answer asynchronously
});

// Unthrottled sleep for content scripts in background tabs (dom.ts sleep).
chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (m?.type !== 'sleep') return;
  setTimeout(() => send(true), Number(m.ms) || 0);
  return true;
});

// ---- Parallel-run coordinator (docs/PLAN_PARALLEL.md). State lives in storage.session: the worker can be killed between messages.
const getRun = async () => ((await chrome.storage.session.get(PAR_KEY))[PAR_KEY] as ParRun | undefined) ?? null;
const setRun = (run: ParRun) => chrome.storage.session.set({ [PAR_KEY]: run });

function chunk(run: ParRun, t: ParTab): ParChunk {
  return { id: run.id, k: t.k, rows: t.rowNos.map((n) => run.rows[n - 1]), rowNos: t.rowNos, post: run.post, print: run.printer ? { ...run.print, enabled: false } : run.print, printFolder: run.printFolder, tabs: run.tabs.length };
}
// ---- Per-tab iWrite sessions (phase 5). A cookie-less GET of the login's handover link (valid until the clock minute ends) makes a new session;
// its id is read from the page's rewritten links, so the browser's own cookie (the lead tab's session) is never touched.
// Still logged in? Checked with the id in the URL (no cookie). Loading the header page also clears that session's current policy.
const sessionOk = async (origin: string, id: string) =>
  (await (await fetch(`${origin}/iWrite/coc/createNewCocPolicy;jsessionid=${id}`, { credentials: 'omit' })).text()).includes('cocHeaderForm');
// The link dies when the server's clock reaches the next minute (live 2026-12-25, 5 of 5), so a login at :58 leaves 2 s: ask for all
// at once (4 worker tabs + the hidden printer), each one checked, and ask again for the missing ones while the link lives.
async function makeSessions(url: string): Promise<{ made: number }> {
  const origin = new URL(url).origin;
  const ids: string[] = [];
  const end = Date.now() + 25_000;
  for (let round = 0; ids.length < MAX_TABS && round < 4 && Date.now() < end; round++) {
    await Promise.all(Array.from({ length: MAX_TABS - ids.length }, async () => {
      const id = await fetch(url, { credentials: 'omit' }).then((r) => r.text()).then(sessionIdFrom).catch(() => null);
      if (id && (await sessionOk(origin, id).catch(() => false)) && !ids.includes(id)) ids.push(id);
    }));
  }
  await chrome.storage.session.set({ [SESS_KEY]: { ids, at: Date.now() } satisfies Sessions });
  return { made: ids.length };
}
const ALL_TYPES = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'] as chrome.declarativeNetRequest.ResourceType[];
// Every iWrite request of this tab carries its own session cookie; the server's Set-Cookie is dropped so the shared cookie jar stays the lead's.
const pin = (tabId: number, origin: string, id: string) => chrome.declarativeNetRequest.updateSessionRules({
  removeRuleIds: [tabId],
  addRules: [{
    id: tabId, priority: 1,
    condition: { tabIds: [tabId], urlFilter: `|${origin}/iWrite/`, resourceTypes: ALL_TYPES },
    action: {
      type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
      requestHeaders: [{ header: 'cookie', operation: 'set' as chrome.declarativeNetRequest.HeaderOperation, value: `JSESSIONID=${id}` }],
      responseHeaders: [{ header: 'set-cookie', operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation }],
    },
  }],
});
// The hidden printer has no tab id (-1), and neither do this worker's own requests (session making and checking), which must not carry
// its cookie: so only the frame itself and what that frame requests. Ids 1 and 2: Chrome's tab ids are far larger.
const pinPrinter = (origin: string, id: string) => chrome.declarativeNetRequest.updateSessionRules({
  removeRuleIds: [1, 2],
  addRules: [
    { resourceTypes: ['sub_frame'] as chrome.declarativeNetRequest.ResourceType[] },
    { resourceTypes: ALL_TYPES.filter((t) => t !== 'main_frame' && t !== 'sub_frame'), initiatorDomains: [new URL(origin).hostname] },
  ].map((c, i) => ({
    id: i + 1, priority: 1,
    condition: { ...c, tabIds: [-1], urlFilter: `|${origin}/iWrite/` },
    action: {
      type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
      requestHeaders: [{ header: 'cookie', operation: 'set' as chrome.declarativeNetRequest.HeaderOperation, value: `JSESSIONID=${id}` }],
      responseHeaders: ['set-cookie', 'x-frame-options'].map((header) => ({ header, operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation })),
    },
  })),
});
const unpinAll = async () => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: (await chrome.declarativeNetRequest.getSessionRules()).map((r) => r.id) });

// A page that never loaded (connection dropped) cannot report, so the run would wait for it forever. After 60 s without an answer,
// open the page the tab can go on from. This only loads a page: steps.ts then records the interrupted row as failed and goes on.
const silentSince = new Map<number, number>();
async function revive(run: ParRun, origin: string) {
  for (const { tabId, progress } of run.tabs) {
    if (tabId === run.leadTabId || (progress && progress.status !== 'running')) continue;
    const alive = await chrome.tabs.sendMessage(tabId, { type: 'ping' }).then(() => true, () => false);
    if (alive) silentSince.delete(tabId);
    else if (!silentSince.has(tabId)) silentSince.set(tabId, Date.now());
    else if (Date.now() - silentSince.get(tabId)! > 60_000) {
      silentSince.delete(tabId);
      await chrome.tabs.update(tabId, { url: `${origin}${progress?.step.startsWith('coc-') ? '/iWrite/generateCsv' : '/iWrite/coc/createNewCocPolicy'}` }).catch(() => {}); // closed meanwhile
    }
  }
}
let reviving = false;

// ---- The hidden printer (docs/PLAN_PRINTER.md): an offscreen document, invisible to the user, that prints what the tabs have posted.
let printerSeen = Date.now(); // its last message
const closePrinter = () => chrome.offscreen.closeDocument().catch(() => {}); // none open
async function openPrinter(origin: string) {
  await closePrinter();
  printerSeen = Date.now();
  await chrome.offscreen.createDocument({
    url: `printer.html?origin=${encodeURIComponent(origin)}`, reasons: ['IFRAME_SCRIPTING' as chrome.offscreen.Reason],
    justification: 'Prints the COC of each posted policy while the tabs go on posting.',
  }).catch(() => {}); // tendPrinter tries again
}
// No sign of life for 60 s: open it again. It must never keep the run from ending, so give up when that does not help.
async function tendPrinter(run: ParRun, origin: string) {
  const p = run.printer;
  if (!p || p.gaveUp || run.merged || Date.now() - printerSeen < 60_000) return;
  requeue(run);
  if (++p.restarts > 3) {
    p.gaveUp = 'the hidden printer could not open the COC Module';
    await closePrinter();
  } else await openPrinter(origin);
  settle(run);
  await setRun(run);
}

// Merge once every tab has ended and the printer has nothing left to do.
function settle(run: ParRun) {
  if (run.merged || printsPending(run) || !run.tabs.every((t) => t.progress && t.progress.status !== 'running')) return;
  run.merged = mergeRun(run, new Date());
  if (run.printer) void closePrinter();
}

async function handle(m: ParMsg, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const tabId = sender.tab?.id;
  const run = await getRun();
  const tab = run?.tabs.find((t) => t.tabId === tabId);
  switch (m.type) {
    case 'par-start': {
      if (run && !run.merged) throw new Error('a parallel run is already active');
      if (tabId === undefined || !sender.url) throw new Error('par-start must come from a tab');
      const split = splitRows(m.rows.length, m.tabs);
      if (!split.length) throw new Error('no rows');
      const origin = new URL(sender.url).origin;
      await unpinAll(); // a run that was never cleared: its rules must not touch the session checks below
      await minting; // Run clicked right after login: the sessions may still be in the making
      // Worker tabs must not share the lead's session (tabs crossed over on one session, 2026-12-18/22): one fresh session each.
      const made = (await chrome.storage.session.get(SESS_KEY))[SESS_KEY] as Sessions | undefined;
      const ids = made?.ids ?? [];
      const ok: string[] = [];
      for (const id of ids) if (ok.length < split.length && (await sessionOk(origin, id).catch(() => false))) ok.push(id);
      if (ok.length < split.length - 1) {
        const why = !made ? 'the extension has not seen a login since it was loaded or the browser started'
          : `${ids.length} were made at the login of ${new Date(made.at).toLocaleTimeString()}, ${ok.length} still work`;
        throw new Error(`${split.length - 1} extra iWrite sessions are needed (${why}). Log out, log in again, then start the run within a few minutes. Avoid the last seconds of a clock minute: iWrite's login link stops working when the minute ends. Or run in 1 tab.`);
      }
      const next: ParRun = {
        id: Date.now().toString(36), leadTabId: tabId, rows: m.rows, post: m.post, print: m.print, startedAt: Date.now(), stop: false, tabs: [],
        printFolder: m.rows.length >= 2 ? printFolderName(new Date()) : undefined,
      };
      for (const [k, idx] of split.entries()) {
        let id = tabId;
        if (k > 0) { // blank first: the session rule must exist before the tab's first iWrite request
          id = (await chrome.tabs.create({ url: 'about:blank', active: false })).id!;
          await pin(id, origin, ok[k - 1]);
          await chrome.tabs.update(id, { autoDiscardable: false, url: `${origin}/iWrite/coc/createNewCocPolicy` });
        }
        next.tabs.push({ tabId: id, k, rowNos: idx.map((r) => r + 1), claimed: k === 0 });
      }
      // One more session than the worker tabs need: the hidden printer's. Without it each tab prints its own rows.
      if (m.post && m.print.enabled && split.length > 1 && ok.length >= split.length) {
        next.printer = { restarts: 0, jobs: {} };
        await pinPrinter(origin, ok[split.length - 1]);
        await openPrinter(origin);
      }
      await setRun(next);
      return chunk(next, next.tabs[0]);
    }
    case 'par-claim':
      if (!run || !tab || tab.claimed || run.merged) return null;
      tab.claimed = true;
      await setRun(run);
      return chunk(run, tab);
    case 'par-update':
      if (!run || !tab || run.id !== m.id) return { stop: false };
      tab.progress = m.progress;
      settle(run);
      await setRun(run);
      return { stop: run.stop };
    case 'par-status': // the lead polls this while the run lasts
      if (run && sender.url) await tendPrinter(run, new URL(sender.url).origin);
      if (run && !run.merged && !reviving && sender.url) {
        reviving = true; // not awaited: a tab that is slow to answer must not hold up the others' reports
        void revive(run, new URL(sender.url).origin).finally(() => { reviving = false; });
      }
      return run;
    case 'par-stop':
      if (run) { run.stop = true; settle(run); await setRun(run); } // settle: maybe only the printer was still busy
      return { ok: true };
    case 'par-print-next': {
      printerSeen = Date.now();
      if (!run?.printer || run.merged) return 'end';
      if (m.first) requeue(run);
      const job = takePrint(run);
      settle(run);
      if (job || m.first || run.merged) await setRun(run);
      return job ?? 'wait';
    }
    case 'par-print-done':
      printerSeen = Date.now();
      if (run?.printer && !run.merged) {
        endPrint(run, m.row, m.outcome);
        if (m.outcome.print === 'saved') run.printer.restarts = 0;
        settle(run);
        await setRun(run);
      }
      return { ok: true };
    case 'par-print-alive':
      printerSeen = Date.now();
      return { ok: true };
    case 'par-clear':
      await chrome.storage.session.remove(PAR_KEY);
      await unpinAll();
      return { ok: true };
  }
}

// One chain for every par handler: 5 tabs reporting at once must not lose read-modify-write updates.
let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => {
  const p = chain.then(f);
  chain = p.catch(() => {});
  return p;
};

// Outside the chain: it takes up to 25 s, and every iWrite page waits for its par-claim answer before it shows the extension.
let minting: Promise<unknown> = Promise.resolve();
chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (m?.type !== 'sess-handover') return;
  minting = minting.then(() => makeSessions(m.url)).catch(() => {});
  void minting.then(send);
  return true;
});

chrome.runtime.onMessage.addListener((m, sender, send) => {
  if (typeof m?.type !== 'string' || !m.type.startsWith('par-')) return;
  void serial(() => handle(m as ParMsg, sender)).then(send, (e: Error) => send({ error: e.message }));
  return true;
});

// A closed tab can never report: mark it so the run can still end and merge.
chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId] }).catch(() => {});
  void serial(async () => {
    const run = await getRun();
    const t = run?.tabs.find((x) => x.tabId === tabId);
    if (!run || run.merged || !t || (t.progress && t.progress.status !== 'running')) return;
    const p = t.progress;
    t.progress = { status: 'error', error: 'tab closed', i: p?.i ?? 0, n: t.rowNos.length, step: p?.step ?? 'header', polno: p?.polno ?? '', results: p?.results ?? [], startedAt: p?.startedAt, endedAt: Date.now() };
    settle(run);
    await setRun(run);
  });
});
