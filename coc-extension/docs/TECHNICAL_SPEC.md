# COC Bulk Poster: Technical Specification

Version 0.2.0 · 2026-12-09 · Status: built; Post step not yet run live; verify + print added (section 13).

## 1. Purpose and scope

A Manifest V3 browser extension (Edge and Chrome) that adds a bulk-upload button to the iWrite COC
"Create New" page. The user uploads an `.xlsx` file. The extension creates one COC policy per row by
driving the same forms a person would use, inside the browser session the user is already logged in to.

**In scope:** Excel parsing and validation, form filling, step sequencing across full-page reloads,
optional Post, results report (CSV).

**Out of scope:** several vehicles per policy, sub-agent, Cancel/Spoil COC, Firefox, any server component,
credential handling (the extension never sees a password).

**Target system** (internal network only): `http://172.16.29.243`, apps `/iInsure` (login) and `/iWrite`
(policies). Struts2 + struts2-jquery, jQuery 1.4.2, jQuery UI dialogs. Every step is a full-page post-back.

## 2. Design constraints (from the project rules)

| Constraint | Consequence in the design |
|---|---|
| Every "Next" saves a real policy | Pre-flight validation blocks the run; unique values required |
| Post is final | Post is off by default, needs a checkbox and a confirm showing the row count |
| The flow is not idempotent | No retries, no auto-resume; stop on the first error |
| Page reloads kill the content script | One step per page load; state in `sessionStorage` |
| Prefer element IDs | All selectors come from `../src/selectors.ts`, shared with the Playwright project |

## 3. Architecture

```
manifest.json
├─ page-hook.js   MAIN world, document_start   counts in-flight XHR; optional confirm() auto-accept
└─ content.js     isolated world, document_idle
     ├─ content.ts   entry: mountModal(); advance()
     ├─ modal.ts     Shadow DOM UI (button, upload, preview, progress, results)
     ├─ excel.ts     parse + validate -> PolicyRow[]
     ├─ state.ts     RunState in sessionStorage; CSV export
     ├─ steps.ts     step machine: advance()
     └─ dom.ts       setValue / selectBy* / waitFor / waitIdle / fillHeader / fillRisk
```

- **Manifest:** `matches` is `http://172.16.29.243/iWrite/*` only. One permission, `downloads`, and a background
  service worker (`background.js`, section 13); no `host_permissions`. `coc-template.xlsx` is a web-accessible resource so the
  modal can link to it.
- **Two worlds.** A content script cannot see the page's XHR, so `page-hook.ts` runs in the page's own world
  and publishes state through attributes on `<html>`: `data-coc-xhr` (in-flight count) and
  `data-coc-auto-confirm` (`"1"` while Post is being clicked). `content.ts` reads them.
- **Build:** esbuild bundles `src/content.ts` and `src/page-hook.ts` as IIFE (classic scripts) to `dist/`,
  and copies the manifest and the template. Selectors and types are imported from `../../src/`; only types
  come from `flows.ts`, so no Playwright code is bundled.

## 4. Data model

### 4.1 Excel input

One sheet named `Policies`. Row 1 is the header; titles are matched case-insensitively, in any order, and
all must be present. One data row = one policy with one vehicle. Blank rows are skipped.

| Group | Columns | Required |
|---|---|---|
| Header | `branch`, `prod`, `paymentPlan` (`E`/`Q`/`O`) | yes |
| Dates | `inception`, `expiry` (Excel dates) | optional |
| Client | `masterClient` | optional |
| Assured | `assuredName1`, `address1`, `address2`, `province` | yes |
| | `assuredName2`, `postal` | optional (blank postal = first option) |
| Contact | `contactType` (`H`/`O`/`M`), `contactNumber`, `email` | optional |
| Agent | `agentBranch`, `agentSearch`, `agentCode` | yes |
| Vehicle | `coverType` (`06`/`07`), `authNo`, `plateNumber`, `manufacturer`, `makeModel`, `engineCapacity` (`L`/`M`/`H`), `bodyType`, `color`, `yearModel`, `seats`, `engineNumber`, `vehicleType`, `chassisNumber`, `mvFileNumber` | yes |
| | `manualCocNo`, `assignee1`, `assignee2` | optional |

**Validation rules** (`excel.ts`, errors reported with the Excel row number):
- Required fields non-empty. Enum fields restricted to the values above.
- `authNo` is exactly 12 characters (site rule). `yearModel` is 4 digits. `seats` is digits.
- `coverType` is left-padded to two digits, because Excel turns `06` into `6`.
- `inception` / `expiry` must be real Excel dates (read as UTC, month converted to 1-12).
- `plateNumber`, `engineNumber`, `chassisNumber`, `mvFileNumber`, `authNo` are unique within the file,
  compared case-insensitively.
- `bodyType` and `vehicleType` are required but not enum-checked: the known code lists are partial and the
  site's dropdown is the source of truth.
- A row with any error is dropped from `rows`. The UI disables Run while `errors` is non-empty.

The reader is `read-excel-file` via its `/web-worker` entry (no Worker is spawned, so a page CSP cannot block
it). It is used instead of the npm `xlsx` package, which is unmaintained there and has known vulnerabilities.

### 4.2 Run state

Stored as JSON in `sessionStorage` under the key `coc-ext-run` (per tab, survives same-tab reloads, gone when
the tab closes, so nothing resumes on another day).

| Field | Meaning |
|---|---|
| `rows` | validated `PolicyRow[]` |
| `i` | zero-based index of the current row |
| `step` | `header`, `header-submitted`, `risk-submitted`, `post-submitted` |
| `post` | whether Post was requested |
| `nextClicks` | Next clicks used on this row (max 2) |
| `polno` | policy number once Next has saved it |
| `results` | `{row, polno, cocNo, status: added/posted/failed, note}[]` |
| `status` | `running`, `done`, `error`, `stopped` |
| `error` | message shown to the user |

## 5. Step machine (`steps.ts`)

`advance()` runs on every page load and does at most one step. It returns at once unless
`status === 'running'`. `*-submitted` means the submit click has been made.

| Step on load | Expected page | Action | Next step |
|---|---|---|---|
| `header` | `/iWrite/coc/createNewCocPolicy` with `#cocHeaderForm` | `fillHeader`, then click `#cocHeaderForm_0` | `header-submitted` |
| `header-submitted` | `/iWrite/coc/viewPolicy*` | If `#list` is not visible, click Next again (max 2 clicks in total). Else read `#policyDetails #polno`, `fillRisk`, click `#add` | `header-submitted` (second click) or `risk-submitted` |
| `risk-submitted` | `/iWrite/coc/viewPolicyDetails?…success=true` | Require exactly 1 row in `#list tbody tr`; record COC no. (cell 7). If Post is off, go to the next row. Else click `#post` | next row or `post-submitted` |
| `post-submitted` | `/iWrite/coc/createNewCocPolicy` | Require `ul.success` containing "Policy was successfully posted"; mark the row `posted` | next row |

**Next row:** increment `i`, reset `polno` and `nextClicks`, set `step = 'header'`. If the page is already the
COC header (after Post), call `advance()` directly; otherwise `location.assign('/iWrite/coc/createNewCocPolicy')`.
After the last row, `status = 'done'`.

Before every step after `header`, validation errors on the page (red banner `ul.validation li`, or inline text
matching `/^Please (enter|select) /`) stop the run.

## 6. Safety invariants

1. **Marker before click.** `submit()` writes the `*-submitted` step to `sessionStorage` before clicking. A
   reload after the click can only land in a `*-submitted` step.
2. **Wrong page means stop.** A `*-submitted` step that finds an unexpected page fails the run with
   "Interrupted: expected … but found …". The step is never repeated.
3. **Stop on the first error.** The failure message includes the row and, if known, the policy number that was
   saved and left unposted. There are no retries and no auto-resume.
4. **Watchdog.** 60 seconds after a submit click, if the run is still `running` (the page never changed),
   the run fails. It dies with the page on success.
5. **Post is gated three times:** the `post` flag in state, the checkbox in the modal (off by default), and a
   confirm showing the row count and "FINAL". Without the checkbox, `#post` is never clicked.
6. **No silent retry of Next.** The only repeat is the documented second Next click, capped at 2 in total.
7. **Stop button.** Sets `status = 'stopped'`. It takes effect at the next page load, not mid-step.

## 7. DOM layer (`dom.ts`)

- `setValue` focuses the field, sets `.value`, dispatches native `input` and `change` events, then blurs. The
  events fire the page's jQuery 1.4.2 and inline `onchange` handlers (for example the province→postal AJAX and
  the engine capacity premium recompute). Setting `.value` bypasses the site's keypress digit filters on
  year and seats; the live run showed premium and `saveRisk` still worked (section 12).
- `selectValue` / `selectLabel` wait up to 10 s for the option to exist (options can arrive by AJAX) before
  selecting and firing `change`. Label matching normalises whitespace.
- Dates: month value is 0-based; the day option matches `^0?<d>$` because the label format is not mapped;
  the year is set as text.
- `waitIdle` sleeps 200 ms, then waits until `data-coc-xhr` is 0. It replaces Playwright's `networkidle`.
  **Only XHR is counted**; `fetch` is not (the site uses jQuery 1.4.2, which uses XHR).
- Agent search: click `#getAgent`, wait for the dialog, wait for its fields (they arrive after the dialog is
  visible), choose branch, choose category `L` (last name; the search box and Submit stay disabled until a
  category is chosen), search, click the result row whose first cell equals `agentCode`, wait for `#agentCode`.
- `validationErrors` collects banner text and leaf elements matching the "Please enter/select" pattern.

## 8. User interface (`modal.ts`)

- Rendered in an open Shadow DOM so the page's jQuery UI CSS cannot break it and vice versa.
- A floating button appears only on the COC header page when no run state exists.
- Views: idle (template link, file input, preview or per-row error table, Post checkbox, Run), progress
  (row N of M, step, policy no., results, Stop), end (done / error / stopped, results, CSV download, Close
  and clear).
- If run state exists, the modal opens by itself on any iWrite page so a reload mid-run shows progress.
- The view is redrawn every 500 ms to follow state changes, skipping redraws when nothing changed (a redraw
  would reset the file input).
- All user and file text is HTML-escaped before it is inserted.
- The CSV neutralises leading `= + - @` so Excel does not run a cell as a formula.

## 9. Security and privacy

- No credentials: the user's existing session is used. The only permission is `downloads` (the background worker saves
  PDFs). The extension makes no network requests of its own except the one print POST the page would send anyway
  (section 13); it otherwise only operates the page.
- The script runs only on `http://172.16.29.243/iWrite/*` (plain HTTP on an internal network, as the site is).
- Uploaded data stays in the tab (`sessionStorage`) and is removed on **Close and clear** or when the tab closes.
  The results CSV is written only when the user clicks download.
- The page-world script exposes only two attributes on `<html>`; the page's own scripts could read or set them.
  This is accepted, because the page is the same trusted internal app.

## 10. Build, test and deploy

| Command (in `coc-extension/`) | Result |
|---|---|
| `npm run build` | `dist/` (load unpacked) |
| `npm run typecheck` | `tsc --noEmit` over src, tests, scripts, e2e |
| `npm test` | 7 unit tests for `excel.ts`, including an xlsx round trip with a real date |
| `npm run template` / `npm run sample` | regenerate `template/coc-template.xlsx` / a fresh sample with unique values |
| `npm run pack` | `coc-extension.zip` of `dist/` |
| `npm run e2e` | Playwright, headless Chromium with the extension loaded; Post off; saves 2 real policies |
| `EXT_POST=true npm run e2e` | **posts** 2 policies; only with the developer's go-ahead for that run |

The e2e config uses `retries: 0`, one worker, and reads credentials from `../.env`. Because the iInsure menu
click does nothing in a persistent Chromium context (extensions need one; cause unknown), the e2e logs in
with a normal browser and copies the session cookies into the extension's browser.

**Deployment:** manual (Developer mode, Load unpacked, `dist`) or IT force-install through the
`ExtensionInstallForcelist` policy, which needs a signed `.crx` and an update manifest hosted internally. Keep
the signing key, because the extension ID derives from it.

## 11. Dependencies

Runtime (bundled): `read-excel-file`. Dev: `typescript`, `esbuild`, `tsx`, `write-excel-file`,
`@types/chrome`, `@types/node`; e2e uses the root `@playwright/test` and `dotenv`.

## 12. Verification status and known limits

**Verified live** (headless Chromium, 2026-12-03): invalid file blocked with Run disabled; a faked
`header-submitted` state after reload shows "Interrupted" and re-runs nothing; a 2-row upload with Post off
finished with both policies saved (100470981, 100470982). The Excel reader works inside a real content script.

**Not verified:**
- The Post step through the extension (the Playwright flow's Post worked once; the extension's has not run).
- Real Edge or real Chrome (only headless Chromium).
- Rows with `inception` / `expiry` dates, `manualCocNo`, `masterClient`, blank `postal`.
- Whether IT allows a force-installed internal extension.
- Whether the Post confirm is a native `confirm()`; the earlier live Post saw no dialog, so the
  auto-accept in `page-hook.ts` is a safety net only.

**Known limits:**
- One vehicle per policy; `.xlsx` only; the sheet must be named `Policies`.
- Stop takes effect between steps; a step in flight completes first.
- State is per tab. Two tabs running at once is not supported.
- If a run fails after Next, a saved, unposted policy is left on the system and must be cleaned up by hand;
  the error message gives the policy number.
- Numeric cells over 15 digits lose precision inside Excel; users must format such values as text.
- Selectors depend on the current iWrite markup; a site change shows up as "Element not found" and stops the run.

## 13. Verify + print (added 2026-12-09; plan `docs/PLAN_VERIFY_PRINT.md`)

**Flow.** `nextRow()` after the last row: if Post and print are on and at least one row is `posted`, it sets
`step = 'coc-module'`, `v = 0`, creates `printFolder` (2+ rows only) and navigates to `/iWrite/generateCsv`. That page is
AJAX-only, so `verifyPhase()` (steps.ts) loops over `results` on one page load, with no reload between rows. For each posted row:
`coc-search` (verify.ts `verifyRow`: `WA` if the row has an authNo else `WO`; other filter and one 2 s retry before
`not found`; only `verified` rows are printed) then `coc-print`. Rows not posted: `verify = 'skipped – not posted'`.

**State.** `Step` adds `coc-module | coc-search | coc-print`. `RunState` adds `print {enabled, letterhead, blankDates}`,
`printFolder`, `v`. `Result` adds `verify`, `print` (`printing | saved | failed: … | skipped`), `file`. CSV has the three columns.
`fail()` in the `coc-*` steps does not append a result for "row N+1".

**Safety.** `print = 'printing'` is saved **before** Submit; a reload finding it marks the row `failed: interrupted` and never prints
it again. Search is read-only, so a reload resumes at `v`. A print failure marks the row and the run continues (a print changed
nothing visible in COC Module, discovery 2026-12-09). The 60 s watchdog is not used here (the page does not reload). Stop is checked
every row. An unexpected path stops the run. `content.ts` does nothing on `/iWrite/printCoc`.

**Since 0.3.0:** a tab keeps up to 3 prints in flight (the next row is searched once the previous POST is out); page-hook
POSTs a failed print up to 3 times (15 s each since 0.4.1); a failed posting row is recorded and skipped (3 in a row stop the run).

**Print path (Approach B).** The print POST returns the PDF only to that request: a GET of the tab URL returns Chrome's PDF-viewer
HTML (Approach A failed 2026-12-09). So: content script sets `<html data-coc-print-arm="<per-print token>">` (echoed in the reply; replies with another token are ignored), clicks the dialog's Submit (with
`data-coc-auto-confirm` set and cleared around the click); `page-hook.ts` (MAIN world) replaces the submit of `#printCocForm`
with one `fetch` POST of the same fields, requires HTTP 200 and a `%PDF` body, and posts a `data:application/pdf` URL back with
`window.postMessage`. The content script sends `{type:'print-save', url, folder?, fileName}` to `background.ts`, which calls
`chrome.downloads.download({filename: 'folder/fileName', saveAs: false, conflictAction: 'uniquify'})` and polls until complete.
Without the arm (a user's own print) the page behaves as before. File name `COC_<cocNo>_<branch>-<prod>-<polno>.pdf`; folder
`BulkPrinting_MMDDYYYY-hhmmAM|PM` (local time, 12-hour). Paths are relative to the Downloads folder.

**Verified:** live search (WA 1 row, WO none), dialog open/cancel, one real print through the page returning a valid PDF
(66 KB), mocked end-to-end runs for 1 and 2 policies observing the real file names and the real `BulkPrinting_…` subfolder
(Chromium with its download folder pointed at a scratch directory), 17 unit tests.

**Not verified:** the real 2-policy batch print through the extension (a real print was denied by the permission classifier in
this session; the mocked variant passes); Edge; Chrome with a user-set "Ask where to save" (should be bypassed by
`saveAs:false`); policies with several vehicles (out of scope); MV3 worker eviction during very long runs (each save is one
message, so the worker is woken by it).

## 14. Hidden printer (0.4.0; design and plan: `docs/PLAN_PRINTER.md` at the repo root)
Only for runs with 2+ tabs, Post and Verify-and-print on, and a spare iWrite session (else each tab prints its own rows, section 13).

- **Page:** `background.ts` opens `printer.html` as an offscreen document (permission `offscreen`): no tab, window or taskbar entry. It holds a
  sandboxed iframe on `/iWrite/generateCsv`. Content scripts run with `all_frames`; `content.ts` runs `printerLoop()` only in that iframe and
  does nothing in any other frame. Two session rules on tab id -1 give the iframe its own `JSESSIONID`; the worker's own requests are excluded.
- **Queue:** `ParRun.printer.jobs` in `storage.session`, changed only by the background's serialized handlers (`takePrint`, `endPrint`, `requeue`
  in `parallel.ts`). Failed jobs come first, then the lowest row number. Five at once (`PRINTS_AT_ONCE`), one POST per turn (10 s on the first two, then 20 s), 8 turns.
- **End of run:** `settle()` waits for the printer. No message from it for 60 s: opened again; 3 times without a saved print: given up, the
  remaining rows are `failed: …`. Stop: prints already sent finish, no new ones start.
