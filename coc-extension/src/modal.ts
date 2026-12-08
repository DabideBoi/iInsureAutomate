import { readPolicies, type PolicyRow, type RowError } from './excel';
import { advance } from './steps';
import { clearState, loadState, newRun, saveState, toCsv } from './state';
import { $ } from './dom';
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
      <div class="row"><button class="primary" id="run" ${rows.length && !bad ? '' : 'disabled'}>Run</button><button id="close">Close</button></div>`;
  }

  function progressView(s: NonNullable<ReturnType<typeof loadState>>) {
    if (s.step.startsWith('coc-')) {
      const n = s.results.length, r = s.results[s.v];
      const now = !r ? '' : r.print === 'printing' ? 'Printing…' : r.verify ? (r.verify === 'verified' ? 'Verified' : r.verify)
        : `Searching (${s.rows[r.row - 1]?.risk.authNo ? 'W/ Auth' : 'W/O Auth'})`;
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

  function endView(s: NonNullable<ReturnType<typeof loadState>>) {
    const head = s.status === 'done' ? `<h2 class="ok">Finished: ${s.results.length} of ${s.rows.length} row(s)</h2>`
      : `<h2 class="err">${s.status === 'stopped' ? 'Stopped' : 'Stopped with an error'}</h2><p class="err">${esc(s.error ?? 'Stopped by the user.')}</p>`;
    const n = (f: (r: (typeof s.results)[number]) => boolean) => s.results.filter(f).length;
    const summary = s.print.enabled
      ? `<p>Posted ${n((r) => r.status === 'posted')} • Verified ${n((r) => r.verify === 'verified')} • Printed ${n((r) => r.print === 'saved')} • Not found ${n((r) => r.verify === 'not found')}</p>` : '';
    return `${head}${summary}${resultsTable(s.results)}<div class="row"><button id="csv">Download results (CSV)</button><button class="primary" id="clear">Close and clear</button></div>`;
  }

  function draw() {
    const s = loadState();
    const html = !open && !s ? '' : s ? (s.status === 'running' ? progressView(s) : endView(s)) : idleView();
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
    q('post')?.addEventListener('change', syncAfter);
    q('vp')?.addEventListener('change', syncAfter);
    q('run')?.addEventListener('click', () => {
      const post = !!q<HTMLInputElement>('post')?.checked;
      const radio = (name: string) => (root.querySelector(`input[name=${name}]:checked`) as HTMLInputElement).value as 'N' | 'Y';
      const print = { enabled: post && !!q<HTMLInputElement>('vp')?.checked, letterhead: radio('lh'), blankDates: radio('bd') };
      const ok = post
        ? confirm(`POST ${rows.length} policy(ies)?${print.enabled ? '\n\nThen each COC is verified and printed to your Downloads folder.' : ''}\n\nPosting is FINAL and cannot be undone.`)
        : confirm(`Create ${rows.length} policy(ies)? Each one is saved in iWrite (not posted).`);
      if (!ok) return;
      saveState(newRun(rows, post, print));
      lastDraw = '';
      draw();
      void advance();
    });
    q('stop')?.addEventListener('click', () => {
      const cur = loadState();
      if (cur?.status === 'running') saveState({ ...cur, status: 'stopped' });
    });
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
