import { COMMON, DETAILS, HEADER } from '../../src/selectors';
import { $, fillHeader, fillRisk, must, ready, validationErrors, visible, waitFor } from './dom';
import { loadState, saveState, type RunState } from './state';

const onHeaderPage = () => /\/iWrite\/coc\/createNewCocPolicy/.test(location.pathname);
const onViewPage = () => /\/iWrite\/coc\/viewPolicy/.test(location.pathname);
const COC_HEADER_URL = '/iWrite/coc/createNewCocPolicy';

function fail(s: RunState, msg: string) {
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
  if (s.i >= s.rows.length) { s.status = 'done'; saveState(s); return; }
  s.step = 'header';
  saveState(s);
  if (onHeaderPage()) void advance();
  else location.assign(COC_HEADER_URL);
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
