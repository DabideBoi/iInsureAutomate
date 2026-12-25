// Landing page right after login: its handover link makes the extra iWrite sessions (parallel tabs, hidden printer), but only until the
// server's clock reaches the next minute. So this runs at document_start instead of waiting for the page, as content.ts does.
import type { ParMsg } from './parallel';

if (/[?&]authKey=/.test(location.search)) void chrome.runtime.sendMessage<ParMsg>({ type: 'sess-handover', url: location.href }).catch(() => {});
