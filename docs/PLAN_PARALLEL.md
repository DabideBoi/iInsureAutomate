# Parallel mode (up to 5 tabs) — plan

Approved by Dabs 2026-12-18 after the read-only probes and the 2-tab save-only test (PROGRESS.md, 2026-12-18).

> **Status 2026-12-22: phases 1–2 built, but NOT safe on one login.** Tabs sharing one iWrite session cross over
> (a tab's Next lands on another tab's policy: Post-off test 2026-12-18 and Dabs's Post-on run 2026-12-22, PROGRESS.md).
> Per-tab iWrite sessions (phase 5) are a prerequisite before any further parallel use. Phases 6–7 added 2026-12-22.
> **Update 2026-12-22 (later): phases 5–7 built.** One iWrite session per worker tab (made at login from the handover link,
> pinned per tab with declarativeNetRequest); Post-off tests pass in the forced crossover order. See PROGRESS.md.

## Goal
One Run posts the Excel rows in up to 5 tabs at once, on the same iWrite login. 1 tab (default) behaves exactly as before.

## Design
- **Lead tab** = the tab where the user clicks Run. It is also worker #1.
- Modal: a **Tabs** number field (1–5, default 1), shown when the file has 2+ valid rows. Effective tabs = min(field, rows).
- Rows are split **round-robin** (row 1 → tab 1, row 2 → tab 2, …). Each tab runs the existing engine (`steps.ts`)
  on its chunk with its own `sessionStorage` run state. Results keep the **original Excel row number** (`RunState.rowNos`).
- **Background worker** coordinates: creates the extra tabs (`chrome.tabs.create`, no `tabs` permission needed),
  hands each tab its chunk, collects progress, merges at the end. Its state lives in `chrome.storage.session`
  (MV3 worker may be killed between messages) → manifest gets the `storage` permission (no install warning).
  Handlers are serialized (one promise chain) so 5 tabs updating at once cannot lose writes.
- Workers never run verify/print. When **all** tabs have ended, the background merges:
  - all `done` + Post + Verify-and-print enabled + ≥1 posted → merged state at step `coc-module` (one `BulkPrinting_…`
    folder if 2+ rows); the lead tab runs the existing verify/print phase once over all results.
  - otherwise → merged end state (`done` / `error` / `stopped`, errors joined as `Tab k: …`). Same rule as today:
    a run with an error or a stop skips verify/print.
- The lead tab's modal shows **combined progress** (per tab: row k of n, step, status; plus totals) and one
  **Stop all** button. Stop is pull-based: the background answers every `par-update` with `stop: true`, and the tab
  marks its own run `stopped` (same "stop after this step" semantics as the existing Stop button).
- A worker tab closed by the user → `chrome.tabs.onRemoved` marks it `error: tab closed` so the run can end.
- Lead pulls the merged state via `par-status` (no push into a tab that may be mid-navigation), saves it into its own
  `sessionStorage` (existing end view / CSV / verify phase then just work), sends `par-clear`.
- Worker tabs stay open with their own end view; the user closes them.

## Protocol
Exact message and state types: `coc-extension/src/parallel.ts`.

## Phases
1. Engine: `parallel.ts` (split/merge, pure, unit-tested), `background.ts` coordinator, `state.ts`/`steps.ts`
   (rowNos, `par`, report on save, no verify in workers), `content.ts` (claim), manifest `storage`.
2. UI: `modal.ts` (Tabs field, Run → `par-start`, combined progress, Stop all, adopt merged state).
3. Tests: unit tests; e2e with Post OFF (saves real unposted policies — approved for one run of 6 rows in 5 tabs);
   1-tab regression: existing specs.
4. Docs: README (users), TECHNICAL_SPEC, PROGRESS.

5. **Per-tab sessions (prerequisite, each step needs Dabs's approval):** probes show the `/iWrite/main?umap=…&authKey=…`
   handover link can be replayed for 30–60 s after login, giving separate sessions (PROGRESS 2026-12-22). First prove
   that separate sessions remove the crossover (5 windows, own session each, current 1-tab extension, Post off), check
   idle timeout and IT's view, then plan the extension mechanism (create sessions after login, pin one per tab).
6. **Per-step timing (approved 2026-12-22):** record how long each step takes per row, for posting (header/Next,
   risk/Add to List, authenticate, Post) and for verify/print (search, print dialog, PDF reply, download saved).
   Stored on the row's result and in the CSV, shown as totals in the end view. Purpose: find the slow step before
   optimizing printing. Needs no extra prints: the next print run that Dabs approves gives the numbers.
7. **Per-tab printing (approved 2026-12-22, after phase 5):** each tab verifies and prints its own rows right after
   its posting chunk ends, instead of the lead doing all rows at the end; up to 5 prints at once.
   - Background picks one `BulkPrinting_…` folder name at `par-start` and hands it to every tab (one folder per Run).
   - A tab's chunk goes to the verify/print phase on its own when it ends `done`; verify/print results are reported
     through `par-update` like posting results; the merge only combines (no merged verify phase any more).
   - Same safety rules as today: marker before every print, never print twice, a print failure does not stop the tab.
   - Requires per-tab sessions: COC Module search results may also be session-bound.
   - Each print test is a real print: needs Dabs's approval per run (CLAUDE.md).

Not in scope: auto-closing tabs, a shared row queue, direct print POSTs without the dialog (discussed 2026-12-22, not
approved). **Approved by Dabs 2026-12-22 (built in 0.3.0):** overlapping prints in one tab (up to 3 in flight), re-POST of a
failed print (3 tries), and a failed row is skipped instead of ending the tab (harmless actions retried 3 times first; 3
failed rows in a row stop the tab), a Post-on parallel run (needs Dabs's approval per run; the
Show Details → Authenticate → Update to List path in parallel is still unproven — see PROGRESS 2026-12-18).
