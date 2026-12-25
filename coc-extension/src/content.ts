import { COC_MODULE } from '../../src/selectors';
import { advance, printerLoop } from './steps';
import { mountModal } from './modal';
import { loadState, newRun, saveState } from './state';
import type { ParChunk, ParMsg } from './parallel';

// A tab the background opened for a parallel run has no run state yet: ask for its chunk (null for every other tab).
async function claim() {
  if (loadState()) return;
  let c: ParChunk | null = null;
  try { c = await chrome.runtime.sendMessage<ParMsg, ParChunk | null>({ type: 'par-claim' }); } catch { /* no background: not a worker */ }
  if (c?.id) saveState(newRun(c.rows, c.post, c.print, { par: c.id, rowNos: c.rowNos, printFolder: c.printFolder, tabs: c.tabs }));
}

// Content scripts run in every frame (manifest all_frames) because the hidden printer is an iframe of the extension's own
// offscreen page. Any other iframe is left alone: only a tab's top page may show the window or resume a run.
if (window.top !== window) {
  if (location.ancestorOrigins[0] === new URL(chrome.runtime.getURL('')).origin && location.pathname === COC_MODULE.url) void printerLoop();
} else {
  // "Is this tab's page alive?" (background.ts revive): a page that never loaded has no content script and cannot answer.
  chrome.runtime.onMessage.addListener((m, _sender, send) => { if (m?.type === 'ping') send(true); });

  // The COC the page opens in a new tab (/iWrite/printCoc) gets a copy of sessionStorage: it must never resume the run.
  if (location.pathname !== '/iWrite/printCoc') {
    void claim().then(() => {
      mountModal(); // after the claim, so a worker tab opens on its progress view
      return advance(); // resumes a run after a full-page post-back; does nothing when no run is active
    });
  }
}
