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

## 2026-12-15 — New step: authenticate AL/DS/SI risks before Post (Dabs's request)
- Rule from Dabs: branches AL, DS, SI → leave authNo blank; after Add to List select the risk → Show Details → Authenticate → fill modal → Save → Post.
- Probed live (read-only apart from one saved, unposted test policy **AL-PTP-100471088**, to be cleaned up by hand). Findings are in `SELECTORS_LOG.md` (2026-12-15 rows). No extension code changed yet; Dabs chose "new Excel columns" for the modal values.
- Open before building: (1) the modal's Submit calls an external authentication API and cannot be undone → needs Dabs's OK for ONE live Submit on 100471088; (2) which button is "Save" (probably `#update` "Update to List" on `viewRisk`) and where it lands (unconfirmed until a Submit is done); (3) DS/SI dialog variant (standard dialog has a password); (4) verify phase: after authenticating, the grid shows an auth no, so `verifyRow` must expect `WA` for these rows.
- **Built (2026-12-15, not yet run live):** AL/DS/SI rows. Excel: `authNo` must be blank, new columns `regType`, `mvType`, `taxType`, `mvPremType` (codes; template Lists sheet has all choices); other branches unchanged. `steps.ts`: after Add to List, **only when Post is ticked**: select radio → `#show` → `#primeOneAuthenticateButton` → fill dialog → Submit (marker `auth-submitted` first; reload there = stop, never retried) → check `authNo` + flag `P` or stop with the site's message → `#update` (Save, per Dabs) → **always verify before Post**: the grid row must show an Auth No (else stop, not posted) → Post. The Auth No read from the grid is stored on the row so the verify/print phase searches W/ Auth. Unit tests 19 pass; typecheck OK at root and in `coc-extension/`; template/sample regenerated.
- **Not proven:** the real Submit, where `#update` lands, a possible confirm() on Update to List, DS/SI dialog variant (Dabs: probe a sample later). The only live test needs ONE real Authenticate Submit on a throwaway AL policy (e.g. 100471088, still unposted) and Dabs's go-ahead.
- **Live authenticate test, 2026-12-15 (Dabs approved one Submit on AL-PTP-100471088): FAILED on the site's answer, so the extension was NOT packed.** Through the extension (`e2e/authenticate.spec.ts`, gated `AUTH_E2E=true AUTH_POLNO=…`): risk selected → Show Details (`/iWrite/coc/viewRisk`) → Authenticate → dialog filled (N / C / 1 / 1) → Submit (one call) → the site answered **"COC Series is already used in a transaction."** The extension read that message, stopped the run with `Authentication failed: …`, did not click Update to List and did not Post. So the mechanics up to Submit work; the success path (auth no returned, `#update`, grid check) is still **unproven**. Policy 100471088 is still saved, unposted, no Auth No (clean up by hand). Two earlier attempts of the same spec never reached Submit (test bugs, no API call in their traces).
- Open: why the COC series (091000008218201) counts as used (a COC number the authentication system already knows?). Needs Dabs / whoever runs the authentication service. `npm run pack` NOT run.
- **Authenticate test #2 (fresh policy AL-PTP-100471089, COC …202, one Submit): authentication SUCCEEDED** (site returned `authNo` `LTMS-5EFE-E325-7207`, `successMessage: success`, 19 characters) but the run stopped at Update to List: the script click was **swallowed by the modal "authentication result" dialog's overlay** (jQuery UI). Proven read-only on the same page: with the dialog open a DOM click on `#update` submits 0 times, after closing it 1. Fix in `steps.ts authenticate()`: click OK on `#authConfirmationDialog`, wait until it is closed, then `#update`. **Result:** 100471089 now has an auth no at the authentication service (consumed) but NOT saved on the policy (grid Auth No empty, unposted, Authenticate button still shown). Not re-run: a second Submit would need a fresh policy and Dabs's OK. Also: the Auth No is 19 chars; the old 12-character rule on the server may or may not apply on Update to List; unproven.
- **Authenticate test #3 PASSED (2026-12-15, fresh AL-PTP-100471090, COC …203, one Submit, no Post):** via the extension: select risk → Show Details → Authenticate → dialog (N/C/1/1) → Submit → auth no `LTMS-25G3-70GG-895G` → OK on the result dialog → Update to List → landed on `viewPolicyDetails?…success=true` → grid check passed (Auth No present) → run `done`, note `authenticated`. The 19-character auth no is accepted on save. Policy 100471090 is saved, authenticated, UNPOSTED (clean up by hand, with 100471088 and 100471089). `npm run pack` run: `coc-extension/coc-extension.zip` rebuilt. Still unproven: the real Post after authentication, the verify/print phase for an authenticated row (W/ Auth search with the stored auth no), DS and SI dialogs, and Excel upload of AL rows through the UI.

## 2026-12-15 (later) — run time + timing test files (Dabs's request)
- Run time: `RunState.startedAt` (set on Run) and `endedAt` (stamped by `saveState` the first time the status is no longer `running`: done, error or stopped). The end view shows "Run time: 3 min 25 s (205 s)" (`fmtDuration`, unit-tested; covers the verify/print phase too). Not added to the CSV. Runs started before this build have no start time and show nothing.
- Test files `coc-extension/template/coc-test-10|20|30|100.xlsx` (all branch AL, unique plate/engine/chassis/MV per row, parse with 0 errors). Made by `npm run sample` (also rewrites `coc-sample.xlsx`). Each file has its unique values baked in: use it once, then regenerate. A run WITH Post authenticates and posts every row (real, irreversible); without Post it only saves unposted policies. Not run.

## 2026-12-18 — Parallel mode (up to 5 tabs): read-only probes (Dabs's question; not in a plan, nothing built)
- Probe script `coc-extension/scripts/probe-parallel.ts` (read-only: login, page loads, Open Policies search; never Next/Add/Post/Authenticate/Print).
- Header form (`#cocHeaderForm`, action `savePolicy`) has **no Struts token** or per-tab hidden id: two tabs on one login get identical forms.
- One login = one `JSESSIONID` (path `/iWrite`), shared by all tabs of the profile.
- The server does **not** serialize requests per session: header-page HTML x5 serial ≈ 550 ms, x5 parallel ≈ 170 ms (= one request), x10 parallel ≈ 230 ms. Full page loads in 5 browser tabs: ≈ 900 ms serial vs ≈ 600 ms parallel (browser's 6-connections-per-host limit on assets).
- Open Policies (`/iWrite/openPolicyFilter`, category P) finds unposted policies (e.g. 100471088) but only offers Print, not opening the policy, so the policy details page cannot be reached without saving a new policy.
- **Still unknown (cannot be tested read-only):** whether iWrite keeps the policy being edited in the HTTP session (cross-tab mix-up risk on Add to List / Authenticate / Post), and whether concurrent saves race for COC series numbers. Next: Dabs decides whether to allow a 2-tab save-only test (creates unposted policies to clean up).
- **2-tab test through the extension PASSED (2026-12-18, approved by Dabs, Post off):** `coc-extension/e2e/parallel-2tab.spec.ts` (gated `PARALLEL_E2E=true`): one login, 2 tabs, each uploads its own 1-row AL file via the modal, Run clicked in both at once. Server order: savePolicy A and B in the same millisecond, then saveRisk A, saveRisk B (worst case: both headers saved before either Add to List). Result: A → 100471129 / COC …227 / its own plate; B → 100471128 / COC …228 / its own plate; COC Module (independent read, WO) confirms each. No mix-up and no COC-series clash on Next + Add to List. Run time 6 s for both rows.
  - **Unposted, clean up by hand:** 100471128, 100471129.
  - Not covered (needs Post on): Show Details → Authenticate → Update to List (the Show Details radio value is `loc,riskno,seq,cocNo`, no polno, so `viewRisk` may rely on the session) and Post. These are the remaining parallel risks.

## 2026-12-18 (later) — Parallel mode built (PLAN_PARALLEL.md phases 1–2), live test FAILED: one login is NOT safe
- Built (2 agents + review): `parallel.ts` (splitRows/mergeRun), background coordinator (`storage` permission), `state.ts`
  (rowNos, par, report on save, `Result.authNo` so a merge keeps Auth Nos), `steps.ts` (original row numbers, chunks never verify),
  `content.ts` (claim), `modal.ts` (Tabs field, combined lead view, Stop all). Unit 27 pass; typecheck, build,
  `background.spec` (now expects downloads + storage) and `modal-print.spec` pass. `npm run pack` NOT run: zip unchanged.
- Live `e2e/parallel-run.spec.ts` (6 rows, 5 tabs, Post OFF), 3 runs:
  - Runs 1 and 2 were cut short by MY test bugs (wait matched a tab's "Finished"; then an evaluate during navigation threw).
    Read-only checks: 100471135–139 and 100471141–144 each hold their own car; **100471140 has a header only (no car)**.
  - Run 3 ran to the end: **tab 5's Next landed on tab 3's policy 100471148** (page showed it instead of a new policy),
    its Add to List was rejected (stayed on `/iWrite/coc/saveRisk`), the extension stopped that tab ("Interrupted…").
    Nothing posted; 100471148 still has only row 3's car; row 5 got no policy. Other rows fine: 147, 149, 150, 151.
  - **Conclusion: iWrite keeps the policy being edited in the HTTP session.** Near-simultaneous Next clicks in tabs sharing one
    login cross over (consistent with the known "Next may need 2 clicks"). The earlier 2-tab pass was timing luck.
    Unknown: whether tab 5's Next overwrote 148's header with row 5's header data (all test rows had identical headers).
  - Unrelated: 100471145 (posted, authenticated, assured "SAMPLE TEST 1") is someone else's run of a `coc-test-*.xlsx` file
    on the same server at the same time; not from these tests.
- **Unposted test policies to clean up by hand:** 100471128, 100471129, 100471135–100471144 (140 = header only),
  100471147–100471151.
- Next: Dabs decides (shelve parallel mode / separate logins per tab / lock the session-bound steps). Do not ship the Tabs field.

## 2026-12-22 — Can parallel work? Per-tab iWrite sessions (read-only probes, `scripts/probe-parallel.ts sessions|authkey`)
- Root cause (2026-12-18): all tabs share ONE iWrite session, which holds the policy being edited. Fix idea: one iWrite session per tab.
- **Two iWrite sessions for the same user work side by side** (both open the COC header page; a 2nd login did not end the 1st).
- **The iInsure → iWrite handover ends the iInsure login** (`/iInsure/` then redirects to the login form), so each extra
  iWrite session needs a fresh iInsure login — unless the `/iWrite/main?umap=…&authKey=…` handover URL can be replayed.
- NOT finished: the replay test (`authkey` step). The server became unreachable from this machine mid-probe
  (route via 192.168.0.1: off the office network/VPN). Re-run `npx tsx scripts/probe-parallel.ts authkey` when back on the network.
- **Parallel run WITH Post (not mine; result pasted by Dabs, 2026-12-22), file `template/coc-test-5.xlsx`, 5 tabs:** tab 1 authenticated
  and posted **100471171**; tabs 2–5's Next all landed on 100471171 (same session crossover) and stopped at `Element not found: #new`.
  Read-only checks: 171 = row 1's data (assured "SAMPLE TEST 1", plate PVE2MYJ07, Auth No LTMS-F237-84E5-EG89, COC …261);
  no leftover policies (100471172–175 not found; 170 is someone else's). Unverified: whether tabs 2–5's header saves touched
  171's header (the COC Module "assured" column may come from the risk) — check 171's header in iWrite by hand.
  `coc-test-5.xlsx` values are now used: regenerate (`npm run sample`) before reuse.
- **Handover-link probes (2026-12-22, read-only, `probe-parallel.ts authkey|authkey5`):** the `/iWrite/main?umap=…&authKey=…` link
  can be **replayed** with no iWrite cookie: each replay gives a NEW, separate iWrite session that opens the COC header page,
  and the original session keeps working. 5 sessions from one login: all distinct, all stay valid. The link **expires between
  30 s and 60 s** after login (15 s/30 s OK; 60 s/150 s/300 s give a session that cannot open COC pages).
  Implication: an extension could create up to 4 extra sessions right after login and pin one per tab (chrome.cookies +
  declarativeNetRequest per-tab Cookie header), so tabs no longer share the session that holds the current policy.
  Not yet known: idle timeout of an unused iWrite session (keep-alive needed?), and IT's view on replaying the handover link.
  Not yet proven: that separate sessions remove the crossover under real concurrency (needs a Post-off run that saves policies).
- Plan updated (Dabs, 2026-12-22): `PLAN_PARALLEL.md` phase 5 per-tab sessions (prerequisite), phase 6 per-step timing,
  phase 7 per-tab printing; status note at the top. Not approved yet: shared row queue, "verify/print whatever was posted",
  overlapping prints in one tab, direct print POSTs.
- Next: Dabs decides on (a) hiding the Tabs field in the build now, (b) the 5-window Post-off session test (phase 5 step 1),
  (c) asking IT about replaying the handover link. Phase 6 (timing) can be built any time; it changes no flow.

## 2026-12-22 (later) — Phase 6 built; phase 5 step 1 PASSED (separate sessions remove the crossover)
- **Phase 6 (timing) built** (agent): `Result.t` per step (header, risk, auth, post, search, dialog, pdf, save), `lap()`,
  `avgTimings()`, CSV `t_*` columns (seconds), end-view "Average per row" line. Unit 30 pass. Not seen live with prints yet.
- **Proof `e2e/sessions-proof.spec.ts`** (gated `SESSIONS_E2E=true`, `MODE=shared|separate`; forced order: every tab's first
  Next is held until all clicked, then released one by one after the previous was answered):
  - Control, 1 shared session, 2 tabs: **2 Next clicks → 1 policy** (100471173 "DABS SESSION TEST 2"; tab 1 created none)
    = crossover reproduced on demand. (Run cut off by a wait bug in my spec → 173 has a header only, no car. Wait fixed.)
  - **Separate sessions, 5 profiles, sessions replayed from the handover link: PASSED.** 5 tabs done, 5 distinct policies,
    each with its own car + name in COC Module: 100471174–100471178.
- Handover response (cookie-less replay): `200`, `Set-Cookie: JSESSIONID=…; Path=/iWrite; HttpOnly`, and the page's links carry
  the SAME id as `;jsessionid=…` (URL rewriting) → a background `fetch(link, {credentials:'omit'})` can mint a session and
  read its id from the body without touching the cookie jar.
- Idle-timeout probe was stopped before its first checkpoint (no result).
- **Unposted, clean up by hand:** 100471173 (header only), 100471174–100471178.
- **Phases 5 (mechanism) + 7 built, phase 6 live-confirmed; `npm run pack` done (coc-extension.zip 2026-12-22 16:23).**
  - Phase 5: `content.ts` on `/iWrite/main?…authKey=…` sends `sess-handover`; background `makeSessions` does 4 cookie-less
    GETs of the link and reads each new id from the page's `;jsessionid=` links (`sessionIdFrom`, unit-tested); stored in
    `storage.session` (`coc-sessions`). `par-start` checks each id (`createNewCocPolicy;jsessionid=…` shows the header form),
    refuses with "log out, log in again" if too few, opens each worker tab blank, adds a DNR session rule for that tab
    (Cookie = its JSESSIONID, Set-Cookie removed), then navigates it. Rules removed on par-clear / tab close / next start.
    Manifest: + `declarativeNetRequestWithHostAccess`, `host_permissions: http://172.16.29.243/*`.
  - Phase 7: chunks carry print options + the run's one `printFolder` (picked at par-start, 2+ rows); each tab goes to
    COC Module after its rows and verifies/prints them; `rowOf()` maps original row numbers inside a chunk; `mergeRun` only
    combines (no merged verify phase); lead view shows "verify/print k of n" per tab. `Result.authNo` copy-back removed.
  - Tests: unit 29 pass; typecheck/build OK. e2e: background, modal-print, print-download (mocked), verify-print-only
    (mocked x2) pass. **`parallel-run.spec` (live, Post off, 6 rows/5 tabs, extension-made sessions, forced crossover
    order) PASSED**: 100471180–100471185, each its own car; timing line "Average per row: header 4.6 s • risk 2.7 s".
    **`parallel-print.spec` (MOCKED print) PASSED**: 2 tabs verified+printed at once, one folder, one POST per policy, merge adopted.
  - Not proven: a Post-on parallel run (authentication + Post in parallel tabs), a real parallel print, Edge, install-warning
    text for the new permissions, session idle timeout (probe stopped), IT's view on replaying the handover link,
    a fresh 1-tab live posting run after these changes (engine change is small; not re-run to save policies).
  - **Unposted, clean up by hand:** 100471180–100471185 (plus the earlier lists).
- 2026-12-22: version raised to **0.2.0** (manifest + package.json), re-packed. 0.1.0 = before per-tab sessions (unsafe Tabs);
  0.2.0 = per-tab sessions + timing + per-tab printing. Dabs's 5-tab Post run on 0.1.0 posted 100471186 with coc-test-5.xlsx
  row 1 again (same car as 100471171: plate PVE2MYJ07, both authenticated) — duplicate to resolve by hand.
- 2026-12-22: **0.2.1**. Dabs on 0.2.0: "only 0 of the 3 extra sessions". Real-login check (`e2e/sessions-login.spec.ts`,
  read-only; the test browser needs `systemRedirect('iWrite')` because the menu click does nothing there) showed session
  creation is flaky: 1 of 4 once, 4 of 4 next. Fix: `makeSessions` retries (each id checked) until 4 work or ~25 s; Run's
  error now says why (no login seen since the extension loaded / N made at HH:MM, K still work). After the fix: 4 of 4 twice.
- Slowness: all waits poll with `sleep(100/200)` and worker tabs open in the background; real Chrome/Edge throttle timers in
  hidden tabs (≥1 s, ~1/min after 5 min). NOT measured: Playwright forces pages visible, and a raw Chromium try here also
  reported "visible". Possible fix (not approved): event-driven waits (MutationObserver) instead of timer polling.

## 2026-12-22 (evening) — 100-row 5-tab run: misfiled PDFs found and fixed
- Dabs's run: Posted 100 • Verified 100 • Printed 88. Failures: 8 × "no PDF captured within 45 s", 4 × "printCoc returned text/html".
- **Bug (found by checking every saved PDF's text against its file name): 6 of 88 files held the previous row's COC.**
  Print replies carried no ID, so a late reply (after a 45 s timeout or an HTML reply) was taken by the next row in the same
  tab, and the shift ran on. Wrong files: COC_…8388 (holds …8386 / 100471295), …8390 (…8388), …8391 (…8389 / 100471298),
  …8392 (…8391), …8394 (…8392), …8397 (…8394). COCs of 100471300 and 100471306 were never saved; 100471295 and 100471298
  (marked failed) do have PDFs, under the wrong names. The other 82 files match.
- Fix: the arm value is a per-print token; page-hook echoes it; the content script ignores replies with another token.
  Unit 29 pass; mocked print-download, parallel-print, verify-print-only pass. Not yet seen in a real print run; zip not rebuilt.
- Successful prints take ~5.8 s steady; the 9.2 s average is inflated by the 8 × 46 s timeouts. Cause of the timeouts and the
  HTML replies is unknown (the HTML body was not logged).

## 2026-12-22 (night) — 0.2.2: waits no longer throttled in background tabs
- Evidence from the 100-row CSV: the foreground tab (rows 1, 6, 11 …) ran header/risk/auth/post at ~2.4/1.9/4.0/2.4 s; the four
  background tabs at ~7.5/3/7/3 s, and rows 42–58 (5+ min into the run) had 36–57 s headers: Chrome's intensive throttling
  (timers ~1/min after 5 min hidden). Background tabs set the run's length.
- Fix: `dom.ts sleep` (used by `waitFor`/`waitIdle`, i.e. every wait) asks the service worker to wait (`{type:'sleep', ms}`), whose
  timers are not throttled; plain timer when `chrome.runtime` is absent (coc-module.spec injects dom.ts). `verifyRow` gets `sleep`.
  Unit 29 pass; background, coc-module (live, read-only), modal-print, print-download/parallel-print/verify-print-only (mocked) pass.
  Not measurable in Playwright (pages forced visible): the next real multi-tab run's CSV is the check (background-tab t_* should
  match the foreground tab). iWrite's own page timers (jQuery dialogs/AJAX widgets) are still throttled.
- 0.2.2 also carries the print-token fix. Zip re-packed.

## 2026-12-22 (night, later) — 0.2.3: print failures say what the server returned
- `page-hook.ts`: an HTML/non-200 reply now gives `…not a PDF: <title + body text, scripts/styles removed, first 300 chars>`
  (prefixed `[redirected to <path>]` when the POST was redirected, e.g. to a login page). Parsed with DOMParser: nothing runs.
- Page-hook posts `print-sent` (with the token) before the fetch. A 45 s timeout now reads either
  `print request sent, no reply from the server after N s` (server slow/stuck) or `…the page never submitted the print form`.
  A reply that arrives after the timeout is still ignored (not added to the row).
- New mocked test in `e2e/print-download.spec.ts` (HTML reply → exact note, no file). Unit 29 pass; print-download,
  parallel-print, verify-print-only (mocked), coc-module (live, read-only), background pass. Zip packed as 0.2.3.

## 2026-12-22 (night) — 0.2.3 run (5 tabs, 100 rows, Post+print): speed fix works; 3 tabs stopped at the auth result dialog
- **Speed:** background tabs now match the foreground tab: header/risk/post ~2.4/1.9/2.4 s in every tab (was ~7.5/3/3 with
  36–57 s outliers). Auth ~6 s in background tabs vs ~4 s in the foreground one (iWrite's own dialog timers are still throttled).
  Successful prints a steady ~5.8 s with 2 tabs printing, same as with 5: the server does not queue PDFs, so overlapping
  prints would pay off (not approved).
- **Print timeouts now explained:** 4 rows `print request sent, no reply from the server after 45 s` (56, 61, 71, 95).
  The server got the request and never answered in time. No HTML replies this run.
- **Stop:** rows 48 (100471426), 69 (100471440), 77 (100471447), tabs 3/4/2: `Timed out waiting for authentication result
  dialog to close`. Authentication had SUCCEEDED (code checks Auth No + flag P before OK): auth numbers consumed, policies
  saved, NOT updated with the auth no, NOT posted. Clean up by hand. Each stop ended that tab: 20 rows never ran
  (53 58 63 68 73 78 83 88 93 98, 74 79 84 89 94 99, 82 87 92 97) and that tab's 37 posted rows were never verified/printed.
- Likely cause (not proven: OK's handler not seen): a background tab's dialog animation runs on throttled page timers; now that
  our waits are fast, OK is clicked mid-animation and lost (previously our 1 s+ polls hid this). Fix 0.2.4: click OK again every
  2 s until the dialog is closed (OK assumed to only close it). Unit pass; NOT testable without a real authentication.

## 2026-12-22 (night) — 0.3.0: failed rows are skipped; overlapping prints (both approved by Dabs)
- **Retry then skip.** Only actions that change nothing on the server are retried, 1 try + 2 retries (`tries()` in steps.ts):
  filling the header, filling Car Details (`fillRisk` now safe to repeat: New only if the form is closed, manual-COC toggle
  only if unticked), opening/filling the Authenticate dialog, waiting for the auth result (up to 3 × 60 s), closing the
  result dialog, waiting for the Post banner. NEVER re-clicked: Next, Add to List, Authenticate Submit, Update to List, Post.
  After that, or on any other row failure (validation, wrong page, watchdog), the row is recorded `failed` (note says if a
  policy was saved and needs clean-up) and the run goes on with a fresh header page. 3 failed rows in a row stop the run
  (`Stopped: 3 rows in a row failed…`) so a broken session cannot leave a trail of half-saved policies. Posted rows of a run
  are verified/printed as before. End view adds "Failed rows N".
- **Overlapping prints.** Per tab up to 3 prints in flight: `startPrint` returns once page-hook has sent the POST (form
  fields snapshotted at submit), the next row is searched meanwhile; results are written with load-modify-save
  (`patchResult`) so they and the Stop button never overwrite each other; the phase ends when all have finished. A reload
  marks every `printing` row `failed: interrupted`. A Submit that sent nothing is redone (3 tries); page-hook POSTs a failed
  print (HTML, HTTP error, network, 30 s no reply) up to 3 times; content-side limit 100 s via the service-worker sleep.
- Tests: unit 29 pass. Mocked: 2-policy verify-print-only (1st POST HTML → retried; 2nd print's POST starts before the 1st PDF
  returns; print dialog is closed after Submit), print-download (HTML 3× → `(3 tries)`, 3 POSTs), parallel-print pass.
  Live read-only: `extension.spec` "failing rows are retried, skipped, and 3 in a row stop" (branch ZZ, nothing saved) and
  "interrupted row is skipped" pass; coc-module, background, modal-print pass. `extension.spec` "invalid file is rejected"
  FAILS before and after this change (stale: expects the old 12-character authNo message). Not run: real Post/auth/print.
- Zip packed as 0.3.0.

## 2026-12-22 (night) — 0.3.0 run (5 tabs, 100 rows; CSV coc-extension/testing-results/coc-results-2026-12-22-10-02-48.csv) → 0.3.1
- Result: posted 94, printed 72. Retries worked: many prints at ~36 s = 1st POST got no reply in 30 s, 2nd succeeded.
- **Server overloaded by prints:** 5 tabs × 3 in flight = 15 at once → PDFs 36–92 s, 4 prints failed after 100 s, 3 searches
  hit the 15 s AJAX limit (24, 42, 47: verify error, not printed), searches 3–15 s (was 0.2). Fix: a run shares a budget of
  5 prints at once (5 tabs → 1 each, 2 → 2, 1 → 3); chunks now carry `tabs`. Searches (read-only) retried 3 times.
- **Tab 5 printed nothing:** rows 90 (auth dialog), 95, 100 (Post Code) failed in a row → the 3-in-a-row stop ended the tab
  before its 15 posted rows were printed. Fix: the stop now ends POSTING only; posted rows are still verified/printed, then
  the run ends as an error ("Stopped posting: … the N row(s) after row R were not run").
- **"Please Select Post Code" (95, 100) was a 0.3.0 retry bug:** a retried fillHeader picked the Post Code from the previous
  try's list, then the province AJAX refill blanked it. Fix: clear the list before selecting the province. Test
  `extension.spec` "retried header keeps its Post Code" (agent 99999999 → 3 header tries, nothing saved) fails without the
  fix ("-- Please Select --"), passes with it.
- **Auth result dialog would not close** (50 → 100471502, 90 → 100471549, 99 → 100471548; saved, authenticated, NOT posted:
  clean up by hand). 20+ OK clicks over 45 s did nothing, so a lost click was not the cause. The page's auth code is inline
  on viewRisk (not in its .js files: checked read-only), which cannot be opened without saving a policy. 0.3.1: OK 5 times,
  then the title-bar X; if still open after 45 s, the whole page is saved to Downloads as `auth-dialog-stuck-<polno>.html`
  (inline scripts + dialog state) and the row is skipped. Auth API itself was slow at times (t_auth 28–49 s on 9 rows).
- **Row 80:** Next led to `/iWrite/coc/savePolicy` (not the policy page); no policy number read. Policy **100471541** is the
  one number missing from the run's range: probably row 80's, saved and unposted — check by hand. 0.3.1: a wrong page puts
  the page's first 200 characters in the note, and a failure after Next says a policy may have been saved.
- Tests: unit 29; live read-only extension.spec (skip/stop, interrupted, Post Code); mocked print specs; coc-module,
  background, modal-print: all pass. Zip 0.3.1.

## 2026-12-24 — 0.3.2: hidden tabs no longer freeze or hang (Dabs: "some tabs won't load properly, modals not showing up")
- **Root cause of the stuck dialogs, from the 3 `auth-dialog-stuck-*.html` captures (0.3.1):** the result dialog was frozen mid-fade
  (opacity 0.995 / 0.005) with its overlay already gone. iWrite's dialogs fade with jQuery timers; Chrome cuts a hidden tab's timers to
  ~1/s, and to ~1/min once one page has been hidden for a while (= when the authentication service is slow). Our waits (45 s) then ran out.
  Corrects the 0.3.0/0.3.1 notes: OK was never lost, it had already closed the dialog.
- Fixes:
  1. `waitFor` sends `coc-tick` on every poll; page-hook calls `jQuery.fx.tick()`. NOT `jQuery.fx.off`: the site binds `dialogclose`
     after `close()`, so an instant close would lose the Auth No.
  2. After OK, wait for the overlay to go (immediate), not for the fade. The repeated OK / title-bar X clicks are removed.
  3. Session making after login (up to 25 s) no longer blocks the background's message chain: every iWrite page waited for it before
     showing the extension's button/window. A Run clicked during it still waits for the sessions.
  4. A worker tab whose page never loaded used to hang the run forever. The lead's poll now pings the tabs; after 60 s of silence the
     background opens the header page (or COC Module) there, the row is recorded as failed and the tab goes on. Nothing is re-clicked.
     A row that fails after Post was clicked now says "check in iWrite whether it is posted" (it used to say "not posted").
  5. Tabs are not discarded by the browser's memory saver (`autoDiscardable: false`); a restarted service worker cannot fail a wait.
  6. Header: branch, product and province lookups run together (live, read-only: same lists 5 of 5, ~330 ms).
- Ruled out by measurement: 5 prints in flight (12 s each) do not slow the other tabs (6 connections per host). Print budget unchanged.
- New `e2e/hidden-tabs.spec.ts` + `mock-iwrite.ts` + `hidden-chrome.ts`: whole parallel run with Post, authentication and print against a
  local mock in really hidden tabs (raw CDP: Playwright forces pages visible). iWrite's address is remapped, nothing real is touched;
  only its static jQuery files are fetched. Needs Xvfb. ~6 min. Two of the three tests were run on the old code: both fail there.
- Mock, before → after: hidden-tab authentication 4.6–8.5 s → 2.0 s (= visible tab); with a 65 s service 101.8 s → 66.1 s; button after
  login 15 s → 0.2 s; header 1.14 s → 0.84 s.
- Tests: unit 29; hidden-tabs 3; live read-only extension.spec (3), coc-module; mocked prints, background, modal-print pass. Not run: `upload`
  (saves policies), a real Post/auth/print run, Edge. Check on the next real run: `t_auth` should be equal in all tabs (~4 s).
- **Clean up by hand:** 100471571, 100471573, 100471581 (from the captures: authenticated, not posted).
- Zip packed as 0.3.2.

## 2026-12-25 — 0.4.0: hidden printer for parallel runs + recover (approved by Dabs; design and plan `docs/PLAN_PRINTER.md`)
- Why: 100 rows / 5 tabs took ~11 min. 2026-12-24 12:35 PM batch, from the PDFs' save times: first PDF ~4 min in, last at ~12 min, one PDF every
  3–6 s with 5 tabs printing (the server seems to handle 1–2 at a time). 5 COC numbers in its range have no PDF: …8773, 8776, 8792, 8796, 8856.
- Built: the tabs only post; an offscreen document (no tab, window or taskbar entry) holds COC Module and verifies + prints each posted policy,
  2 at once. A failed print or search takes the next free slot, 5 tries. Own iWrite session (login now makes 5 extra); none spare → each tab
  prints its own rows as before. Dead page → reopened after 60 s, given up after 3 reopenings without a saved print. 1-tab runs unchanged.
- Tests: unit 32. Mock (`hidden-tabs.spec`, really hidden tabs): 8 pass (overlap, ≤ 2 at once, recovery, dead page, Stop, no spare session).
  Live read-only over Cato: `sessions-login.spec` 5 of 5 extra sessions, COC Module works inside the hidden page (search 0.2 s; the job had
  a wrong COC No on purpose, so nothing was printed). Older mocked print specs pass.
- Test fixes: `hidden-chrome.ts` picks our service worker by name (Chromium's built-in extensions have a background.js too); the mock loads
  jQuery before its first page and falls back to the public CDN off the office network.
- Not proven: a real print from the hidden page, whether printing slows posting, the real pace with 2 at once, Edge. All need a real run.
- Zip packed as 0.4.0.
- Next: Dabs approves a small real run (Post + print, 2+ tabs); compare t_auth/t_post with earlier runs and check t_pdf.

## 2026-12-25 (later) — 0.4.0 real timing test: 3 tabs + hidden printer vs 1 tab (Dabs asked for it; Post + print, over Cato)
- `e2e/bench-live.spec.ts` (gated `BENCH_E2E=true`; Chromium, really hidden tabs), 10 rows per run, 5 runs each, alternating.
  Results: `coc-extension/testing-results/bench-2026-12-25/` (gitignored).
- 1 tab: 161.1, 153.6, 176.5, 168.1, 148.0 s → mean **161.5 s**. 3 tabs: 92.5, 80.6, 116.0, 67.3, 46.8 s → mean **80.7 s** (half).
- All 100 posted, verified and printed; every PDF's text holds its own COC number. Policies **100471778–100471877** (SAMPLE TEST n, branch AL).
- First real prints from the hidden page: work. Printing while posting did not visibly slow posting (auth 3.3 vs 3.1 s, post 2.5 vs 2.4 s).
- **Hung prints:** 19 of 100 needed more than one request (36 s = one 30 s timeout, 66 s = two); the others took ~6 s. It happens with 1 tab
  too (11 of 50, vs 8 of 50), and explains most of the spread between the 3-tab runs. Idea, not approved: a shorter timeout (e.g. 15 s).
- Not measured: 5 tabs / 100 rows on 0.4.0, the old version with 3 tabs (so the printer's own share of the gain is unknown), Edge.

## 2026-12-25 (later) — same timing test with 5 tabs (Dabs asked for it; 0.4.0, 10 rows, 5 runs, Post + print)
- 5 tabs: 131.5, 117.0, 104.4, 78.5, 109.4 s → mean **108.2 s** (1 tab 161.5, 3 tabs 80.7). All 50 posted, verified, printed, right PDFs.
  Policies **100471878–100471927**. Ranges of 3 and 5 tabs overlap; 5 runs each cannot prove 3 is faster, but 5 is not faster.
- Posting ends after ~21 s with 5 tabs (~39 s with 3, ~96 s with 1): the rest is waiting for prints. Unanswered print requests: 16 in the 5-tab runs,
  9 in the 3-tab runs, 14 in the 1-tab runs (39 for 150 prints), 30 s lost each.
- **Correction:** the 8–9 min estimate for 100 policies is too low. A print holds one of the 2 slots ~15 s on average → ~12–13 min for 100 at
  this rate, i.e. no better than the ~11 min of 0.3.2. With a 15 s timeout: ~9–10 min. Extrapolated, not measured.
- **Short logins:** 4 of 12 logins that needed 5 extra sessions got fewer (3, 3, 4, 0). With 4 a 5-tab run falls back to per-tab printing; with
  fewer it refuses to start. Cause not looked into. All five 3-tab logins (need 3) were fine.
- Next: Dabs decides on the 15 s timeout, then on looking into the short logins, before a 100-row run.

## 2026-12-25 (later) — 0.4.1: print wait 30 s → 15 s (approved by Dabs)
- `PRINT_REPLY_MS` in `parallel.ts`, used by page-hook (per request) and `startPrint`. Applies to the hidden printer and to per-tab / 1-tab printing;
  the number of tries is unchanged (5 and 3). Mock: an unanswered request is dropped after 15 s and the COC then prints; all 9 print tests pass; unit 32.
- Zip packed as 0.4.1. No real run on it yet.
- Next: Dabs approves a repeat of the 5-tab timing test (50 real policies), compare with the 108.2 s mean of 0.4.0. Short logins still open.

## 2026-12-25 (later) — 0.4.2: why some logins gave too few sessions (Dabs: "why is the 5 tab not working now?")
- **Cause (proven, 5 of 5, read-only):** iWrite's handover link is refused from the moment the server's clock reaches the next minute: link made at
  :06 lived 54 s, at :26 34 s, :41 19 s, :51 9 s, :56 4 s. Corrects "expires between 30 s and 60 s" and "session creation is flaky" (2026-12-22).
  The extension made its sessions one by one after the page had loaded, so a login near the end of a minute got too few. Not new in 0.4: 0.3.x
  has the same rule (a 5-tab run needs 4 extra sessions; the printer's 5th is optional).
- Fix: `src/handover.ts` at document_start on `/iWrite/main`; `makeSessions` asks for all 5 at once. The Run error now names the cause.
- Live, read-only: link opened at :32, :55, :57, :58 → 5 sessions in 0.7–0.8 s each; at :59.7 → 2. 
- Zip packed as 0.4.2.

## 2026-12-25 (later) — 0.4.2 real 5-tab timing test (approved by Dabs; 10 rows, 5 runs, Post + print)
- 74.9, 47.3, 45.8, 85.5, 55.3 s → mean **61.8 s** (0.4.0: 5 tabs 108.2, 3 tabs 80.7, 1 tab 161.5). All 50 posted, verified, printed, right PDFs.
  Policies **100471928–100471977**. Results: `coc-extension/testing-results/bench-2026-12-25-v042/`. No short login in 5.
- Unanswered print requests: 6 (16 in the 0.4.0 5-tab runs), so part of the gain is luck and part is the 15 s wait. Answered prints: under 10 s, so the
  15 s wait cut off no print that would have come in the times seen so far.
- Projection for 100 rows in 5 tabs: ~7–9 min (hang rate of today's 200 prints: ~1 in 4–5). Not measured.
- Next: a 100-row run by Dabs; Edge.

## 2026-12-25 (later) — 0.4.2 real 100-row run, 5 tabs (approved by Dabs; Post + print, over Cato, Chromium)
- **482.6 s = 8 min 3 s** (0.3.2 on 2026-12-24: ~11–12 min). 100 posted, 100 verified, 100 printed, each PDF holds its own COC number, no failed row.
  Policies **100471978–100472077**. Results: `coc-extension/testing-results/bench-100-2026-12-25/`.
- 13 COCs needed a retry (15 s each time); the hidden printer recovered all of them. The rest took ~6 s, also while all 5 tabs were posting.
- Posting ends after ~3.5 min; the other half is the printer catching up at 2 at once. Idea, not approved: 3 at once.

## 2026-12-25 (later) — 0.4.3 / 0.4.4: how many prints at once (Dabs: "try 3, then 4 then 5, find and optimize")
- Method: `e2e/print-pace.spec.ts` (gated `PACE_E2E=true`) reprints today's posted TEST policies through the hidden printer: no new posts. 2 x 40 per setting,
  mirrored order. Raw: `coc-extension/testing-results/print-pace-2026-12-25*.jsonl`.
- Seconds per print at 2 / 3 / 4 / 5 at once: 6.4 / 4.4 / 3.3 / 2.5; median answer ~6 s in every setting; unanswered requests 25 / 25 / 21 / 18 %.
  **Corrects "the server handles 1–2 at a time":** the unanswered requests were the brake, not a queue. Not tried above 5 (15 overloaded it, 0.3.0).
- 0.4.3: `PRINTS_AT_ONCE` 5, 8 tries (with 5 tries, 2 of the 320 reprints were never saved). Real run, 50 rows / 5 tabs, Post + print: **178.8 s**
  (3.6 s per policy; the 100-row run on 0.4.2: 4.8), all 50 right, posting not slowed (auth 3.4 s, post 2.4 s). Policies **100472078–100472127**.
- 0.4.4: hidden printer waits 10 s on tries 1–2, then 20 s (348 of 350 answers came within 10 s); no 3 s pause after a timeout. 4 x 40 reprints: 160 of 160
  saved, 2.55 s per print with 24 % unanswered; with 8–11 unanswered 82–94 s per 40, against 100–103 s before. No Post run on 0.4.4 yet.
- **About 1 print request in 4–5 is never answered, whatever the load:** a server-side fault worth reporting to whoever runs the print service.
