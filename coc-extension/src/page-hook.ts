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
