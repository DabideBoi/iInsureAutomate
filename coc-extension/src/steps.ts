import { COC_MODULE, COMMON, DETAILS, HEADER } from '../../src/selectors';
import { $, fillHeader, fillRisk, must, openPrintDialog, ready, searchCoc, setPrintOptions, submitPrintDialog, validationErrors, visible, waitFor, type GridRow } from './dom';
import { loadState, saveState, type RunState } from './state';
import { printFileName, printFolderName, verifyRow, type PrintReply } from './verify';

const onHeaderPage = () => /\/iWrite\/coc\/createNewCocPolicy/.test(location.pathname);
const onViewPage = () => /\/iWrite\/coc\/viewPolicy/.test(location.pathname);
const COC_HEADER_URL = '/iWrite/coc/createNewCocPolicy';

function fail(s: RunState, msg: string) {
  if (s.step.startsWith('coc-')) { // verify/print phase: s.i is past the last row, so no "row N+1" result
    return saveState({ ...s, status: 'error', error: `Verify/print (policy ${s.results[s.v]?.polno ?? '?'}): ${msg}` });
  }
  const polno = s.polno || $<HTMLInputElement>(DETAILS.polno)?.value.trim() || '';
  const left = polno ? ` Policy ${polno} was saved and is not posted: clean it up by hand.` : '';
  const last = s.results[s.results.length - 1];
  if (last?.row === s.i + 1) Object.assign(last, { status: 'failed', note: msg }); // row already logged as added
  else s.results.push({ row: s.i + 1, polno, cocNo: '', status: 'failed', note: msg });
  saveState({ ...s, status: 'error', error: `Row ${s.i + 1}: ${msg}${left}` });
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

function nextRow(s: RunState) {
  s.i++;
  s.polno = '';
  s.nextClicks = 0;
  if (s.i >= s.rows.length) {
    if (s.post && s.print.enabled && s.results.some((r) => r.status === 'posted')) {
      s.step = 'coc-module';
      s.v = 0;
      if (s.rows.length >= 2) s.printFolder = printFolderName(new Date());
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
async function printRow(s: RunState, match: GridRow, cocNo: string): Promise<string> {
  const fileName = printFileName({ branch: match.branch, prod: match.prod, polno: match.polno, cocNo, authNo: '' });
  await openPrintDialog(match);
  setPrintOptions(s.print);
  const captured = new Promise<{ url?: string; error?: string }>((resolve) => {
    const done = (r: { url?: string; error?: string }) => { clearTimeout(t); window.removeEventListener('message', on); resolve(r); };
    const on = (e: MessageEvent) => { if (e.source === window && e.data?.cocExt === 'print-result') done(e.data); };
    const t = setTimeout(() => done({ error: 'no PDF captured within 45 s: the page did not submit the print form as expected' }), 45_000);
    window.addEventListener('message', on);
  });
  document.documentElement.dataset.cocPrintArm = '1'; // page-hook consumes it on the first print-form submit
  try {
    submitPrintDialog(); // PRINTS (once). Sets and clears data-coc-auto-confirm around the click.
    const got = await captured;
    if (!got.url) throw new Error(got.error ?? 'no PDF captured');
    const res = await chrome.runtime.sendMessage<object, PrintReply>({ type: 'print-save', url: got.url, folder: s.printFolder, fileName });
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
      const row = s.rows[r.row - 1];
      let out: { verify: string; match?: GridRow };
      try {
        out = await verifyRow((f) => searchCoc(r.polno, f), { branch: row.header.branch, prod: row.header.prod, polno: r.polno, cocNo: r.cocNo, authNo: row.risk.authNo });
      } catch (e) {
        out = { verify: `error: ${(e as Error).message}` };
      }
      const t = loadState();
      if (!t) return;
      const tr = t.results[s.v];
      tr.verify = out.verify;
      if (!out.match) tr.print = 'skipped'; // only 'verified' rows are printed
      else if (t.status === 'running') {
        tr.print = 'printing'; // marker BEFORE the click: a reload from here on is 'failed: interrupted', never a 2nd print
        t.step = 'coc-print';
        saveState(t);
        try {
          const file = await printRow(t, out.match, tr.cocNo);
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
      console.log(`[coc-ext] row ${s.i + 1}: policy ${s.polno}`);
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
      s.results.push({ row: s.i + 1, polno: s.polno, cocNo, status: 'added', note: s.post ? 'posting' : 'saved, not posted' });
      if (!s.post) return nextRow(s);
      // Post is final. Marker is written by submit() before the click.
      document.documentElement.dataset.cocAutoConfirm = '1';
      return submit(s, 'post-submitted', DETAILS.post);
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
      return nextRow(s);
    }
  } catch (e) {
    fail(s, (e as Error).message);
  }
}
