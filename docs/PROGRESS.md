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

## Next step
1. Developer decides on a live Post run through the extension (`EXT_POST=true npm run e2e -- --grep upload`); fix whatever it shows.
2. Try one row with inception/expiry dates; load `coc-extension/dist` in Edge by hand; ask IT about force-install.
