# COC Bulk Poster (Edge / Chrome extension)

Adds a **COC bulk upload (Excel)** button to the iWrite COC page. Upload a filled template and the
extension creates one COC policy per row, in the browser you are already logged in to.
No password is stored or typed by the extension.

> **Every row saves a real policy in iWrite.** Tick **Post** only when you mean it: posting is final.

## For users

1. Install the extension (see below) and log in to iInsure → iWrite as usual.
2. Open **COC → Create New** (the Policy Header page). A blue button appears at the bottom right.
3. Click it, **Download the template**, fill in **one row per policy** (one vehicle each), and save as `.xlsx`.
4. Choose the file. Any problem is listed by Excel row number and **blocks the run**. Fix the file and choose it again.
5. Click **Run** and confirm. Keep the tab open and do not click on the page until it says *Finished*.
6. Download the results CSV (policy no., COC no., status) before you close the panel.

If a row fails, the run **stops** there. The message shows the row and, if the policy was already saved,
its policy number: that policy is saved but not posted and must be cleaned up by hand. Nothing is retried.
If the tab is closed or reloaded mid-run, the next page shows *Interrupted* and does nothing further.

### Template columns

All columns must be present (any order). Required unless marked optional.

| Column | Notes |
|---|---|
| branch, prod | e.g. `AL`, `PTP` |
| paymentPlan | `E` evenly, `Q` taxes on 1st, `O` one-time |
| inception, expiry | optional; Excel dates |
| masterClient | optional; client number |
| assuredName1, assuredName2 (optional), address1, address2 | |
| province, postal | postal optional (first option is used); both match the dropdown text, e.g. `Abra`, `Abra-BANGUED` |
| contactType (optional), contactNumber (optional), email (optional) | `H` / `O` / `M` |
| agentBranch, agentSearch, agentCode | searched by last name; the row with `agentCode` is picked |
| coverType | `06` CTPL+PL, `07` CTPL only |
| manualCocNo | optional |
| authNo | exactly 12 characters |
| assignee1 (optional), assignee2 (optional) | assignee1 defaults to the assured name |
| plateNumber, manufacturer, makeModel, color, seats, yearModel | |
| engineCapacity | `L`, `M`, `H` |
| bodyType | dropdown value, e.g. `150` Sedan, `84` Hatchback (see the template's Lists sheet) |
| vehicleType | dropdown value, e.g. `1` Private |
| engineNumber, chassisNumber, mvFileNumber | |

plate, engine, chassis, MV file and authentication numbers must be unique within the file.
Format long numbers as **text** in Excel (it loses digits beyond 15).

### Install

Manual (one PC): open `edge://extensions` or `chrome://extensions`, switch on **Developer mode**,
**Load unpacked**, choose the `dist` folder (or unzip `coc-extension.zip` and choose that folder).

For all users, IT can force-install it with the `ExtensionInstallForcelist` policy (Edge and Chrome).
This needs a packed `.crx` plus an update manifest hosted on the internal network, and the extension's
ID comes from the signing key, so keep the key. **Not verified:** whether IT allows this here.

## For developers

```
npm install
npm run build        # -> dist/ (load this unpacked)
npm run typecheck
npm test             # Excel parsing/validation unit tests
npm run template     # regenerate template/coc-template.xlsx
npm run pack         # -> coc-extension.zip
npm run e2e          # live run through the real site, Post OFF (saves 2 real policies); needs ../.env
EXT_POST=true npm run e2e   # POSTS 2 policies. Only with the developer's go-ahead for that run.
```

- Selectors are shared with the Playwright project: `../src/selectors.ts`.
- `src/steps.ts` is a step machine: iWrite does a full page reload at every step, so progress lives in
  `sessionStorage` and each page load does one step. A `*-submitted` marker is saved *before* every submit click.
- `src/page-hook.ts` runs in the page's own JS world to count in-flight AJAX requests.
- e2e logs in with a normal browser and copies the session cookies into the extension's browser: the iInsure
  menu click does nothing in a persistent browser context (observed, cause unknown).
- Out of scope: several vehicles per policy, sub-agent, Print COC, Firefox.
