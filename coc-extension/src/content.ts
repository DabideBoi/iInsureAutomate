import { advance } from './steps';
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

// The COC the page opens in a new tab (/iWrite/printCoc) gets a copy of sessionStorage: it must never resume the run.
// Landing page right after login: its handover link can make extra iWrite sessions for ~30 s (parallel tabs, phase 5).
if (location.pathname === '/iWrite/main' && /[?&]authKey=/.test(location.search)) {
  void chrome.runtime.sendMessage<ParMsg>({ type: 'sess-handover', url: location.href }).catch(() => {});
}

if (location.pathname !== '/iWrite/printCoc') {
  void claim().then(() => {
    mountModal(); // after the claim, so a worker tab opens on its progress view
    return advance(); // resumes a run after a full-page post-back; does nothing when no run is active
  });
}
