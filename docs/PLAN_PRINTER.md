# Hidden printer for parallel runs: design

Approved by Dabs 2026-12-25 (design, plus two changes: truly hidden, and "recover"). Applies only to runs with 2+ tabs, Post on and
Verify-and-print on. A 1-tab run prints as before.

## Why
A 100-row, 5-tab run takes ~11 min. In the 2026-12-24 12:35 PM batch the first PDF was saved ~4 min in and the last at ~12 min; PDFs arrived
one every 3–6 s although 5 tabs were printing, as if the server handles 1–2 at a time. So: overlap printing with posting, and send few
prints at once. Expected ~8–9 min at that pace; 5–6 if the server keeps up with 2 at once; ~10 if it only does 1.

## Goals
- Each COC is verified and printed as soon as its policy is posted, while the tabs go on posting.
- The printer cannot be seen or touched by the user: no tab, window or taskbar entry.
- Recover: a failed print is retried on the next free print slot.

Non-goals: 1-tab runs, a "retry failed prints" button after the run, direct print POSTs without iWrite's dialog.
Must never happen: a policy posted twice, a PDF saved under another policy's name, a run that never ends because of the printer.

## Behaviour
- Posting tabs only post. The printer takes posted policies by lowest row number first.
- 5 prints at once since 0.4.3 (was 2; one constant).
- Recover: one request per turn (limit 10 s on the first two turns, then 20 s, since 0.4.4; was 15 s, first 30 s). On failure the slot is freed and that COC takes the next free slot, before new ones; at most
  8 turns (5 before 0.4.3), then `failed: … (8 tries)`. Same for a search that errors or finds nothing yet. A mismatch is a real answer: not retried.
- If the hidden page dies, the background opens it again; prints that were in flight count as one failed turn.
- Progress window: a "Printer" line (printed k of n posted, retrying m). Results table, CSV and `BulkPrinting_…` folder are unchanged.
- "Stop all" stops the printer too: prints already sent finish, the rest stay unprinted.
- A posting tab that fails or is closed does not stop the printer: everything posted is still printed.
- The printer has its own iWrite session. If the login gave too few sessions for tabs + printer, each tab prints its own rows as before.

## Approaches considered
1. **Offscreen document holding iWrite's COC Module in an iframe (chosen).** Truly invisible; reuses the existing search/print steps.
   Needs the `offscreen` permission (no install warning, Chrome/Edge 109+).
2. Minimized window: reuses the tab code as is, but shows in the taskbar and can be opened or closed. Rejected by Dabs.
3. Background sends the search and print requests itself: no page at all, but re-implements iWrite's dialog and form, and was not approved
   on 2026-12-22.

## Evidence (throwaway probe, Chromium 159, local fake site, 2026-12-25)
Content scripts run in the iframe, timers are not throttled, the session rule on tab id -1 gives it its own cookie (the lead's is untouched),
no tab or window is added, and `X-Frame-Options: DENY` does not block it when the rule removes that header.

## Checked on the real site (2026-12-25, read-only, nothing printed)
One login gave 5 extra working sessions, and iWrite's COC Module works inside the hidden page (`e2e/sessions-login.spec.ts`).

## Not proven
Real prints from the hidden page, whether printing slows posting, and the real pace with 2 at once: all need a real run, which needs Dabs's approval.

---
# Implementation plan

**Global constraints:** no real print, Post or save in any test here; 1-tab run unchanged; Post/Authenticate/Next are never re-clicked;
only new permission is `offscreen`; version 0.4.0.

**Review focus** (each has a test): a COC that fails 5 times must not block the others; Stop while only the printer is working must end the
run; the hidden page dying mid-print; too few sessions; a failed row must never be printed.

- [x] **1. Queue logic (pure), `src/parallel.ts`, tests in `tests/parallel.test.ts`.** `ParRun.printer = { restarts, gaveUp?, jobs }`;
  `takePrint(run): PrintJob | null` (retries first, then lowest row; nothing after Stop), `endPrint(run, row, outcome)` (error → retry, 5th →
  `failed: … (5 tries)`; ignores a job that is not printing), `requeue(run)`, `printsPending(run)`, `withPrints(run, results, ended)`; `mergeRun`
  uses `withPrints`. `Result.authNo` carries the Auth No to the printer.
- [x] **2. Printer page.** `src/printer.ts` + `printer.html` (offscreen document, sandboxed iframe on COC Module), `printerLoop()` in
  `steps.ts`, `startPrint` takes its options directly, `page-hook.ts` takes the number of POSTs per print from the arm, `content.ts` runs the
  loop only in that iframe and does nothing in any other frame, manifest `all_frames` + `offscreen`, `build.mjs`.
- [x] **3. Background.** One more session at login; `par-start` opens the printer when a session is left and then turns the tabs' own printing
  off; `par-print-next | -done | -alive`; no sign of life for 60 s → reopen, 3 times without a saved print → give up; `settle` waits for the printer.
- [x] **4. Progress window.** "Printer" line, live print status per row, a note when the tabs print themselves.
- [x] **5. Mock e2e, `e2e/hidden-tabs.spec.ts`.** Prints overlap posting, ≤ 2 at once; recovery; page death; Stop; too few sessions. Then docs + zip.
