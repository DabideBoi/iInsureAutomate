import { AUTH, COC_MODULE, COMMON, DETAILS, HEADER } from '../../src/selectors';
import { $, clickDialogButton, fillHeader, fillRisk, must, openPrintDialog, ready, searchCoc, selectValue, setPrintOptions, sleep, submitPrintDialog, validationErrors, visible, waitFor, type GridRow } from './dom';
import { lap, loadState, rowOf, saveState, type Result, type RunState, type TimingKey, type Timings } from './state';
import { printFileName, printFolderName, verifyRow, type PrintReply } from './verify';

const onHeaderPage = () => /\/iWrite\/coc\/createNewCocPolicy/.test(location.pathname);
const onViewRiskPage = () => /\/iWrite\/coc\/viewRisk/.test(location.pathname);
const onViewPage = () => /\/iWrite\/coc\/viewPolicy/.test(location.pathname);
const COC_HEADER_URL = '/iWrite/coc/createNewCocPolicy';
const rowNo = (s: RunState) => s.rowNos?.[s.i] ?? s.i + 1; // original Excel row (parallel chunks)

const MAX_SKIPS = 3; // rows failed in a row: past this the session is likely broken, so stop posting instead of leaving more half-saved policies

// A failed row is recorded and SKIPPED (Dabs, 2026-12-22): the run goes on with the next row. Nothing in the row is redone,
// because Next/Add to List save, Authenticate uses up an auth no and Post is final; only harmless actions were retried (tries()).
function fail(s: RunState, msg: string) {
  if (s.step.startsWith('coc-')) { // verify/print phase: s.i is past the last row, so no "row N+1" result
    return saveState({ ...s, status: 'error', error: `Verify/print (policy ${s.results[s.v]?.polno ?? '?'}): ${msg}` });
  }
  const polno = s.polno || $<HTMLInputElement>(DETAILS.polno)?.value.trim() || '';
  const saved = polno ? ` Policy ${polno} was saved and is not posted: clean it up by hand.`
    : s.step !== 'header' ? ' Next was clicked, so a policy may have been saved: check iWrite.' : '';
  const note = `${msg}${saved}`;
  const last = s.results[s.results.length - 1];
  if (last?.row === rowNo(s)) Object.assign(last, { status: 'failed', note }); // row already logged as added
  else s.results.push({ row: rowNo(s), polno, cocNo: '', status: 'failed', note });
  s.skips = (s.skips ?? 0) + 1;
  if (s.skips >= MAX_SKIPS) { // stop posting; rows already posted are still verified/printed, then the run ends as an error
    const left = s.rows.length - s.i - 1;
    s.error = `Stopped posting: ${s.skips} rows in a row failed${left ? `; the ${left} row(s) after row ${rowNo(s)} were not run` : ''}. Row ${rowNo(s)}: ${note}`;
    s.i = s.rows.length - 1;
  }
  nextRow(s, true);
}

// Saves the whole page (its inline scripts and the dialogs' current state) to Downloads, to find out why a step hung.
async function saveDebugPage(name: string) {
  try {
    const url = await new Promise<string>((ok, no) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.onerror = () => no(fr.error);
      fr.readAsDataURL(new Blob([document.documentElement.outerHTML], { type: 'text/html' }));
    });
    await chrome.runtime.sendMessage({ type: 'print-save', url, fileName: `${name}.html` }); // the background's save is a plain download
  } catch { /* diagnostics must never change the run */ }
}

// Retries an action that changes nothing on the server (filling fields, waiting, closing a dialog): 1 try + 2 retries.
async function tries<T>(f: () => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await f();
    } catch (e) {
      if (n >= 3) throw new Error(`${(e as Error).message} (3 tries)`);
    }
  }
}

// If the click doesn't lead to a new page, stop instead of sitting silent. Dies with the page on success.
function watchdog() {
  setTimeout(() => {
    const s = loadState();
    if (s?.status === 'running') {
      fail(s, 'No response from iWrite after 60 seconds. Check whether the policy was saved before retrying.');
    }
  }, 60_000);
}

function submit(s: RunState, step: RunState['step'], selector: string) {
  saveState({ ...s, step }); // marker first: a reload after this must never re-run the step
  must(selector).click();
  watchdog();
}

function postOrNext(s: RunState) {
  if (!s.post) return nextRow(s);
  // Post is final. Marker is written by submit() before the click.
  document.documentElement.dataset.cocAutoConfirm = '1';
  return submit(s, 'post-submitted', DETAILS.post);
}

/** viewRisk page: Authenticate -> dialog -> Submit (external API, never retried) -> check the result -> Update to List. */
async function authenticate(s: RunState) {
  const a = s.rows[s.i].risk.auth!;
  await tries(async () => {
    if (!visible($(AUTH.dialog))) must(AUTH.button).click();
    await waitFor(() => visible($(AUTH.dialog)), 'Authenticate dialog');
    await selectValue(AUTH.regType, a.regType);
    await selectValue(AUTH.mvType, a.mvType);
    await selectValue(AUTH.taxType, a.taxType);
    await selectValue(AUTH.mvPremType, a.mvPremType);
  });
  saveState({ ...s, step: 'auth-submitted' }); // marker first: the API call is not idempotent
  clickDialogButton(AUTH.dialog, 'Submit'); // never retried
  await tries(() => waitFor(() => visible($(AUTH.confirmDialog)), 'authentication result dialog', 60_000)); // waiting longer is harmless
  const authNo = must<HTMLInputElement>(DETAILS.authNumber).value.trim();
  if (!authNo || must<HTMLInputElement>(AUTH.flag).value !== 'P') {
    const why = $(AUTH.error)?.textContent?.trim() || $('.cocElseRow')?.textContent?.trim() || 'no Auth No returned';
    return fail(s, `Authentication failed: ${why}`);
  }
  // The modal result dialog's overlay swallows script clicks beneath it (live test 2026-12-15): close it first.
  // In a background tab the page's dialog animations run on throttled timers and an OK click can be lost (3 of ~60
  // background-tab rows, 2026-12-22, after waits got fast). OK only closes the dialog, so click it again every 2 s until closed.
  // 0.3.0 run: 3 rows where 20+ OK clicks over 45 s never closed it (cause unknown: the page's code is not visible to us).
  // So OK 5 times, then the title-bar X (closes the dialog only). Update is checked in the grid before Post either way.
  let clicks = 0, at = 0;
  try {
    await waitFor(() => {
      if (!visible($(AUTH.confirmDialog))) return true;
      if (Date.now() - at > 2000) {
        at = Date.now();
        if (++clicks <= 5) clickDialogButton(AUTH.confirmDialog, 'OK');
        else must(AUTH.confirmDialog).closest('.ui-dialog')?.querySelector<HTMLElement>('.ui-dialog-titlebar-close')?.click();
      }
      return null;
    }, 'authentication result dialog to close', 45_000);
  } catch (e) {
    await saveDebugPage(`auth-dialog-stuck-${s.polno}`);
    throw e;
  }
  submit({ ...s, step: 'update-submitted' }, 'update-submitted', AUTH.update); // Save = Update to List
}

function nextRow(s: RunState, afterFail = false) {
  if (!afterFail) s.skips = 0;
  s.i++;
  s.polno = '';
  s.nextClicks = 0;
  if (s.i >= s.rows.length) {
    // A parallel chunk verifies/prints its own rows too; its printFolder (one per Run) came with the chunk.
    if (s.post && s.print.enabled && s.results.some((r) => r.status === 'posted')) {
      s.step = 'coc-module';
      s.v = 0;
      if (!s.par && s.rows.length >= 2) s.printFolder = printFolderName(new Date());
      saveState(s);
      location.assign(COC_MODULE.url);
      return;
    }
    s.status = s.error ? 'error' : 'done';
    saveState(s);
    return;
  }
  s.step = 'header';
  saveState(s);
  if (onHeaderPage() && !afterFail) void advance();
  else location.assign(COC_HEADER_URL); // after a failure always a fresh page: no half-filled form carries over
}

// The server's print capacity is shared by all tabs: ~5 prints at once kept a PDF at ~6 s (2026-12-22); 15 (5 tabs x 3) made
// PDFs take 36–92 s, searches time out and slowed posting in the other tabs. So 5 tabs print 1 each, 2 tabs 2, 1 tab 3.
const PRINT_BUDGET = 5;
const printsInFlight = (s: RunState) => Math.min(3, Math.max(1, Math.floor(PRINT_BUDGET / (s.tabs ?? 1))));
const PRINT_REPLY_MS = 100_000; // page-hook tries a POST up to 3 times, 30 s each

/**
 * Ticks the row, sets the options, submits (PRINTS) and waits only until page-hook has SENT the POST, so the next row can go on
 * while the server builds this PDF. Returns { finish }: resolves to folder/file once the background saved it, or rejects.
 * (Wrapped in an object: an async function returning a bare promise would wait for it.)
 * A Submit that sent nothing (the dialog lost the click) is done again, up to 3 tries: no print was made, so none is repeated.
 */
async function startPrint(s: RunState, match: GridRow, cocNo: string, tm: Timings): Promise<{ finish: Promise<string> }> {
  const fileName = printFileName({ branch: match.branch, prod: match.prod, polno: match.polno, cocNo, authNo: '' });
  let at = Date.now();
  const lapTo = (k: TimingKey) => { const now = Date.now(); tm[k] = now - at; at = now; };
  const token = `${Date.now()}-${Math.random()}`; // not crypto.randomUUID: iWrite is http, not a secure context
  let sent = () => {};
  const sentP = new Promise<void>((r) => (sent = r));
  let gotResult = (_: { url?: string; error?: string }) => {};
  const resultP = new Promise<{ url?: string; error?: string }>((r) => (gotResult = r));
  const on = (e: MessageEvent) => {
    if (e.source !== window || e.data?.token !== token) return;
    if (e.data.cocExt === 'print-sent') sent();
    else if (e.data.cocExt === 'print-result') gotResult(e.data);
  };
  window.addEventListener('message', on);
  try {
    await tries(async () => {
      await openPrintDialog(match);
      setPrintOptions(s.print);
      lapTo('dialog');
      document.documentElement.dataset.cocPrintArm = token; // page-hook consumes it on the print-form submit and echoes it
      submitPrintDialog(); // PRINTS. Sets and clears data-coc-auto-confirm around the click.
      if (!(await Promise.race([sentP.then(() => true), sleep(10_000).then(() => false)]))) throw new Error('the page never submitted the print form');
    });
  } catch (e) {
    window.removeEventListener('message', on);
    throw e;
  } finally {
    delete document.documentElement.dataset.cocPrintArm; // an unconsumed arm must never leak into a later manual print
  }
  at = Date.now();
  const finish = (async () => {
    const timeout: { url?: string; error?: string } = { error: `print request sent, no PDF from the server after ${PRINT_REPLY_MS / 1000} s` };
    const got = await Promise.race([resultP, sleep(PRINT_REPLY_MS).then(() => timeout)]); // sleep: not throttled in a background tab
    window.removeEventListener('message', on); // a reply after this is ignored
    lapTo('pdf');
    if (!got.url) throw new Error(got.error ?? 'no PDF captured');
    const res = await chrome.runtime.sendMessage<object, PrintReply>({ type: 'print-save', url: got.url, folder: s.printFolder, fileName });
    lapTo('save');
    if (res?.type !== 'print-saved') throw new Error(res?.type === 'print-failed' ? res.reason : 'no reply from the background');
    return s.printFolder ? `${s.printFolder}/${res.fileName}` : res.fileName;
  })();
  return { finish };
}

// Writes one result at once (load-modify-save, no await between), so overlapping prints and the Stop button never overwrite each other.
function patchResult(i: number, patch: Partial<Result>, t?: Timings) {
  const u = loadState();
  if (!u) return;
  Object.assign(u.results[i], patch);
  if (t) u.results[i].t = { ...u.results[i].t, ...t };
  saveState(u);
}

// Runs on /iWrite/generateCsv in one go (no reload between rows). Search is read-only, so a reload resumes safely at s.v.
// Up to printsInFlight() prints wait for their PDF while the next rows are searched; the phase ends when all have finished.
async function verifyPhase(): Promise<void> {
  const first = loadState();
  if (!first || first.status !== 'running' || !first.step.startsWith('coc-')) return;
  // A reload kills every print in flight: mark them, never print them twice.
  first.results.forEach((r) => { if (r.print === 'printing') r.print = 'failed: interrupted'; });
  saveState(first);
  const inFlight = new Set<Promise<unknown>>();
  for (;;) {
    const s = loadState();
    if (!s || s.status !== 'running') break; // Stop: prints already sent still finish and are recorded
    if (location.pathname !== COC_MODULE.url) {
      await Promise.allSettled(inFlight);
      return fail(loadState() ?? s, `Interrupted: expected the COC Module but found ${location.pathname}. Nothing was retried.`);
    }
    if (s.v >= s.results.length) break;
    const v = s.v;
    const r = s.results[v];
    if (r.status !== 'posted') patchResult(v, { verify: 'skipped – not posted', print: 'skipped' });
    else if (!r.verify || (r.verify === 'verified' && !r.print)) { // 2nd case: page reloaded after verify, before print
      saveState({ ...s, step: 'coc-search' });
      const row = rowOf(s, r.row);
      let out: { verify: string; match?: GridRow };
      const t0 = Date.now();
      try {
        out = await verifyRow((f) => tries(() => searchCoc(r.polno, f)), { branch: row.header.branch, prod: row.header.prod, polno: r.polno, cocNo: r.cocNo, authNo: row.risk.authNo }, sleep);
      } catch (e) {
        out = { verify: `error: ${(e as Error).message}` };
      }
      patchResult(v, { verify: out.verify, ...(out.match ? {} : { print: 'skipped' as const }) }, { search: Date.now() - t0 }); // only 'verified' rows are printed
      while (inFlight.size >= printsInFlight(s)) await Promise.race(inFlight);
      if (out.match && loadState()?.status === 'running') {
        const p = loadState()!;
        p.step = 'coc-print';
        p.results[v].print = 'printing'; // marker BEFORE the click: a reload from here on is 'failed: interrupted', never a 2nd print
        saveState(p);
        const tm: Timings = {};
        // printing changes no policy data (discovery 2026-12-09), so a failed print is recorded and the run goes on
        try {
          const { finish } = await startPrint(p, out.match, r.cocNo, tm); // returns once the POST is out: one arm at a time
          const done = finish.then((file) => patchResult(v, { print: 'saved', file }, tm), (e: Error) => patchResult(v, { print: `failed: ${e.message}` }, tm));
          inFlight.add(done);
          void done.finally(() => inFlight.delete(done));
        } catch (e) {
          patchResult(v, { print: `failed: ${(e as Error).message}` }, tm);
        }
      }
    }
    const u = loadState();
    if (!u) return;
    u.v = v + 1;
    saveState(u);
  }
  await Promise.allSettled(inFlight);
  const end = loadState();
  if (end?.status === 'running' && end.v >= end.results.length) saveState({ ...end, status: end.error ? 'error' : 'done' }); // error: posting was stopped
}

export async function advance(): Promise<void> {
  const s = loadState();
  if (!s || s.status !== 'running') return;
  try {
    await ready();
    const says = `${document.title} ${document.body?.innerText ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 200);
    const wrongPage = (expected: string) =>
      fail(s, `Interrupted: expected ${expected} but found ${location.pathname}${says ? ` (page: "${says}")` : ''}. Nothing was retried.`);

    if (s.step === 'header') {
      if (!onHeaderPage() || !$(HEADER.form)) return wrongPage('the COC header page');
      s.rowT = { at: Date.now(), t: {} }; // row clock starts here; saved by submit() below
      await tries(() => fillHeader(s.rows[s.i].header));
      return submit(s, 'header-submitted', HEADER.next);
    }

    if (s.step.startsWith('coc-')) return await verifyPhase();

    const errs = validationErrors();
    if (errs.length) return fail(s, `Validation errors: ${errs.join(' | ')}`);

    if (s.step === 'header-submitted') {
      if (!onViewPage()) return wrongPage('the policy page');
      if (!visible($(DETAILS.grid))) {
        // Next may need a second click to open Policy Details (plan section 6); never more than 2 in total.
        if (s.nextClicks >= 2) return fail(s, 'Policy Details grid not visible after 2 Next clicks');
        s.nextClicks++;
        return submit(s, 'header-submitted', HEADER.next);
      }
      s.polno = must<HTMLInputElement>(DETAILS.polno).value.trim();
      console.log(`[coc-ext] row ${rowNo(s)}: policy ${s.polno}`);
      lap(s, 'header'); // includes a 2nd Next click
      await tries(() => fillRisk(s.rows[s.i].risk));
      return submit(s, 'risk-submitted', DETAILS.addToList);
    }

    if (s.step === 'risk-submitted') {
      // saveRisk redirects to viewPolicyDetails?...success=true
      if (!/\/iWrite\/coc\/viewPolicyDetails/.test(location.pathname) || !/success=true/.test(location.search)) {
        return wrongPage('the policy details page with success=true');
      }
      const rows = document.querySelectorAll(DETAILS.rows);
      if (rows.length !== 1) return fail(s, `Expected 1 vehicle row, found ${rows.length}`);
      const cocNo = [...rows[0].querySelectorAll('td')][7]?.textContent?.trim() ?? '';
      s.results.push({ row: rowNo(s), polno: s.polno, cocNo, status: 'added', note: s.post ? 'posting' : 'saved, not posted' });
      lap(s, 'risk'); // after the push: copies header + risk onto the new result
      // Authentication is an external, irreversible call: only done for a run that will Post.
      if (s.post && s.rows[s.i].risk.auth) {
        s.results[s.results.length - 1].note = 'authenticating';
        saveState(s);
        must<HTMLInputElement>(AUTH.selectRadio).checked = true;
        return submit(s, 'show-submitted', AUTH.show);
      }
      return postOrNext(s);
    }

    if (s.step === 'show-submitted') {
      if (!onViewRiskPage()) return wrongPage('the risk details page (viewRisk)');
      return await authenticate(s);
    }

    if (s.step === 'auth-submitted') {
      return fail(s, 'Interrupted while authenticating: the page reloaded before the result. Check the policy by hand; nothing was retried.');
    }

    if (s.step === 'update-submitted') {
      // Always verify before Post: the saved risk must show an Auth No in the grid.
      if (!onViewPage()) return wrongPage('the policy page after Update to List');
      const rows = document.querySelectorAll(DETAILS.rows);
      const cells = [...(rows[0]?.querySelectorAll('td') ?? [])].map((c) => c.textContent?.trim() ?? '');
      if (rows.length !== 1 || !cells[8]) return fail(s, 'Authentication was not saved: the vehicle row shows no Auth No. Not posted.');
      s.rows[s.i].risk.authNo = cells[8]; // the verify phase searches W/ Auth and compares this
      Object.assign(s.results[s.results.length - 1], { cocNo: cells[7], note: 'authenticated' });
      lap(s, 'auth');
      saveState(s);
      return postOrNext(s);
    }

    if (s.step === 'post-submitted') {
      if (!onHeaderPage()) return wrongPage('the COC header page after Post');
      const banner = await tries(() => waitFor(() => $(COMMON.successBanner), 'success banner after Post', 10_000));
      if (!/Policy was successfully posted/.test(banner.textContent ?? '')) {
        return fail(s, `Unexpected banner after Post: ${banner.textContent?.trim()}`);
      }
      const last = s.results[s.results.length - 1];
      last.status = 'posted';
      last.note = 'posted';
      lap(s, 'post');
      return nextRow(s);
    }
  } catch (e) {
    fail(s, (e as Error).message);
  }
}
