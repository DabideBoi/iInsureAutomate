import { AUTH, COC_MODULE, COMMON, DETAILS, HEADER } from '../../src/selectors';
import { $, clickDialogButton, fillHeader, fillRisk, must, openPrintDialog, ready, searchCoc, selectValue, setPrintOptions, submitPrintDialog, validationErrors, visible, waitFor, type GridRow } from './dom';
import { lap, loadState, rowOf, saveState, type RunState, type TimingKey, type Timings } from './state';
import { printFileName, printFolderName, verifyRow, type PrintReply } from './verify';

const onHeaderPage = () => /\/iWrite\/coc\/createNewCocPolicy/.test(location.pathname);
const onViewRiskPage = () => /\/iWrite\/coc\/viewRisk/.test(location.pathname);
const onViewPage = () => /\/iWrite\/coc\/viewPolicy/.test(location.pathname);
const COC_HEADER_URL = '/iWrite/coc/createNewCocPolicy';
const rowNo = (s: RunState) => s.rowNos?.[s.i] ?? s.i + 1; // original Excel row (parallel chunks)

function fail(s: RunState, msg: string) {
  if (s.step.startsWith('coc-')) { // verify/print phase: s.i is past the last row, so no "row N+1" result
    return saveState({ ...s, status: 'error', error: `Verify/print (policy ${s.results[s.v]?.polno ?? '?'}): ${msg}` });
  }
  const polno = s.polno || $<HTMLInputElement>(DETAILS.polno)?.value.trim() || '';
  const left = polno ? ` Policy ${polno} was saved and is not posted: clean it up by hand.` : '';
  const last = s.results[s.results.length - 1];
  if (last?.row === rowNo(s)) Object.assign(last, { status: 'failed', note: msg }); // row already logged as added
  else s.results.push({ row: rowNo(s), polno, cocNo: '', status: 'failed', note: msg });
  saveState({ ...s, status: 'error', error: `Row ${rowNo(s)}: ${msg}${left}` });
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
  must(AUTH.button).click();
  await waitFor(() => visible($(AUTH.dialog)), 'Authenticate dialog');
  await selectValue(AUTH.regType, a.regType);
  await selectValue(AUTH.mvType, a.mvType);
  await selectValue(AUTH.taxType, a.taxType);
  await selectValue(AUTH.mvPremType, a.mvPremType);
  saveState({ ...s, step: 'auth-submitted' }); // marker first: the API call is not idempotent
  clickDialogButton(AUTH.dialog, 'Submit');
  await waitFor(() => visible($(AUTH.confirmDialog)), 'authentication result dialog', 60_000);
  const authNo = must<HTMLInputElement>(DETAILS.authNumber).value.trim();
  if (!authNo || must<HTMLInputElement>(AUTH.flag).value !== 'P') {
    const why = $(AUTH.error)?.textContent?.trim() || $('.cocElseRow')?.textContent?.trim() || 'no Auth No returned';
    return fail(s, `Authentication failed: ${why}`);
  }
  // The modal result dialog's overlay swallows script clicks beneath it (live test 2026-12-15): close it first.
  clickDialogButton(AUTH.confirmDialog, 'OK');
  await waitFor(() => !visible($(AUTH.confirmDialog)) || null, 'authentication result dialog to close');
  submit({ ...s, step: 'update-submitted' }, 'update-submitted', AUTH.update); // Save = Update to List
}

function nextRow(s: RunState) {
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
    s.status = 'done';
    saveState(s);
    return;
  }
  s.step = 'header';
  saveState(s);
  if (onHeaderPage()) void advance();
  else location.assign(COC_HEADER_URL);
}

/** Ticks the row, sets the options the user chose, prints (page-hook captures the PDF), has the background save it. Returns folder/file. */
async function printRow(s: RunState, match: GridRow, cocNo: string, tm: Timings): Promise<string> {
  const fileName = printFileName({ branch: match.branch, prod: match.prod, polno: match.polno, cocNo, authNo: '' });
  let at = Date.now();
  const lapTo = (k: TimingKey) => { const now = Date.now(); tm[k] = now - at; at = now; };
  await openPrintDialog(match);
  setPrintOptions(s.print);
  lapTo('dialog');
  const captured = new Promise<{ url?: string; error?: string }>((resolve) => {
    const done = (r: { url?: string; error?: string }) => { clearTimeout(t); window.removeEventListener('message', on); resolve(r); };
    const on = (e: MessageEvent) => { if (e.source === window && e.data?.cocExt === 'print-result') done(e.data); };
    const t = setTimeout(() => done({ error: 'no PDF captured within 45 s: the page did not submit the print form as expected' }), 45_000);
    window.addEventListener('message', on);
  });
  document.documentElement.dataset.cocPrintArm = '1'; // page-hook consumes it on the first print-form submit
  try {
    at = Date.now();
    submitPrintDialog(); // PRINTS (once). Sets and clears data-coc-auto-confirm around the click.
    const got = await captured;
    lapTo('pdf');
    if (!got.url) throw new Error(got.error ?? 'no PDF captured');
    const res = await chrome.runtime.sendMessage<object, PrintReply>({ type: 'print-save', url: got.url, folder: s.printFolder, fileName });
    lapTo('save');
    if (res?.type !== 'print-saved') throw new Error(res?.type === 'print-failed' ? res.reason : 'no reply from the background');
    return s.printFolder ? `${s.printFolder}/${res.fileName}` : res.fileName;
  } finally {
    delete document.documentElement.dataset.cocPrintArm; // an unconsumed arm must never leak into a later manual print
  }
}

// Runs on /iWrite/generateCsv in one go (no reload between rows). Search is read-only, so a reload resumes safely at s.v.
// Re-reads state each row so the Stop button (written by the modal) is never overwritten.
async function verifyPhase(): Promise<void> {
  for (;;) {
    const s = loadState();
    if (!s || s.status !== 'running' || !s.step.startsWith('coc-')) return;
    if (location.pathname !== COC_MODULE.url) {
      return fail(s, `Interrupted: expected the COC Module but found ${location.pathname}. Nothing was retried.`);
    }
    if (s.v >= s.results.length) { saveState({ ...s, status: 'done' }); return; }
    const r = s.results[s.v];
    if (r.print === 'printing') r.print = 'failed: interrupted'; // marker-before-click: never print twice
    else if (r.status !== 'posted') Object.assign(r, { verify: 'skipped – not posted', print: 'skipped' });
    else if (!r.verify || (r.verify === 'verified' && !r.print)) { // 2nd case: page reloaded after verify, before print
      s.step = 'coc-search';
      saveState(s);
      const row = rowOf(s, r.row);
      let out: { verify: string; match?: GridRow };
      const t0 = Date.now();
      try {
        out = await verifyRow((f) => searchCoc(r.polno, f), { branch: row.header.branch, prod: row.header.prod, polno: r.polno, cocNo: r.cocNo, authNo: row.risk.authNo });
      } catch (e) {
        out = { verify: `error: ${(e as Error).message}` };
      }
      const t = loadState();
      if (!t) return;
      const tr = t.results[s.v];
      tr.verify = out.verify;
      (tr.t ??= {}).search = Date.now() - t0;
      if (!out.match) tr.print = 'skipped'; // only 'verified' rows are printed
      else if (t.status === 'running') {
        tr.print = 'printing'; // marker BEFORE the click: a reload from here on is 'failed: interrupted', never a 2nd print
        t.step = 'coc-print';
        saveState(t);
        try {
          const file = await printRow(t, out.match, tr.cocNo, tr.t);
          tr.print = 'saved';
          tr.file = file;
        } catch (e) {
          tr.print = `failed: ${(e as Error).message}`; // printing changes no policy data (discovery 2026-12-09), so the run goes on
        }
      }
      const u = loadState();
      if (!u) return;
      u.results[s.v] = tr;
      u.v = s.v + 1;
      saveState(u);
      continue;
    }
    s.v++;
    saveState(s);
  }
}

export async function advance(): Promise<void> {
  const s = loadState();
  if (!s || s.status !== 'running') return;
  try {
    await ready();
    const wrongPage = (expected: string) =>
      fail(s, `Interrupted: expected ${expected} but found ${location.pathname}. Nothing was retried.`);

    if (s.step === 'header') {
      if (!onHeaderPage() || !$(HEADER.form)) return wrongPage('the COC header page');
      s.rowT = { at: Date.now(), t: {} }; // row clock starts here; saved by submit() below
      await fillHeader(s.rows[s.i].header);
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
      await fillRisk(s.rows[s.i].risk);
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
      const banner = await waitFor(() => $(COMMON.successBanner), 'success banner after Post', 10_000);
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
