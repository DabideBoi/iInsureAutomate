import { readPolicies, type PolicyRow, type RowError } from './excel';
import { advance } from './steps';
import { avgTimings, clearState, fmtDuration, loadState, newRun, rowOf, saveState, toCsv } from './state';
import { $ } from './dom';
import { MAX_TABS, postedRows, withPrints, type ParChunk, type ParRun } from './parallel';
import { HEADER } from '../../src/selectors';

const CSS = `
:host{all:initial}
*{box-sizing:border-box;font:13px/1.4 system-ui,Segoe UI,Arial,sans-serif}
.fab{position:fixed;right:16px;bottom:16px;z-index:2147483646;padding:10px 14px;border:0;border-radius:6px;background:#0b5cad;color:#fff;cursor:pointer;box-shadow:0 2px 8px #0005}
.back{position:fixed;inset:0;z-index:2147483647;background:#0006;display:flex;align-items:center;justify-content:center}
.box{background:#fff;color:#111;width:min(900px,94vw);max-height:90vh;overflow:auto;border-radius:8px;padding:18px;box-shadow:0 8px 30px #0008}
h2{margin:0 0 10px;font-size:17px}
table{border-collapse:collapse;width:100%;margin:8px 0}
th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}
th{background:#f0f0f0}
.err{color:#a00}.ok{color:#080}.warn{background:#fff4d6;border:1px solid #e0b000;padding:8px;border-radius:4px;margin:8px 0}
.row{display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap}
button{padding:7px 12px;border-radius:5px;border:1px solid #888;background:#f4f4f4;cursor:pointer}
button.primary{background:#0b5cad;color:#fff;border-color:#0b5cad}
button.danger{background:#b00020;color:#fff;border-color:#b00020}
button:disabled{opacity:.5;cursor:not-allowed}
`;

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function mountModal() {
  const host = document.createElement('div');
  host.id = 'coc-ext-host';
  const root = host.attachShadow({ mode: 'open' });
  document.body.append(host);

  let open = !!loadState(); // an existing run always shows its progress
  let rows: PolicyRow[] = [];
  let errors: RowError[] = [];
  let fileName = '';
  let lastDraw = '';
  let tabs = 1; // Tabs field; set on the input as a property in wire() so typing never changes the html (no redraw)
  let parRun: ParRun | null | undefined; // last par-status reply; undefined = none yet
  let polling = false, lastPoll = 0;

  function pollPar() {
    if (polling || Date.now() - lastPoll < 500) return;
    polling = true; lastPoll = Date.now();
    chrome.runtime.sendMessage({ type: 'par-status' })
      .then((r: ParRun | null) => { parRun = r ?? null; })
      .catch(() => { parRun = null; })
      .finally(() => { polling = false; });
  }

  const onHeader = () => !!$(HEADER.form) && /createNewCocPolicy/.test(location.pathname);

  function idleView() {
    const bad = errors.length > 0;
    const preview = rows.length
      ? `<table><tr><th>#</th><th>Assured</th><th>Plate</th><th>Make / model</th><th>Agent</th><th>Auth no.</th></tr>${rows
          .map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.header.assuredName1)}</td><td>${esc(r.risk.plateNumber)}</td><td>${esc(r.risk.makeModel)}</td><td>${esc(r.header.agent.code)}</td><td>${esc(r.risk.authNo)}</td></tr>`)
          .join('')}</table>`
      : '';
    return `<h2>COC bulk upload</h2>
      <div class="warn"><b>Every row saves a real policy</b> in iWrite. Posting is final and cannot be undone.</div>
      <p>1. <a href="${chrome.runtime.getURL('coc-template.xlsx')}" download="coc-template.xlsx">Download the template</a> and fill in one row per policy (one vehicle each).<br>
         2. Choose the filled file: <input type="file" id="file" accept=".xlsx"></p>
      ${fileName ? `<p>${esc(fileName)}: ${rows.length} valid row(s), ${errors.length} error(s)</p>` : ''}
      ${bad ? `<table><tr><th>Row</th><th>Problem</th></tr>${errors.map((e) => `<tr><td>${e.row}</td><td class="err">${esc(e.message)}</td></tr>`).join('')}</table>` : preview}
      <label><input type="checkbox" id="post"> Also <b>Post</b> each policy (final)</label>
      <div id="after" style="display:none;margin:8px 0 0 22px">
        <label><input type="checkbox" id="vp" checked> <b>Verify and print COC</b> after posting</label>
        <div id="vpopts" style="margin:4px 0 0 22px">
          <div>Print COC: <label><input type="radio" name="lh" value="N" checked> w/o Letter Head</label> <label><input type="radio" name="lh" value="Y"> w/ Letter Head</label></div>
          <div>Leave Inception and Expiry dates blank (COC-LTO copy): <label><input type="radio" name="bd" value="N" checked> No</label> <label><input type="radio" name="bd" value="Y"> Yes</label></div>
          <div style="color:#555">Files are saved to your Downloads folder. A batch goes into <code>BulkPrinting_&lt;date-time&gt;</code>.</div>
        </div>
      </div>
      ${rows.length >= 2 && !bad ? `<p>Tabs: <input type="number" id="tabs" min="1" max="${MAX_TABS}" value="1" style="width:4em"> <span style="color:#555">Runs rows in up to ${MAX_TABS} tabs at once on this login. Keep all tabs open.</span></p>` : ''}
      <div class="row"><button class="primary" id="run" ${rows.length && !bad ? '' : 'disabled'}>Run</button><button id="close">Close</button></div>`;
  }

  function progressView(s: NonNullable<ReturnType<typeof loadState>>) {
    if (s.step.startsWith('coc-')) {
      const n = s.results.length, r = s.results[s.v];
      const now = !r ? '' : r.print === 'printing' ? 'Printing…' : r.verify ? (r.verify === 'verified' ? 'Verified' : r.verify)
        : `Searching (${rowOf(s, r.row)?.risk.authNo ? 'W/ Auth' : 'W/O Auth'})`;
      return `<h2>Verifying and printing: ${Math.min(s.v + 1, n)} of ${n}</h2>
        <progress max="${n}" value="${s.v}" style="width:100%"></progress>
        <p>${esc(now)}${r ? ` — policy ${esc(r.polno)}` : ''}. Keep this tab open and do not click anything on the page.</p>
        ${resultsTable(s.results)}
        <div class="row"><button class="danger" id="stop">Stop after this step</button></div>`;
    }
    return `<h2>Running: row ${s.i + 1} of ${s.rows.length}</h2>
      <p>Step: ${esc(s.step)}${s.polno ? `, policy ${esc(s.polno)}` : ''}. Keep this tab open and do not click anything on the page.</p>
      ${resultsTable(s.results)}
      <div class="row"><button class="danger" id="stop">Stop after this step</button></div>`;
  }

  const resultsTable = (res: NonNullable<ReturnType<typeof loadState>>['results']) =>
    res.length
      ? `<table><tr><th>Row</th><th>Policy no.</th><th>COC no.</th><th>Status</th><th>Note</th><th>Verify</th><th>Print</th><th>File</th></tr>${res
          .map((r) => `<tr><td>${r.row}</td><td>${esc(r.polno)}</td><td>${esc(r.cocNo)}</td><td class="${r.status === 'failed' ? 'err' : 'ok'}">${r.status}</td><td>${esc(r.note)}</td><td>${esc(r.verify)}</td><td>${esc(r.print)}</td><td>${esc(r.file)}</td></tr>`)
          .join('')}</table>`
      : '';

  function parView(run: ParRun) {
    const res = withPrints(run, run.tabs.flatMap((t) => t.progress?.results ?? []).sort((a, b) => a.row - b.row));
    const jobs = Object.values(run.printer?.jobs ?? {});
    const count = (f: (j: (typeof jobs)[number]) => boolean) => jobs.filter(f).length;
    const retrying = count((j) => j.state === 'retry' || (j.state === 'printing' && j.tries > 1));
    const failed = count((j) => j.state === 'done' && !!j.print?.startsWith('failed'));
    const printer = !run.printer ? '' : `<tr><td>Printer</td><td>printed ${count((j) => j.print === 'saved')} of ${postedRows(run).length} posted</td><td>${retrying ? `retrying ${retrying}` : ''}</td><td></td><td class="err">${esc(run.printer.gaveUp ?? (failed ? `${failed} failed` : ''))}</td></tr>`;
    const state = (p: ParRun['tabs'][number]['progress']) => !p ? 'Starting…'
      : p.status === 'running' ? (p.step.startsWith('coc-') ? `verify/print ${Math.min((p.v ?? 0) + 1, p.results.length)} of ${p.results.length}` : `row ${p.i + 1} of ${p.n}`)
      : p.status === 'done' ? 'Finished' : p.status === 'stopped' ? 'Stopped' : 'Error';
    return `<h2>Running in ${run.tabs.length} tabs: ${res.length} of ${run.rows.length} rows done</h2>
      <progress max="${run.rows.length}" value="${res.length}" style="width:100%"></progress>
      <p>Keep all tabs open and do not click anything on their pages.</p>
      <table><tr><th>Tab</th><th>Progress</th><th>Step</th><th>Policy</th><th>Error</th></tr>${run.tabs
        .map((t) => `<tr><td>Tab ${t.k + 1}</td><td>${state(t.progress)}</td><td>${esc(t.progress?.step)}</td><td>${esc(t.progress?.polno)}</td><td class="err">${esc(t.progress?.error)}</td></tr>`)
        .join('')}${printer}</table>
      ${run.post && run.print.enabled && !run.printer ? '<p>Each tab prints its own COCs after posting: this login had no spare session for the hidden printer.</p>' : ''}
      ${resultsTable(res)}
      <div class="row">${run.stop ? '<p>Stopping all tabs after their current step…</p>' : '<button class="danger" id="stopall">Stop all tabs after this step</button>'}</div>`;
  }

  function endView(s: NonNullable<ReturnType<typeof loadState>>) {
    const head = s.status === 'done' ? `<h2 class="ok">Finished: ${s.results.length} of ${s.rows.length} row(s)</h2>`
      : `<h2 class="err">${s.status === 'stopped' ? 'Stopped' : 'Stopped with an error'}</h2><p class="err">${esc(s.error ?? 'Stopped by the user.')}</p>`;
    const n = (f: (r: (typeof s.results)[number]) => boolean) => s.results.filter(f).length;
    const summary = s.print.enabled
      ? `<p>Posted ${n((r) => r.status === 'posted')} • Verified ${n((r) => r.verify === 'verified')} • Printed ${n((r) => r.print === 'saved')} • Not found ${n((r) => r.verify === 'not found')} • Failed rows ${n((r) => r.status === 'failed')}</p>` : '';
    const took = `<p>Run time: <b>${s.startedAt && s.endedAt ? fmtDuration(s.endedAt - s.startedAt) : 'not recorded (the run started before this version loaded: refresh the page, then start the run)'}</b></p>`;
    const avg = Object.entries(avgTimings(s.results));
    const timing = avg.length ? `<p>Average per row: ${avg.map(([k, ms]) => `${k} ${(ms / 1000).toFixed(1)} s`).join(' • ')}</p>` : '';
    return `${head}${took}${summary}${timing}${resultsTable(s.results)}<div class="row"><button id="csv">Download results (CSV)</button><button class="primary" id="clear">Close and clear</button></div>`;
  }

  function draw() {
    const s = loadState();
    let html = !open && !s ? '' : s ? (s.status === 'running' ? progressView(s) : endView(s)) : idleView();
    // Lead tab of a parallel run: row 1 always goes to tab k = 0 (round-robin), and a content script cannot know its tabId.
    if (s?.par && s.rowNos?.[0] === 1) {
      pollPar();
      const run = parRun?.id === s.par ? parRun : null;
      if (run?.merged) {
        const m = run.merged;
        saveState(m); // replaces the lead's chunk state; m has no par
        parRun = undefined;
        void chrome.runtime.sendMessage({ type: 'par-clear' }).catch(() => {});
        return draw();
      }
      if (run) html = parView(run);
      else if (parRun === undefined && s.status !== 'running') html = '<h2>Checking the other tabs…</h2>';
      // parRun null (background lost the run): fall back to this tab's own views
    }
    const showFab = !s && onHeader();
    const key = `${open}|${showFab}|${html}`;
    if (key === lastDraw) return; // avoid redraws that would reset the file input
    lastDraw = key;
    root.innerHTML = `<style>${CSS}</style>${showFab ? '<button class="fab" id="fab">COC bulk upload (Excel)</button>' : ''}${html ? `<div class="back"><div class="box">${html}</div></div>` : ''}`;
    wire(s);
  }

  function wire(s: ReturnType<typeof loadState>) {
    const q = <T extends HTMLElement>(id: string) => root.getElementById(id) as T | null;
    q('fab')?.addEventListener('click', () => { open = true; draw(); });
    q('close')?.addEventListener('click', () => { open = false; draw(); });
    q<HTMLInputElement>('file')?.addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      fileName = f.name;
      try {
        ({ rows, errors } = await readPolicies(f));
      } catch (err) {
        rows = [];
        errors = [{ row: 1, message: `Cannot read the file: ${(err as Error).message}. Use the template (.xlsx) with a "Policies" sheet.` }];
      }
      lastDraw = '';
      draw();
    });
    const syncAfter = () => {
      q('after')!.style.display = q<HTMLInputElement>('post')!.checked ? '' : 'none';
      q('vpopts')!.style.display = q<HTMLInputElement>('vp')!.checked ? '' : 'none';
    };
    const tabsIn = q<HTMLInputElement>('tabs');
    if (tabsIn) tabsIn.value = String(tabs);
    tabsIn?.addEventListener('input', () => { tabs = Number(tabsIn.value); });
    q('post')?.addEventListener('change', syncAfter);
    q('vp')?.addEventListener('change', syncAfter);
    q('run')?.addEventListener('click', async (e) => {
      const n = Math.min(Math.max(Math.trunc(tabs) || 1, 1), MAX_TABS, rows.length);
      const inTabs = n > 1 ? ` in ${n} tabs` : '';
      const post = !!q<HTMLInputElement>('post')?.checked;
      const radio = (name: string) => (root.querySelector(`input[name=${name}]:checked`) as HTMLInputElement).value as 'N' | 'Y';
      const print = { enabled: post && !!q<HTMLInputElement>('vp')?.checked, letterhead: radio('lh'), blankDates: radio('bd') };
      const ok = post
        ? confirm(`POST ${rows.length} policy(ies)${inTabs}?${print.enabled ? '\n\nThen each COC is verified and printed to your Downloads folder.' : ''}\n\nPosting is FINAL and cannot be undone.`)
        : confirm(`Create ${rows.length} policy(ies)${inTabs}? Each one is saved in iWrite (not posted).`);
      if (!ok) return;
      if (n === 1) saveState(newRun(rows, post, print));
      else {
        const btn = e.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        const chunk: (ParChunk & { error?: undefined }) | { error: string } | undefined = await chrome.runtime
          .sendMessage({ type: 'par-start', rows, post, print, tabs: n })
          .catch((err: Error) => ({ error: err.message }));
        if (!chunk || chunk.error !== undefined) {
          btn.disabled = false;
          return alert(`Cannot start the parallel run: ${chunk?.error ?? 'no reply from the extension'}`);
        }
        saveState(newRun(chunk.rows, chunk.post, chunk.print, { par: chunk.id, rowNos: chunk.rowNos, printFolder: chunk.printFolder, tabs: chunk.tabs }));
      }
      lastDraw = '';
      draw();
      void advance();
    });
    q('stop')?.addEventListener('click', () => {
      const cur = loadState();
      if (cur?.status === 'running') saveState({ ...cur, status: 'stopped' });
    });
    q('stopall')?.addEventListener('click', () => { void chrome.runtime.sendMessage({ type: 'par-stop' }).catch(() => {}); });
    q('csv')?.addEventListener('click', () => {
      if (!s) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([toCsv(s.results)], { type: 'text/csv' }));
      a.download = `coc-results-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
    q('clear')?.addEventListener('click', () => {
      clearState();
      rows = []; errors = []; fileName = ''; open = false;
      draw();
    });
  }

  draw();
  setInterval(draw, 500); // follows state changes made by the step machine
}
