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
// content script has armed a print (data-coc-print-arm="1") we send that exact POST ourselves instead of letting the
// page open a tab, and hand the PDF to the content script as a data: URL. One request per arm; the arm is
// consumed here. Without the arm (a user's own print) the page behaves as before.
const printForm = (f: unknown): f is HTMLFormElement => f instanceof HTMLFormElement && f.matches(COC_MODULE.printForm);
const armed = () => root.dataset.cocPrintArm === '1';
const reply = (m: { url?: string; error?: string }) => window.postMessage({ cocExt: 'print-result', ...m }, location.origin);

async function capture(form: HTMLFormElement) {
  delete root.dataset.cocPrintArm;
  try {
    const fd = new FormData(form);
    const res = await fetch(form.action, {
      method: 'POST',
      credentials: 'include',
      body: form.enctype.includes('multipart') ? fd : new URLSearchParams(fd as unknown as Record<string, string>),
    });
    const blob = await res.blob();
    if (!res.ok) return reply({ error: `printCoc returned HTTP ${res.status}` });
    if ((await blob.slice(0, 4).text()) !== '%PDF') return reply({ error: `printCoc returned ${res.headers.get('content-type') ?? 'unknown type'}, not a PDF` });
    const url = await new Promise<string>((ok, no) => {
      const fr = new FileReader();
      fr.onload = () => ok(String(fr.result));
      fr.onerror = () => no(fr.error);
      fr.readAsDataURL(new Blob([blob], { type: 'application/pdf' }));
    });
    reply({ url });
  } catch (e) {
    reply({ error: `print request failed: ${(e as Error).message}` });
  }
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
