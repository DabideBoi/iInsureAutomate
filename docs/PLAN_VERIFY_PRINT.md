# Feature Plan — Verify + Print COC after a run (COC Bulk Poster extension)

Repo: `DabideBoi/iInsureAutomate` → `coc-extension/` (read at commit `2a5b995`)
Plan: Dabs + Claude • 2026-12-09 • **Supersedes the earlier COC_VERIFY_PLAN draft** (that
draft assumed a side panel and a background worker; the real extension has neither).

> **For the coding agent:** read `CLAUDE.md`, `docs/PROGRESS.md`,
> `coc-extension/docs/TECHNICAL_SPEC.md` first. Copy this file to `docs/PLAN_VERIFY_PRINT.md`
> and add a pointer in `CLAUDE.md`. Follow it phase by phase. Do not deviate: if a step cannot
> be done as written, stop, explain, propose a revision, and wait for Dabs's approval. Log
> each phase in `docs/PROGRESS.md` and each selector in `docs/SELECTORS_LOG.md`. All
> project rules in `CLAUDE.md` still apply (Post is final, no retries of saving steps, etc.).

---

## 1. Goal

After a run has **posted** policies, the extension continues automatically, in the same tab:

1. goes to **COC Module** (`/iWrite/generateCsv`),
2. for each posted policy: Field = **Policy Number**, Filtered by = **W/ AUTHENTICATION**
   if that Excel row has an `authNo`, else **W/O AUTHENTICATION**, then Submit,
3. checks the result row (verify),
4. ticks that row → **Print COC** → in the **Notice Print Option** dialog sets the
   **Letterhead** and **Leave Inception/Expiry blank** options **that the user chose in the
   modal before the run** → Submit → confirm,
5. the print opens in a **new tab**: the extension **downloads** the COC file and
   **closes the tab**,
6. in a batch, every file goes into **one subfolder** of the user's Downloads folder:
   `BulkPrinting_MMDDYYYY-hhmmAM` (e.g. `BulkPrinting_12092026-0342PM`).

Never click **Cancel COC** (`#cancelCOC`), **Spoil COC** (`#spoilCOC`) or
**Upload Authentication File** (`#iwr009_2_l`).

---

## 2. Current code — what exists (do not rewrite it)

| File | Role | Relevant for this feature |
|---|---|---|
| `manifest.json` | MV3, matches `http://172.16.29.243/iWrite/*`; no permissions, no background | needs `downloads` + a background service worker |
| `src/page-hook.ts` | MAIN world: XHR count on `<html data-coc-xhr>`; `window.confirm` returns `true` while `<html data-coc-auto-confirm="1">` | **reuse** for the print confirm |
| `src/content.ts` | `mountModal(); advance()` | unchanged (content script already runs on `/iWrite/generateCsv`) |
| `src/state.ts` | `RunState` in `sessionStorage` (`coc-ext-run`), `Step`, `Result`, `toCsv` | extend |
| `src/steps.ts` | step machine; marker-before-click (`submit()`), `watchdog()`, `nextRow()` sets `status='done'` after the last row | add the verify/print phase **before** `done` |
| `src/dom.ts` | `setValue`, `selectValue`, `waitFor`, `waitIdle`, `visible`, `must` | reuse |
| `src/modal.ts` | Shadow DOM modal: idle (upload + "Also Post" checkbox), progress, end view, CSV | add print options + verify/print progress |
| `../../src/selectors.ts` | shared selectors (`LOGIN, MENU, HEADER, DETAILS, COMMON`) | add `COC_MODULE` |
| `build.mjs` | esbuild IIFE for `content.ts`, `page-hook.ts` | add `background.ts` |

Keep the safety invariants in TECHNICAL_SPEC §6 (marker before click, wrong page = stop,
no silent retries, Stop button).

---

## 3. Target page — COC Module (mapped live 2026-12-09)

URL `/iWrite/generateCsv` (menu: `a[href="/iWrite/generateCsv"]`). Search form `#frmObject`
→ `POST /iWrite/searchCoc` by **AJAX** (struts2-jquery). **The page does not reload.**

### 3.1 Search

| Key | Selector | Values / notes |
|---|---|---|
| field | `#fieldToSearch` | `-1`, **`polno`** Policy Number, `assuredName`, `plateNumber` |
| filter | `#fieldFilter` | `-1`, **`WO`** W/O AUTHENTICATION, **`WA`** W/ AUTHENTICATION |
| value | `#searchValue` | **disabled until field and filter are both set** |
| submit | `#iwr009_1_l` | disabled until field + filter are set |
| results | `#cocListResult` | AJAX target |
| filter used | `#frmItems_buttontag` | hidden, holds `WA`/`WO` of the last search |
| loading | `#loadingIndicator`, `#overlay` | |

Order: `selectValue(field,'polno')` → `selectValue(filter, WA|WO)` →
`waitFor(!#searchValue.disabled)` → `setValue(value, polno)` → click submit →
`waitIdle()` (page-hook XHR count) → wait until `#frmItems_buttontag` = filter used.
Value = **policy number digits only** (`100470960`), not `AL-PTP-100470960`.

### 3.2 Result grid `#cocListResult table#list`

`0` checkbox `input.policyClassId[name=objectId]` • `1` Branch • `2` Product • `3` Policy No •
`4` Loc • `5` Risk • `6` COC No • `7` Auth No • `8` Plate No • `9` Assured • `10` Engine No •
`11` TrnType • `12` Seqno • `13` UwYear

- Not found: one `tr.nodata` row, "Nothing found to display."; `.pagebanner` "No items found."
- Live check (policy 100470960, Auth No 712315912311): `WA` → 1 row; `WO` → `nodata`.

### 3.3 Print COC (mapped live; dialog opened and cancelled, nothing printed)

1. Untick any ticked row (`Select All` checkbox has id `selector`). Tick **only** the
   policy's row checkbox with a native `.click()`; its handler fills hidden
   `#policyNumberId` = `branch@@@prod@@@polno@@@loc@@@risk@@@seq@@@cocNo`.
2. Click `#printCocId` → jQuery UI dialog `#printNoticeDialog`, title **"Notice Print Option"**.
3. Set:

| Dialog label | Selector | Values |
|---|---|---|
| Print COC | `#letterheadValidation` | `N` w/o Letter Head, `Y` w/ Letter Head |
| Do you want to leave the Inception and Expiry dates as blank for the COC-LTO copy? | `#dateValidation` | `N` No, `Y` Yes |

4. Set `<html data-coc-auto-confirm="1">`, click the dialog's **Submit**
   (`#printNoticeDialog` → closest `.ui-dialog` → `button` with text `Submit`).
5. Page function `printNoticeSubmit()` calls native
   `confirm("Are you sure you want to print this based on the selected option/s?")`
   (page-hook answers `true`), fills hidden form **`#printCocForm`** and submits it:
   `POST /iWrite/printCoc`, **`target="_blank"`** (new tab). Fields: `pbranchCode, pprodcode,
   ppolno, plocation, priskno, pseqno, pcocNumber, pblankInception (= #dateValidation),
   pwithLetterhead (= #letterheadValidation), pobjectId` (ticked `objectId` values + `%%%`).
6. Immediately clear `data-coc-auto-confirm` (this page does not reload, so it would stay on).

**One policy per print** (the page reads `#policyNumberId` from the last ticked row).

---

## 4. User experience

### 4.1 Idle view (before Run) — new "After posting" section

Shown only when **Also Post** is ticked (verify/print needs posted policies):

- ☑ **Verify and print COC after posting** (default ON when Post is ON)
- **Print COC:** `w/o Letter Head` (default) | `w/ Letter Head`
- **Leave Inception and Expiry dates blank (COC-LTO copy):** `No` (default) | `Yes`
- Hint text: "Files are saved to your Downloads folder. A batch goes into
  `BulkPrinting_<date-time>`."

The choices are stored in `RunState` when Run is clicked and used for every row. They are
**not** asked again during the run (the iWrite dialog is filled automatically).

### 4.2 Progress view

- Second stage title: **"Verifying and printing: k of n"** with a progress bar.
- Per row: `Searching (W/ Auth)` → `Verified` → `Printing…` → `Saved: <file name>`.
- On the iWrite page, briefly highlight the field being set, the found row, the ticked
  checkbox and the dialog options (same style as the existing flow, if it has one; if not,
  a 2 px outline for ~400 ms is enough).
- Keep the existing **Stop after this step** button.

### 4.3 End view

Results table gets columns: **Verify**, **Print**, **File**. Summary line, e.g.
`Posted 20 • Verified 19 • Printed 19 • Not found 1`. CSV gets the same columns.

---

## 5. Verify logic (per posted row)

Rows not posted are skipped (`verify = 'skipped – not posted'`).

1. `filter = row.risk.authNo ? 'WA' : 'WO'` (authNo is required by the current Excel
   validation, so today this is always `WA`; keep the `WO` branch for when that rule changes).
2. Search (3.1). Match rows with Branch, Product and Policy No equal to the row's values.

| Case | `verify` value | Print? |
|---|---|---|
| Found; WA: Auth No cell = Excel `authNo` / WO: Auth No cell empty; COC No = captured COC No | `verified` | yes |
| Found, but Auth No or COC No differs | `mismatch: <details>` | no |
| Not found with expected filter → one search with the other filter finds it | `found under W/O Auth` / `found under W/ Auth` | no |
| Not found with either filter (after one 2 s retry — search is read-only) | `not found` | no |
| Timeout / error | `error: <message>` | no |

Only `verified` rows are printed. Mismatches are reported, never printed automatically.

---

## 6. Print → download → close tab

### 6.1 New pieces

- `src/background.ts` (service worker), built by `build.mjs`; manifest:
  `"background": { "service_worker": "background.js" }`,
  `"permissions": ["downloads", "tabs"]`,
  `"host_permissions": ["http://172.16.29.243/*"]`.
- Message from content script → background before each print:
  `{ type: 'print-expect', folder, fileName }`; background answers
  `{ type: 'print-saved', downloadId, fileName } | { type: 'print-failed', reason }`.

### 6.2 Folder and file name

- Batch = a run with **2 or more** rows. Folder created once when the verify/print phase
  starts and stored in `RunState.printFolder`:
  `BulkPrinting_${MM}${DD}${YYYY}-${hh}${mm}${AM|PM}` (local time, 12-hour, zero-padded),
  e.g. `BulkPrinting_12092026-0342PM`.
- Single-row run: no subfolder (Downloads root).
- File name: `COC_<cocNo>_<branch>-<prod>-<polno>.<ext>` (ext from the response, see 6.3).
- `chrome.downloads.download({ ..., filename: `${folder}/${fileName}`, saveAs: false,
  conflictAction: 'uniquify' })`. Paths are relative to the Downloads folder; Chrome
  creates the subfolder.

### 6.3 Step 0 of this phase — discovery (needs ONE approved real print)

What `/iWrite/printCoc` returns is not known yet. With Dabs's approval, print one COC of an
already-posted test policy by hand (or by the extension up to the dialog) and record in
`PROGRESS.md`:

- Content-Type and `Content-Disposition` of the response (DevTools → Network),
- does the new tab show a PDF viewer, an HTML page, or start a download by itself,
- does the tab call `window.print()` automatically,
- was the tab opened, or blocked by the popup blocker (the submit is triggered by script),
- can the same COC be printed again; does printing change anything in COC Module.

### 6.4 Implementation — as Dabs described (Approach A)

Let the page open the new tab, then:

1. Background listens to `chrome.tabs.onCreated` for a tab whose `openerTabId` is the iWrite
   tab, while a `print-expect` is pending (timeout 30 s).
2. Depending on discovery:
   - **Response is an attachment** (Chrome downloads it by itself): use
     `chrome.downloads.onDeterminingFilename` to put it into `folder/fileName`; close the
     opened tab if it is still open.
   - **Inline PDF / document in the tab**: wait for `tabs.onUpdated` `status: 'complete'`,
     then get the bytes and save with `chrome.downloads.download` (the tab URL is a POST
     result, so a plain GET of the URL may not work: test it). Then `chrome.tabs.remove`.
3. Wait for `chrome.downloads.onChanged` → `state: 'complete'` before reporting
   `print-saved`. Then the content script moves to the next row.

### 6.5 If Approach A does not work — STOP and propose (do not build without approval)

If the tab is blocked, auto-opens a print dialog, or its content cannot be saved, propose
**Approach B** to Dabs: in the MAIN world, catch `#printCocForm` submission (patch
`HTMLFormElement.prototype.submit` for that form only), send the same fields with
`fetch('/iWrite/printCoc', { method: 'POST', body, credentials: 'include' })`, pass the bytes
(base64) to the background, download into the folder, and optionally open the file in a
tab for a few seconds so users still "see" the print. This sends exactly one request per
COC, same as the page.

### 6.6 Rules for printing

- Never retry a print automatically. A failure marks the row `print: failed: <reason>` and
  the run continues with the next row (printing does not change policy data the way Post
  does; confirm this in discovery — if printing turns out to change data, stop the run on
  print failure instead and report).
- Never print a row twice in one run: write `printing` to the row result **before** clicking
  Submit (same marker-before-click rule as `submit()`).
- Saving prompts: `saveAs: false` must be used so Chrome does not ask for a location per file.

---

## 7. State and step machine changes

`state.ts`:

```ts
export type Step = 'header' | 'header-submitted' | 'risk-submitted' | 'post-submitted'
  | 'coc-module' | 'coc-search' | 'coc-print';

interface PrintOptions { enabled: boolean; letterhead: 'N' | 'Y'; blankDates: 'N' | 'Y' }

interface Result {
  // existing fields …
  verify?: string;                // 'verified' | 'mismatch: …' | 'not found' | …
  print?: 'printing' | 'saved' | `failed: ${string}` | 'skipped';
  file?: string;                  // folder/fileName as saved
}

interface RunState {
  // existing fields …
  print: PrintOptions;
  printFolder?: string;
  v: number;                      // index into results being verified/printed
}
```

`steps.ts`:

- In `nextRow()`: when `s.i >= s.rows.length`, if `s.post && s.print.enabled` and at least
  one result is `posted` → set `step = 'coc-module'`, `v = 0`, create `printFolder` (batch
  only), save, `location.assign('/iWrite/generateCsv')`. Else `status = 'done'` (as today).
- `coc-module` / `coc-search` / `coc-print` run **on the same page** in a loop over
  `results` (no reload between rows). On a reload (user refreshed), resume at `v`; a row
  whose `print === 'printing'` is marked `failed: interrupted` and **not** re-printed.
- Wrong page in these steps → existing `wrongPage` failure behaviour.
- After the last result → `status = 'done'`.
- `toCsv()`: add `verify`, `print`, `file` columns.

`page-hook.ts`: no change needed (the `data-coc-auto-confirm` flag already exists).
The content script must set it right before the dialog Submit and clear it right after.

---

## 8. Phases

| # | Work | Check |
|---|---|---|
| 0 | Read the code + this plan; note anything that differs in PROGRESS.md | Report differences; wait if any |
| 1 | Add `COC_MODULE` selectors to `src/selectors.ts`; log in SELECTORS_LOG.md | `npm run typecheck` (repo root + extension) |
| 2 | `dom.ts`: `searchCoc(polno, filter)`, `parseCocGrid()`, `openPrintDialog(row)`, `setPrintOptions()`, `submitPrintDialog()` | e2e on live `/iWrite/generateCsv`: 100470960 + `WA` → 1 row, `WO` → nodata; open the dialog, set options, **Cancel** (no print) |
| 3 | `state.ts` + `steps.ts` changes (section 7); verify logic (section 5) | Unit tests for verify outcomes with mocked grids (all 5 cases); unit test for folder name (AM/PM, padding, midnight = 12AM, noon = 12PM) |
| 4 | Modal: print options (4.1), progress (4.2), end view + CSV (4.3) | e2e: options visible only with Post ticked; values stored in RunState |
| 5 | **Discovery print (6.3)** — only with Dabs's approval, on an already-posted test policy | Findings in PROGRESS.md; choose A (6.4) or propose B (6.5) |
| 6 | `background.ts`, manifest permissions, build; print → download → close tab | One approved real print → file in `Downloads/BulkPrinting_…/`, tab closed |
| 7 | Add a **"Verify & print only"** test entry (debug/e2e only, not in the user UI) that runs the phase for given policy numbers, so testing does not need new Posts | e2e with 2 existing posted policies → both files in one folder |
| 8 | Update `TECHNICAL_SPEC.md` (architecture now has a background worker + permissions), README (users: where files go; Chrome "Ask where to save" is bypassed), PROGRESS.md | — |

**Testing rules:** do not post new policies for this feature unless Dabs approves the run.
Do not print until Dabs approves; until then test up to the dialog and click **Cancel**.
Already-posted policies that can be used: `100470960` (has Auth No), `100470980`.

---

## 9. Decisions (confirmed by Dabs, 2026-12-09)

1. Folder name format: `BulkPrinting_MMDDYYYY-hhmmAM|PM`, e.g. `BulkPrinting_12092026-0342PM`.
2. Batch = a run with 2 or more rows → one subfolder. A 1-row run saves to the Downloads root.
3. File name: `COC_<cocNo>_<branch>-<prod>-<polno>.pdf` (use the real extension if the
   response is not a PDF).
4. Mismatch / found-under-other-filter / not-found rows: report only, never print automatically.

## 10. Out of scope

Cancel COC, Spoil COC, Upload Authentication File, searching by Assured/Plate, printing
several policies in one print job, choosing an absolute save folder (Chrome only allows
paths under Downloads).
