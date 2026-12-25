# COC Policy Posting Automation

**Read `docs/PLAN.md` and `docs/PROGRESS.md` before doing anything.** Continue from the
"next step" in PROGRESS.md. Log selector changes in `docs/SELECTORS_LOG.md`.

**Extension track (approved 2026-12-03):** `coc-extension/` is an Edge/Chrome extension that
posts COC policies from an uploaded Excel file. Plan: `docs/EXTENSION_PLAN.md` (phases 0–7).
The Playwright project at the repo root stays as the reference and live-test harness.

**Verify + Print track (approved 2026-12-09):** after a posted run, the extension verifies each
policy in COC Module and prints/downloads its COC. Plan: `docs/PLAN_VERIFY_PRINT.md` (phases 0–8).
**Never print (submit the Notice Print Option dialog) until Dabs approves that run**; test up to
the dialog and Cancel. Never click Cancel COC, Spoil COC or Upload Authentication File.

**Parallel mode (approved 2026-12-18):** up to 5 tabs per Run. Plan: `docs/PLAN_PARALLEL.md`; contract:
`coc-extension/src/parallel.ts`. **Not safe on one shared login** (tabs cross over): per-tab sessions (plan phase 5) first.

**Hidden printer (approved 2026-12-25):** in parallel runs an invisible page prints each COC once it is posted; failed prints are
retried. Plan: `docs/PLAN_PRINTER.md`.

## Project summary

Automate **posting a COC (Certificate of Cover) policy** in Standard Insurance's **iWrite**
system with Playwright (TypeScript):

```
iInsure login → iWrite COC > Create New → Policy Header → Next
→ Policy Details → New → Car Details → Add to List → Post
```

- Host (internal network only): `http://172.16.29.243`
- Login app: `/iInsure`  •  Policy app: `/iWrite`
- Target stack: Struts2 + struts2-jquery, jQuery 1.4.2, jQuery UI dialogs,
  full-page post-backs (not an SPA).

## Rules

- Credentials come only from `.env` (`IINSURE_USER`, `IINSURE_PASSWORD`). Never hard-code
  them, never log them, never commit `.env`.
- **Post is final.** Never click Post during development unless the developer says so for
  that run. Use `SKIP_POST=true` by default while building.
- Every run that passes "Next" **saves a real policy**. Use unique test data each run
  (plate, engine, chassis, MV file, authentication numbers).
- `retries: 0` — the flow is not idempotent.
- Prefer element **IDs** as selectors (server-generated, stable).
- Do not add features that are not in the plan without approval.
- If a plan step cannot be done as written: stop, explain, propose a revision, wait for approval.
