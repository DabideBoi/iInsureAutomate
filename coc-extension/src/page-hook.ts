import { COC_MODULE } from '../../src/selectors';
// Runs in the page's own JS world (content scripts can't see page XHR). Talks to content.ts through
// attributes on <html>: data-coc-xhr = in-flight XHR count, data-coc-auto-confirm = "1" while Post is clicked.
const root = document.documentElement;
let inflight = 0;
const publish = () => (root.dataset.cocXhr = String(inflight));
publish();

const send = XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, ...args: [Document | XMLHttpRequestBodyInit | null | undefined]) {
  inflight++;
  publish();
  this.addEventListener('loadend', () => { inflight--; publish(); }, { once: true });
  try {
    return send.apply(this, args);
  } catch (e) {
    inflight--; // loadend never fires if send() throws
    publish();
    throw e;
  }
};

// Safety net only: the earlier live Post run saw no confirm dialog.
const nativeConfirm = window.confirm;
window.confirm = (msg?: string) => (root.dataset.cocAutoConfirm === '1' ? true : nativeConfirm.call(window, msg));

// Print capture (Approach B, plan 6.5). The PDF exists only as the POST response of #printCocForm, so while the
// content script has armed a print (data-coc-print-arm set) we send that exact POST ourselves instead of letting the
// page open a tab, and hand the PDF to the content script as a data: URL. One print per arm (up to 3 POSTs); the arm is
// consumed here. Without the arm (a user's own print) the page behaves as before. The arm's value is a per-print
// token echoed in the reply, so a late reply (after the content script timed out) cannot be taken by the next row.
const printForm = (f: unknown): f is HTMLFormElement => f instanceof HTMLFormElement && f.matches(COC_MODULE.printForm);
const armed = () => !!root.dataset.cocPrintArm;

// Readable start of a non-PDF reply, for the row's print note. Parsed inertly: its scripts never run.
async function pageText(res: Response, blob: Blob) {
  const doc = new DOMParser().parseFromString(await blob.text(), 'text/html');
  doc.querySelectorAll('script,style').forEach((e) => e.remove());
  const text = `${doc.title} ${doc.body?.textContent ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 300) || '(empty body)';
  return `${res.redirected ? `[redirected to ${new URL(res.url).pathname}] ` : ''}${text}`;
}

// Up to 3 POSTs of the same fields, 30 s each (2026-12-22: ~1 print in 10 got no reply at all; a normal one takes ~6 s).
async function capture(form: HTMLFormElement) {
  const token = root.dataset.cocPrintArm;
  delete root.dataset.cocPrintArm;
  const reply = (m: { url?: string; error?: string }) => window.postMessage({ cocExt: 'print-result', token, ...m }, location.origin);
  // Snapshot now: the content script reuses this form for the next row while this print is in flight.
  const action = form.action;
  const fd = new FormData(form);
  const body = form.enctype.includes('multipart') ? fd : new URLSearchParams(fd as unknown as Record<string, string>);
  window.postMessage({ cocExt: 'print-sent', token }, location.origin); // the next row may start; tells "never sent" from "server slow"
  let error = '';
  for (let n = 1; n <= 3; n++) {
    try {
      const res = await fetch(action, { method: 'POST', credentials: 'include', body, signal: AbortSignal.timeout(30_000) });
      const blob = await res.blob();
      if (!res.ok) error = `printCoc returned HTTP ${res.status}: ${await pageText(res, blob)}`;
      else if ((await blob.slice(0, 4).text()) !== '%PDF') error = `printCoc returned ${res.headers.get('content-type') ?? 'unknown type'}, not a PDF: ${await pageText(res, blob)}`;
      else {
        const url = await new Promise<string>((ok, no) => {
          const fr = new FileReader();
          fr.onload = () => ok(String(fr.result));
          fr.onerror = () => no(fr.error);
          fr.readAsDataURL(new Blob([blob], { type: 'application/pdf' }));
        });
        return reply({ url });
      }
    } catch (e) {
      error = (e as Error).name === 'TimeoutError' ? 'no reply from the server within 30 s' : `print request failed: ${(e as Error).message}`;
    }
  }
  reply({ error: `${error} (3 tries)` });
}

const nativeFormSubmit = HTMLFormElement.prototype.submit;
HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
  if (printForm(this) && armed()) return void capture(this);
  return nativeFormSubmit.call(this);
};
// In case the page submits through a submit button instead of form.submit().
document.addEventListener('submit', (e) => {
  if (printForm(e.target) && armed()) { e.preventDefault(); void capture(e.target); }
}, true);
