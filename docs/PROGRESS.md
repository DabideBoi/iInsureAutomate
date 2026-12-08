# Progress

Append after every phase: date, phase, what was done, files changed, verification, open questions, next step.

## 2026-12-03 — Phase 0 (agent memory)
- Done: `CLAUDE.md`, `docs/PLAN.md` (verbatim copy of the brief), `docs/PROGRESS.md`, `docs/SELECTORS_LOG.md`.
- Files: `CLAUDE.md`, `docs/*`.
- Verification: files exist.
- Ruling: the plan's `coc-automation/` root is the existing working directory `/media/Secondary/Project/iInsureAutomate` (no nested folder). Cost if wrong: move the files.
- Not a git repo; `.gitignore` is in place for when it becomes one.

## 2026-12-03 — Phase 1 (scaffold)
- Done: npm project, dev deps (`@playwright/test`, `typescript@5`, `@types/node`, `dotenv`), Chromium installed, `tsconfig.json`, `playwright.config.ts`, scripts, `.env.example`, `.gitignore`.
- Verification: `npx tsc --noEmit` → exit 0; `npx playwright test --list` → "Total: 1 test in 1 file".
- Note: `http://172.16.29.243/iInsure/index.action` returned HTTP 200 from this machine.

## 2026-12-03 — Phase 2 (selectors)
- Done: `src/selectors.ts` with `LOGIN`, `HEADER`, `DETAILS`, `COMMON` from plan section 5. The agent dialog selectors are nested in `HEADER.agentDialog`; `DETAILS.totalAmount` is added because `readRiskRow` needs it.
- Verification: `npx tsc --noEmit` → exit 0.

## 2026-12-03 — Phases 3–8 (code written, NOT verified live)
- Done: `src/flows.ts` (login, openNewCoc, fillHeader, goToDetails, assertNoValidationErrors, selectAgent, addRisk, readRiskRow, postPolicy), `tests/post-coc-policy.spec.ts`, `data/coc-policy.json`.
- Verification so far: `npx tsc --noEmit` → exit 0; `npx playwright test --list` → 1 test. **No live run yet: there is no `.env` (no credentials).**
- Rulings (small deviations from the brief):
  1. In `addRisk`, `assertNoValidationErrors` runs before the `saveRisk` URL check, so a validation re-render gives a readable error instead of a timeout.
  2. Day dropdown is matched with `^0?<d>$` because the label format ("3" vs "03") is not mapped.
  3. `"<unique>"` in the JSON is replaced at runtime by one base36 timestamp token (same token in every field; the fields are checked separately by the site).
  4. Post runs only when `SKIP_POST=false` exactly; any other value skips.
  5. A failure after Next appends the policy number to the error (plan gap 5).
  6. Phase 5 uses the plan's temporary fallback (`getByText(code, {exact:true})` in `#agentListResult`); the result-row markup is **still unmapped**.
- Open questions: gaps 1–3 in plan section 7 (agent row markup, iInsure→iWrite session handoff, one vs. two Next clicks).

## 2026-12-03 — Phase 7 live verification (full run with Post) — PASSED
- Command: `SKIP_POST=false npm run post-coc:headed` (env var for this run only; `.env` still has `SKIP_POST=true`) → `✓ 1 passed (51.5s)`.
- Printed `Policy no.: 100470980`, `COC no.: 091000008218169`. `postPolicy` redirected to `/iWrite/coc/createNewCocPolicy` and the `ul.success` banner contained "Policy was successfully posted" (the test asserts this).
- **Policy 100470980 is now POSTED** (final) on the live system. Authorized by the developer for this run.
- Still unposted from earlier dry runs (clean up by hand): 100470963, 100470965, 100470966.

## 2026-12-03 — Extension track, Phase 0 (docs)
- Developer approved a Manifest V3 Edge/Chrome extension in `coc-extension/` (Excel upload modal on the COC page; one row = one policy + one vehicle; Post behind a confirmation; Edge + Chrome only). Plan: `docs/EXTENSION_PLAN.md`.
- Files: `docs/EXTENSION_PLAN.md` (copy of the approved plan), `CLAUDE.md` (pointer).
- Verification: files exist.
- Note: the plan's "Post banner/redirect unverified" risk is now resolved by the Phase 7 live run above (banner "Policy was successfully posted", redirect to `/iWrite/coc/createNewCocPolicy`). Whether the Post confirm is a native `confirm()` is implied by `page.once('dialog')` passing, so Phase 6 can rely on it.

## 2026-12-03 — Extension track, Phase 1 (scaffold)
- Done: `coc-extension/` with `package.json` (esbuild, typescript 5, @types/chrome, @types/node), `tsconfig.json`, `build.mjs` (esbuild → `dist/`, copies the manifest), `manifest.json` (MV3; matches `http://172.16.29.243/iWrite/*`; `page-hook.js` in MAIN world at `document_start`, `content.js` at `document_idle`), stubs `src/content.ts` and `src/page-hook.ts`, `.gitignore`.
- `src/content.ts` imports `../../src/selectors` to prove the shared selectors bundle.
- Verification: `npm run typecheck` → exit 0; `npm run build` → `dist/{content.js,page-hook.js,manifest.json}`; `dist/content.js` contains the bundled `#cocHeaderForm` selector.
- **Not verified:** loading `dist/` unpacked in Edge/Chrome (the plan's last Phase 1 check). Needs a person: `edge://extensions` or `chrome://extensions` → Developer mode → Load unpacked → `coc-extension/dist`.

## 2026-12-03 — Extension track, Phase 2 (Excel)
- Done: `coc-extension/src/excel.ts` (`parsePolicies` pure parser/validator, `readPolicies(Blob)` wrapper, `COLUMNS`), `scripts/make-template.ts` → `template/coc-template.xlsx` (sheets `Policies` header row only + `Lists` code reference), `tests/excel.test.ts`.
- Rulings: (1) uses `read-excel-file` 9.3.20 via the `/web-worker` entry (no Worker spawn, so a page CSP can't block it) and `write-excel-file` (dev only) for the template; (2) the template has headers only, no sample row, so nobody uploads fake data by accident; (3) `bodyType`/`vehicleType` are required but not enum-checked, since the plan's code lists are partial; (4) `coverType` `6` is normalized to `06`; (5) a row with any error is dropped from `rows` and the UI must block the run while `errors` is non-empty.
- Verification: `npm run typecheck` → exit 0; `npm test` → 7 pass, 0 fail (good row, coverType 6→06, bad authNo/enum/missing, duplicate plate, missing column/empty sheet, non-date, xlsx round trip with a real Excel date → `{y:2026,m:12,d:3}`); template re-read by `readPolicies` → all columns found, "No policy rows found".
- **Not verified:** the library inside a real content script in Edge/Chrome (File from the modal's `<input type=file>`); that is checked in Phase 4.
- Known limit: numeric cells over 15 digits lose precision in Excel itself; users must format those as text (comment in `excel.ts`).

## 2026-12-03 — Extension track, Phases 3–5 and 7 (code + live no-Post run PASSED); Phase 6 code written, NOT run live
- Done: `coc-extension/src/{page-hook,dom,state,steps,modal,content}.ts`, `build.mjs` (also ships the template as a web-accessible resource), `e2e/extension.spec.ts` + `playwright.config.ts`, `README.md`, `npm run pack` → `coc-extension.zip`.
- Phase 3 (DOM): `setValue` sets the value and fires native `input`/`change` so jQuery handlers run; `selectBy*` waits for AJAX-filled options; `waitIdle` uses the XHR count that `page-hook.ts` (MAIN world) publishes on `<html data-coc-xhr>`.
- Phase 4 (UI): Shadow DOM modal (open mode) with a floating button on the COC header page, template link, upload, per-row error list that disables Run, preview, results table, CSV download.
- Phase 5 (steps, Post off): `header → header-submitted → risk-submitted` (+ `post-submitted` for Phase 6). The marker is saved before every submit click; a wrong page, validation error or 60 s with no response stops the run and reports the policy number left unposted.
- Phase 6 (Post): implemented in `steps.ts` behind `state.post` (checkbox + confirm showing the row count). **Not run live: needs the developer's go-ahead for that run.** To run: `cd coc-extension && EXT_POST=true npm run e2e -- --grep upload` (posts 2 policies).
- Phase 7: README (users, template columns, install, IT force-install route), `npm run pack`.
- Verification: `npm run typecheck` → exit 0 (extension and repo root); `npm test` → 7 pass; `npm run e2e` (headless Chromium with the extension loaded) → invalid file blocked with "authNo must be exactly 12 characters" and Run disabled; a faked `header-submitted` state after reload → "Interrupted", no step re-run; **live 2-row run, Post off → "Finished: 2 of 2"**, policies **100470981** (COC 091000008218171) and **100470982** (COC 091000008218172). Both are saved and UNPOSTED. This also confirms `read-excel-file` works inside a real content script and Excel→form values reproduce the Playwright flow.
- Findings: (1) the agent dialog's fields arrive after the dialog is visible: wait for `#branch_agent` etc. (first run failed safely there, before Next, nothing saved). (2) The iInsure menu click `#iim001_1_m` does nothing in a persistent Chromium context (needed for extensions) but works in a normal launch, with or without the extension; cause unknown. e2e works around it by logging in with a normal browser and copying cookies. Real users are unaffected (their browser is normal). (3) Direct navigation to `/iWrite/coc/createNewCocPolicy` between rows works with the session cookie.
- Not verified: loading in real Edge, the Post step, programmatic value-setting vs the keypress digit filters on year/seats beyond the one run (premium was computed and `saveRisk` succeeded), IT force-install, running with inception/expiry dates (no live row used them).
- Unposted policies to clean up by hand: 100470963, 100470965, 100470966, 100470981, 100470982.
- Incident: an earlier debug command of mine printed the `.env` credentials into the session output. Consider rotating that test password.

## 2026-12-09 — Verify + Print track, Phase 0 (read code + plan; differences found, waiting for Dabs)
- Done: `docs/PLAN_VERIFY_PRINT.md` (verbatim copy of the plan), pointer in `CLAUDE.md`. Read `steps.ts`, `state.ts`, `dom.ts`, `modal.ts`, `page-hook.ts`, `manifest.json`, `build.mjs`, `TECHNICAL_SPEC.md`. No code changed.
- Differences / gaps (details in the Phase 0 report to Dabs; each needs a ruling before the phase it touches):
  1. `fail()` in `steps.ts` is row-based: in the verify/print phase `s.i === rows.length`, so it would append a bogus "row N+1" result instead of marking the row being verified. Needs a phase-aware version (Phase 3).
  2. `watchdog()` (60 s after a click, assumes the page reloads) must not be used for search/print: this page never reloads.
  3. `window.open`/`target=_blank` tabs get a **copy of `sessionStorage`**, and `/iWrite/printCoc` matches the content-script pattern, so `content.js` would run in the print tab with a live `coc-ext-run`. Needs a guard (Phase 6).
  4. Phase 7 "Verify & print only" has no source for `branch`, `prod`, `authNo`, `cocNo` per policy (the plan names only policy numbers). 100470960 appears only in the plan, not in this log.
  5. `tabs` permission looks unnecessary (host permission already covers URLs; `remove` and `openerTabId` need none) and adds a "browsing history" warning. Propose dropping it unless Phase 5 shows a need.
  6. Grid Branch/Product cells may hold names rather than the Excel codes; confirm in Phase 2.
  7. Direct `location.assign('/iWrite/generateCsv')` is unverified (the header page worked this way; menu click may be required for this page).
  8. A run that stops on an error never reaches verify/print for the rows already posted.
  9. TECHNICAL_SPEC §3/§9 ("no permissions, no background") become wrong; updated in Phase 8.
- Dabs's rulings (2026-12-09): Phase 7 input = small JSON list of posted policies (branch, prod, polno, authNo, cocNo), kept out of git and out of `dist/` (no data leaks); drop the `tabs` permission unless Phase 5 shows a need; a stopped run skips verify/print (as is).
- Phase 1 done: `COC_MODULE` + `COC_GRID` added to `src/selectors.ts`, logged in `SELECTORS_LOG.md` (marked not yet re-confirmed live). Typecheck passes at repo root and in `coc-extension/`.
- Phase 2 done: `dom.ts` got `searchCoc`, `parseCocGrid`, `openPrintDialog`, `setPrintOptions`, `submitPrintDialog` (the only one that prints; unused so far), `cancelPrintDialog`, `polDigits`; `must()` takes an optional root. `e2e/coc-module.spec.ts` (live, read-only) passes: 100470960 + `WA` → 1 row, `WO` → nodata, dialog opened, options set, cancelled, no new tab. Resolves Phase 0 items 6 (grid holds codes) and 7 (direct `goto` works). Typecheck passes.
- Phase 3 done: new `coc-extension/src/verify.ts` (pure: `verifyRow`, `printFolderName`, `polDigits`, types), `state.ts` (Steps, `PrintOptions`, Result `verify/print/file`, RunState `print/printFolder/v`, CSV columns), `steps.ts` (`nextRow()` hands over to the verify phase; `verifyPhase()` loop on the same page; `fail()` is phase-aware; re-reads state each row so Stop is never overwritten; an unexpected path stops the run). Unit tests: 16 pass (9 new: all 5 verify outcomes + retry + error + folder-name AM/PM/midnight/noon). **Printing is not wired yet**: verified rows keep `print` empty until Phase 6; `print.enabled` defaults to false and no UI sets it yet. The existing e2e (`extension.spec.ts`) was not re-run: it saves real policies.
  - Choice to confirm: search order for "not found" is expected filter → other filter → 2 s wait → expected filter again (3 read-only searches max).
- Correction to Phase 2: my first e2e run launched Chromium without `channel: 'chromium'`, so the extension was **not loaded** (page-hook absent; `waitIdle` passed only because a missing counter reads as 0). Fixed in both new specs and re-run with the extension loaded: Phase 2 e2e still passes (WA 1 row, WO nodata, dialog opened/cancelled, no new tab).
- Phase 4 done: `modal.ts` — "After posting" section (shown only with Post ticked; Verify and print ON by default; letterhead N / blank dates N defaults; hint text), stored in `RunState.print` on Run (confirm text mentions printing); progress view for `coc-*` steps ("Verifying and printing: k of n", progress bar, Searching (W/ Auth) → Verified → Printing… ); results table + CSV have Verify/Print/File; end-view summary line. `dom.ts` `flash()` (2 px outline, 400 ms) on the fields/row/checkbox/dialog options. `e2e/modal-print.spec.ts` passes (options visible only with Post, defaults, nothing started). **Not exercised live:** that Run stores the chosen values — clicking Run would save real policies.
- Phase 5 discovery print DONE once (approved by Dabs 2026-12-09; policy 100470960, w/o Letter Head, dates not blank; `e2e/discovery-print.spec.ts`, gated by `DISCOVERY_PRINT=true`). Run headless Chromium with the popup blocker **enabled**. Findings:
  - The confirm was auto-accepted (no dialog event) and `data-coc-auto-confirm` was cleared afterwards (null).
  - Requests to `/iWrite/printCoc`: **1 POST** (fields branchCode, prodcode, polno, location, riskno, seqno, cocNumber, blankInception, withLetterhead, objectId) **then 1 GET** to the same URL (probably the PDF viewer's own fetch; not confirmed).
  - **One** new tab opened, URL `/iWrite/printCoc`, `document.contentType = application/pdf` → **inline PDF in Chrome's viewer**. No download event, no JS dialog. A wrapped `window.print()` was never called (the PDF viewer's own print is not observable this way).
  - The popup was **not blocked** here, but Playwright's `evaluate` runs with a user gesture, so this does **not** prove a script click in real Chrome is allowed. Must be checked in real Chrome (Phase 6).
  - The opener stayed on `/iWrite/generateCsv`; re-searching afterwards gave an identical grid row → **printing changed nothing visible in COC Module** (supports "continue on print failure", §6.6).
  - **The extension's content script runs in the print tab** (`#coc-ext-host` present). No run state was present in the test, so a live run's `sessionStorage` copy is still unchecked → guard needed (Phase 0 item 3 confirmed as real).
  - **NOT captured (my spec bug: a later GET overwrote the POST response):** Content-Type / Content-Disposition of the POST response, the PDF bytes, whether the GET returns the same PDF. **Not tested:** printing the same COC twice (would be a second print).
  - Spec fixed to record every response (method + all headers + body per response) and to exclude the opener tab. Not re-run: needs approval.
- Dabs chose **Approach A** (2026-12-09). Phase 6 built, NOT yet tested with a print:
  - `src/background.ts` (service worker), manifest `permissions: [downloads]` + `host_permissions` (no `tabs`, as agreed), `build.mjs` entry, `content.ts` does nothing on `/iWrite/printCoc` (guards the Phase 0 item 3 risk), `steps.ts` prints verified rows (`printing` marker first, one at a time, failure → `print: failed: …` and the run continues), `verify.ts` `printFileName`.
  - Protocol deviation from plan 6.1 (needs Dabs's OK, small): two messages, `print-expect` → `print-armed`, then the page's Submit click, then `print-wait` → `print-saved | print-failed`. Reason: a single request/response could not guarantee the background is listening before the tab opens.
  - Approach A uses a plain GET of the tab URL (`chrome.downloads.download`). **Unproven** (the discovery print saw a GET to `/iWrite/printCoc` but no body was captured). Safeguard: the download is checked on completion; if it is not `application/pdf` the file is deleted and the row is `print: failed: GET of the print URL returned …` → then STOP and propose B (plan 6.5). The attachment case (`onDeterminingFilename`) is also handled, untested.
  - Tests without printing: unit 17 pass (`printFileName` added), `e2e/background.spec.ts` (worker starts, permissions) + earlier e2e pass. Print test written, gated (`PRINT_E2E=true`): `e2e/print-download.spec.ts` (injects run state for 100470960, runs verify→print through the extension, checks the file is a real PDF and the tab closed). Single-row run → Downloads root; the `BulkPrinting_…` subfolder (2+ rows) needs a 2-policy print (100470980) later, Phase 7.
  - Unverified: Chrome's own "Ask where to save" setting vs `saveAs:false`; whether real Chrome allows the script-triggered popup; MV3 worker lifetime during the 30 s wait.
- **Phase 6 test print RAN (approved, 1 print, 2026-12-09) — Approach A FAILED at the save step.** Verify → `verified`; the extension ticked the row, set options, armed the background, clicked Submit and the page opened the tab (the extension's own steps worked; the content-script guard was in place). The background's GET of the tab URL (`chrome.downloads.download`) completed with `text/html`, not a PDF (the response seen in discovery was Chrome's PDF-viewer wrapper page), so the safeguard deleted it and the row is `print: failed: GET of the print URL returned text/html, not a PDF`. No stray file was left in Downloads. Run state/exception handling behaved as designed (failure recorded, run ended `done`).
  - Per plan 6.5: STOPPED. Approach A as specified cannot save the file because the PDF only exists as the POST response. No further print was done.
  - Proposal: **Approach B**. Dabs approved building it (2026-12-09).
- **Approach B built (Phase 6), NOT yet proven with a real print:**
  - `page-hook.ts`: while the content script sets `<html data-coc-print-arm="1">`, a submit of `#printCocForm` (patched `HTMLFormElement.prototype.submit`, plus a capture-phase `submit` listener) is replaced by ONE `fetch` POST of the same form fields (`credentials: include`; urlencoded unless the form is multipart). The response must be OK and start with `%PDF`, else an error naming the content type. PDF goes back as a `data:` URL via `window.postMessage`. The arm is consumed on use; the content script also clears it in `finally`, so a manual print is never affected.
  - `background.ts` rewritten (tab listeners and `tabs` handling removed): message `print-save {url, folder?, fileName}` → `chrome.downloads.download({filename: folder/fileName, saveAs:false, conflictAction:'uniquify'})`, polls until complete/interrupted (30 s) → `print-saved | print-failed`. Protocol is now one message (supersedes the two-step deviation).
  - `manifest.json`: `permissions: [downloads]` only; `host_permissions` dropped (the worker no longer fetches).
  - `steps.ts printRow`: arm → `submitPrintDialog()` → wait for the captured PDF (45 s) → background saves. Marker-before-click, no retry, failure → row `failed` and the run continues, unchanged.
  - Not done vs the idea in my proposal: no tab is opened on the saved file afterwards (optional in plan 6.5; skipped; no popup/tab at all now).
  - Tests: `e2e/print-download.spec.ts` now has a **MOCKED** test (Playwright answers `/iWrite/printCoc` with a fake PDF; verified live search is real, nothing printed) → passes: row `verify: verified, print: saved`, exactly one POST, no tab, `download()` asked for `COC_091000008218161_AL-PTP-100470960.pdf`, `saveAs:false`, `uniquify`, a `data:application/pdf` URL. A REAL test (`PRINT_E2E=true`) is written, not run. Unit 17 pass; background/coc-module/modal e2e pass.
  - Harness limit: Playwright renames downloads to GUIDs, so the real saved file name and the `BulkPrinting_…` subfolder creation by Chrome were **not** observed; only the requested path is asserted.
  - Unverified: what the real server returns to a `fetch` POST (is it the PDF directly or an HTML wrapper like the tab showed?) — this is the one thing the next real print answers; if not a PDF the row fails with the content type and we stop and report.
- (superseded) Next: Dabs approves ONE print for `e2e/print-download.spec.ts` (that print is the Phase 6 check). Old option text: approve ONE more print to capture POST headers + test whether a GET of the tab URL returns the PDF (decides Approach A vs B), or choose B now.

## 2026-12-09 (later) — Phases 6–8 (Dabs: "finish all this until phase 8", then commit + push)
- **Phase 6 DONE.** Real print through the extension (policy 100470960, Approach B): `verify: verified`, `print: saved`, file is a valid PDF (66,744 bytes) from a `fetch` POST; no tab; no popup issue.
- **Bug found and fixed:** `searchCoc` (and a lookup script) could read the previous search's grid when two searches used the same filter. `searchCoc` now also waits for `#cocListResult`'s first child to be replaced. `verifyRow` already filters rows by policy number, so a stale grid could only have produced `not found`, never a wrong `verified`.
- **Phase 7 DONE (mocked) / partly real:** `e2e/verify-print-only.spec.ts` injects run state for already-posted policies from `e2e/policies.local.json` (gitignored via `*.local.json`; not copied to `dist/`; made by `scripts/lookup-policies.ts`, read-only; holds branch/prod/polno/authNo/cocNo of 100470960 and 100470980). `e2e/real-chrome.ts` launches Chromium itself over CDP and overrides Playwright's download interception, so file names and the `BulkPrinting_…` subfolder are observed **for real**. MOCKED 2-policy and 1-policy tests pass: one folder `BulkPrinting_12092026-0614AM` with `COC_091000008218161_AL-PTP-100470960.pdf` and `COC_091000008218169_AL-PTP-100470980.pdf`, 1-policy run saved to the download root, one POST per policy, no tab.
- **NOT DONE: the real 2-policy batch print** (`PRINT_E2E=true npx playwright test -c playwright.config.ts e2e/verify-print-only.spec.ts -g "REAL 2 policies"`). The permission classifier denied it ("Real-World Transactions") although Dabs had approved prints; I did not work around it. Run it by hand if wanted (2 prints of the test policies). Single real print was proven earlier.
- **Phase 8 DONE:** `TECHNICAL_SPEC.md` (§3, §9, §10 updated; new §13), `README.md` (users: where files go, "Ask where to save" bypassed, what is verified; developers), `SELECTORS_LOG.md`.
- Known gaps: `nextRow()` creating `printFolder` is not unit-tested (the spec injects the folder); the real Run click path with Post (verify/print after a real posted batch) was never run end to end because it would post new policies; the Excel-run options stored by Run were not exercised live; Edge not tested; the optional "open the saved file in a tab" idea was dropped.
- Per the plan, the extension must still be re-packed (`npm run pack`) and redeployed for users; `coc-extension.zip` / `.crx` are gitignored and were not rebuilt.

## Next step
0. (Verify + Print track) Phases 0–8 done. Left for Dabs: the real 2-policy batch print (command in the entry above), a real Post + verify/print run when a posting is approved, `npm run pack` and redeploy.
1. Developer decides on a live Post run through the extension (`EXT_POST=true npm run e2e -- --grep upload`); fix whatever it shows.
2. Try one row with inception/expiry dates; load `coc-extension/dist` in Edge by hand; ask IT about force-install.
