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
6. Download the results CSV (policy no., COC no., status, verify, print, file) before you close the panel.

### Verify and print COC (optional, after posting)

Tick **Post** and the section **After posting** appears (on by default). After the last policy is posted the
extension, in the same tab: opens **COC Module**, searches each posted policy (Policy Number, W/ AUTHENTICATION
because every row has an Auth No), checks the Auth No and COC No match the Excel file, and prints the COC
with the **Letterhead** and **blank Inception/Expiry** options you chose before the run. Only rows that
verify are printed; mismatches and not-found rows are reported, never printed.

- Files are saved **straight to your Downloads folder**, named `COC_<cocNo>_<branch>-<prod>-<policyNo>.pdf`.
  A run of 2 or more policies goes into one subfolder, e.g. `BulkPrinting_12092026-0342PM`.
- No print tab opens, and Chrome/Edge's **"Ask where to save each file"** setting is bypassed for these files.
- A print that fails is marked in the results and the run continues with the next policy. Nothing is printed twice.
- If a run stops on an error, already-posted rows are **not** verified or printed.

If a row fails, the run **stops** there. The message shows the row and, if the policy was already saved,
its policy number: that policy is saved but not posted and must be cleaned up by hand. Nothing is retried.
If the tab is closed or reloaded mid-run, the next page shows *Interrupted* and does nothing further.

### Several tabs at once (optional)

With 2 or more rows, the **Tabs** field (1–5, default 1) runs the rows in that many tabs at the same time.
Rows are dealt out in turn (row 1 → tab 1, row 2 → tab 2, …); the tab where you clicked Run shows the combined
progress and one **Stop all** button. The tabs only post. A **hidden printer** (nothing to see or click) verifies and
prints each COC as soon as it is posted; its progress is the "Printer" line. A failed print is tried again on the next free
print slot, up to 8 times. If the login has no spare session for it, each tab prints its own rows. All files go into the run's single
`BulkPrinting_…` folder. At the end the first tab shows all results in Excel row order and one CSV.

- **Log in right before a multi-tab run.** At login the extension opens up to 5 extra iWrite sessions (one per extra
  tab, one for the hidden printer: tabs sharing one session can save into each other's policy). If they have expired, Run says so: log out, log in
  again, start the run.
- Keep every tab open; do not click on their pages. A tab that stops on an error stops only its own rows.
- The average time per step (header, risk, auth, post, search, dialog, pdf, save) is shown at the end and is in the CSV.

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
| authNo | exactly 12 characters; **blank for branches AL, DS, SI** |
| regType, mvType, taxType, mvPremType | **AL, DS, SI only** (required there, ignored elsewhere): the Authenticate dialog values, as codes (see the template's Lists sheet). With Post ticked the extension selects the risk, clicks Show Details and Authenticate, fills the dialog, submits, clicks Update to List, checks the grid shows an Auth No, then Posts. Without Post, nothing is authenticated. |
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
npm test             # Excel parsing + verify/folder/file-name unit tests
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
- `src/verify.ts` is the pure verify/folder/file-name logic (unit tested); `src/background.ts` is the service worker that
  saves the PDF (`downloads` permission only). `src/page-hook.ts` also captures the print: while the extension has armed
  a print it sends the `#printCocForm` POST itself (one request) and checks the response is a `%PDF`.
- `e2e/verify-print-only.spec.ts` verifies and prints **already-posted** policies from `e2e/policies.local.json`
  (gitignored; create it with `npx tsx scripts/lookup-policies.ts <polno> <polno>`). MOCKED tests answer
  `/iWrite/printCoc` with a fake PDF; REAL tests need `PRINT_E2E=true` and **print real COCs: only with the developer's go-ahead**.
  `DISCOVERY_PRINT` / `PRINT_E2E` specs print; the others never do.
- Out of scope: several vehicles per policy, sub-agent, Cancel/Spoil COC, Firefox.
