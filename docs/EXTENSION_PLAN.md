# COC bulk-posting browser extension — plan

## Context
The Playwright flow in `/media/Secondary/Project/iInsureAutomate` (`src/flows.ts`, `src/selectors.ts`) passes a live dry run, but it needs Node, a `.env` with credentials and a terminal. The real users will be non-technical. This plan adds a Manifest V3 Edge/Chrome extension in a new subdirectory, `coc-extension/`. It adds a button to the iWrite COC page. The button opens a modal where the user uploads an Excel file. The extension then posts one COC policy per row, running inside the browser the user is already logged in to (no credentials to store). The existing Playwright project stays untouched and keeps working as the reference and as the test harness.

Decisions already made: folder `coc-extension/`; one Excel row = one policy + one vehicle; Post included, behind an explicit confirmation; Edge + Chrome only.

This is a change to `docs/PLAN.md` scope, so approving this plan is the approval CLAUDE.md requires.

## Design

**Layout**
```
coc-extension/
├─ manifest.json            MV3; host + content_scripts match: http://172.16.29.243/iWrite/*
├─ package.json, tsconfig.json, build.mjs (esbuild → dist/)
├─ src/
│  ├─ page-hook.ts          MAIN world: counts in-flight XHR; auto-accepts window.confirm only when flag set
│  ├─ content.ts            entry: detect page, inject button, resume step machine from state
│  ├─ modal.ts              Shadow DOM modal: file input, preview table, errors, progress, confirm-to-post
│  ├─ excel.ts              parse + validate → PolicyRow[] (pure; unit-tested)
│  ├─ dom.ts                setValue (+ native 'input'/'change' events), waitFor, waitIdle, clickAndGo
│  ├─ state.ts              queue/step/results in window.sessionStorage
│  └─ steps.ts              step machine (port of flows.ts)
├─ template/coc-template.xlsx   Policies sheet + Lists sheet (codes: cover type, engine, body, vehicle type, payment plan)
├─ tests/                   node:test for excel.ts; Playwright spec for the live dry run
└─ README.md                user guide (install, fill template, run, what to do after an error)
```

**Reuse, not copy:** `coc-extension/src` imports `../../src/selectors` (esbuild bundles it) and `import type { HeaderInput, RiskInput }` from `../../src/flows` (types only, so no Playwright code is bundled). Selectors then live in one place. The `<unique>` token logic is dropped: users supply real data.

**Step machine (the hard part: iWrite does a full post-back at every step)**
State lives in `sessionStorage` (survives same-tab page loads, gone when the tab closes, so no accidental auto-resume across days): `{rows, i, step, postEnabled, results[], status}`. Each page load, `content.ts` reads state and does exactly one step:

| Page (pathname) | Step | Action |
|---|---|---|
| `/iWrite/coc/createNewCocPolicy` | `header` | `fillHeader` for row i → click `#cocHeaderForm_0` |
| `/iWrite/coc/viewPolicy` | `details` | if `#list` not visible click Next again (max 2); read `#policyDetails #polno`; `addRisk` → click `#add` |
| `/iWrite/coc/viewPolicyDetails…success=true` | `verify` | assert 1 grid row; record polno/COC no. If Post on: click `#post`; else mark row "added, not posted" |
| `/iWrite/coc/createNewCocPolicy` + `ul.success` "successfully posted" | `posted` | record result, i++, then header step for the next row |

For non-Post runs, the extension navigates to a fresh COC header via the existing menu link (`MENU.iWriteCoc`) between rows.

**Safety rules (Post is final, flow is not idempotent)**
- Write `step = "<name>-submitted"` to state BEFORE every submit click. On load, if the marker says "submitted" but the page is not the expected next page → status `error` ("interrupted at row N, policy <polno> may exist"), never re-run the step.
- Stop on first error; show row number, message, and the policy number left unposted. No retries, no auto-resume.
- Post checkbox is off by default. Turning it on shows "Post N policies? This cannot be undone." with the row count before the run starts.
- Pre-flight validation in `excel.ts` blocks the run: required fields, `authNo` exactly 12 chars, enum values (`coverType` 06/07, `engineCapacity` L/M/H, `paymentPlan` E/Q/O, `contactType` H/O/M), dates valid, and duplicates within the file for plate / engine / chassis / MV file / auth no.
- Results (row, polno, COC no., status/error) can be downloaded as CSV from the modal.

**Setting values:** `dom.ts#setValue` sets `.value` then dispatches native `input` and `change` events so jQuery 1.4.2 and inline `onchange` handlers (province → postal AJAX, engine capacity premium recompute) fire. `page-hook.ts` (MAIN world, because content scripts can't see page XHR) tracks in-flight XHR so `waitIdle()` replaces Playwright's `networkidle`. `waitFor(predicate)` replaces `expect(...).not.toHaveCount(1)` for the postal list and the agent result rows.

**Excel library:** `read-excel-file` (browser, `.xlsx` only) instead of the npm `xlsx` package, which is unmaintained there and has known vulnerabilities. Template is generated once by a dev script and checked in.

## Phases (each ends with a `docs/PROGRESS.md` entry and `docs/SELECTORS_LOG.md` updates; PLAN copy at `docs/EXTENSION_PLAN.md`)
0. **Docs:** save this plan as `docs/EXTENSION_PLAN.md`, add a pointer in `CLAUDE.md`, add a PROGRESS entry.
1. **Scaffold** `coc-extension/`: package.json, tsconfig, esbuild build, manifest, `.gitignore`. Verify: `npm run typecheck`, `npm run build`, load `dist/` unpacked in Edge/Chrome, extension appears.
2. **Excel:** template + `excel.ts` parse/validate + node:test cases (good row, bad authNo, bad enum, duplicate plate, blank optional fields).
3. **DOM layer:** `dom.ts`, `page-hook.ts`. Verify on the live header page (no Next): fill one header from a row, compare to the Playwright result.
4. **UI:** button on the COC header page + Shadow DOM modal (upload, preview with per-row errors, Run/Cancel, progress, results CSV).
5. **Step machine without Post:** header → details → risk, one row, then 3 rows. Verify live with the Post checkbox off. Each run saves real policies.
6. **Post:** `#post`, confirm handling, posted-banner check. Needs the developer's explicit go-ahead for each live Post run (CLAUDE.md rule). Expect the unverified banner/redirect assumptions to need fixing.
7. **Packaging/deploy:** `npm run pack` → zip; user README; document the IT route (Edge/Chrome force-install policy with a self-hosted `.crx` + update manifest) and the manual fallback (developer mode, load unpacked).

## Verification
- `cd coc-extension && npm run typecheck && npm run build && npm test` (excel unit tests).
- Playwright spec in `coc-extension/tests/` launches Chromium with `launchPersistentContext` and `--load-extension=dist`, logs in (reusing `login()` from `../../src/flows`), generates a 1-row xlsx with unique data, uploads it through the modal, and asserts the results table shows a polno. Post off by default.
- Manual: 3-row file in Edge and in Chrome; deliberately bad row (11-char auth no) to confirm the stop-and-report path; close the tab mid-run and reopen to confirm "interrupted" with no re-submit.
- Existing `npm run typecheck` at repo root must stay green.

## Known risks / not verified
- Post confirm is assumed to be a native `confirm()` (from the old plan's `page.once('dialog')`); if it is a jQuery UI dialog, `page-hook.ts` must click it instead.
- Programmatic `.value` set bypasses the keypress digit filters on year/seats; confirm live that validation and premium behave the same.
- Direct navigation to `/iWrite/coc/createNewCocPolicy` with an existing session is assumed to work (the original `goto` failed only without the iInsure→iWrite handoff).
- `sessionStorage` is per-tab and per-origin; if iWrite ever opens steps in a new window the state is lost (fails safe: "interrupted").
- Force-install needs IT: unconfirmed that they allow an internal extension.
- Out of scope: multi-vehicle policies, sub-agent, Print COC, Firefox.
- Leftover test policies from earlier dev runs (100470963, 100470965, 100470966) are still unposted on the system.
