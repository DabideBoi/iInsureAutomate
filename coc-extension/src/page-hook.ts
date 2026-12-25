import { COC_MODULE } from '../../src/selectors';
import { PRINT_REPLY_MS } from './parallel';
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

// iWrite's dialogs fade with jQuery timers, which Chrome slows to ~1/s in a hidden tab and ~1/min once a page has been hidden for a
// while: dialogs froze mid-fade (2026-12-22). dom.ts waitFor sends this event on every poll (its clock is not throttled).
// Not jQuery.fx.off: the site binds "dialogclose" AFTER close(), so an instant close would lose the Auth No.
document.addEventListener('coc-tick', () => (window as unknown as { jQuery?: { fx: { tick(): void } } }).jQuery?.fx.tick());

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

// Up to 3 POSTs (data-coc-print-posts) of the same fields, PRINT_REPLY_MS (or data-coc-print-wait) each.
async function capture(form: HTMLFormElement) {
  const token = root.dataset.cocPrintArm;
  delete root.dataset.cocPrintArm;
  const posts = Number(root.dataset.cocPrintPosts) || 3; // the hidden printer sends 1 per turn: its queue does the retrying
  const replyMs = Number(root.dataset.cocPrintWait) || PRINT_REPLY_MS;
  const reply = (m: { url?: string; error?: string }) => window.postMessage({ cocExt: 'print-result', token, ...m }, location.origin);
  // Snapshot now: the content script reuses this form for the next row while this print is in flight.
  const action = form.action;
  const fd = new FormData(form);
  const body = form.enctype.includes('multipart') ? fd : new URLSearchParams(fd as unknown as Record<string, string>);
  window.postMessage({ cocExt: 'print-sent', token }, location.origin); // the next row may start; tells "never sent" from "server slow"
  let error = '';
  for (let n = 1; n <= posts; n++) {
    try {
      const res = await fetch(action, { method: 'POST', credentials: 'include', body, signal: AbortSignal.timeout(replyMs) });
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
      error = (e as Error).name === 'TimeoutError' ? `no reply from the server within ${replyMs / 1000} s` : `print request failed: ${(e as Error).message}`;
    }
  }
  reply({ error: posts > 1 ? `${error} (${posts} tries)` : error });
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
