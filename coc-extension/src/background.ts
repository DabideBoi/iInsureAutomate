// Service worker: saves the PDF the content script captured (plan 6.5, Approach B) into Downloads/<folder>/.
import type { PrintReply } from './verify';

async function save(m: { url: string; folder?: string; fileName: string }): Promise<PrintReply> {
  try {
    const id = await chrome.downloads.download({
      url: m.url, // data: URL with the PDF bytes
      filename: m.folder ? `${m.folder}/${m.fileName}` : m.fileName, // relative to Downloads; Chrome creates the subfolder
      saveAs: false, // no per-file location prompt
      conflictAction: 'uniquify',
    });
    // Polling instead of onChanged: a small file can finish before a listener is attached.
    for (let i = 0; i < 150; i++) {
      const [d] = await chrome.downloads.search({ id });
      if (d?.state === 'complete') return { type: 'print-saved', downloadId: id, fileName: d.filename.split(/[\\/]/).pop() ?? m.fileName };
      if (d?.state === 'interrupted') return { type: 'print-failed', reason: `download interrupted: ${d.error ?? 'unknown'}` };
      await new Promise((r) => setTimeout(r, 200));
    }
    return { type: 'print-failed', reason: 'download did not finish within 30 s' };
  } catch (e) {
    return { type: 'print-failed', reason: `download failed: ${(e as Error).message}` };
  }
}

chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (m?.type !== 'print-save') return;
  void save(m).then(send);
  return true; // answer asynchronously
});
