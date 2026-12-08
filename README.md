# COC policy posting automation

Playwright (TypeScript) flow for posting a COC policy in iWrite. Read `docs/PLAN.md` first.

## Setup
```
npm install
npx playwright install chromium
cp .env.example .env   # then fill in IINSURE_USER and IINSURE_PASSWORD
```
The host (`BASE_URL`) is reachable on the internal network only.

## Run
```
npm run typecheck
npm run post-coc:headed   # dry run, SKIP_POST=true
npm run post-coc
npm run report
```
**Every run that passes "Next" saves a real policy.** Post is final and only runs when `.env` has `SKIP_POST=false`.

## Data
`data/coc-policy.json` holds one policy. `"<unique>"` values are replaced with a fresh token each run. Dates, when set, are `{"y":2026,"m":12,"d":3}` with m = 1–12.

## Known gaps
- Save, Print COC and sub-agent are out of scope.
- A failure after Next leaves a saved, unposted policy; its number is in the error output.
