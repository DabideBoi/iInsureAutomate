# COC Policy Posting Automation — Implementation Plan

> **For the coding agent:** this file is your brief. Follow it phase by phase.
> Do not deviate from it. If a step cannot be done as written, stop, explain why, propose a
> revision, and wait for approval before you change the plan.

---

## 0. Agent memory (do this first)

You must keep your memory in the repo so a new session can continue the work.

1. Create `CLAUDE.md` (or `AGENTS.md`) at the project root. Put in it:
   - a short summary of this project (copy section 1 below),
   - the rules in section 2,
   - "Read `docs/PLAN.md` and `docs/PROGRESS.md` before doing anything."
2. Copy this file to `docs/PLAN.md`.
3. Create `docs/PROGRESS.md`. After **every** phase, append:
   - date, phase number, what was done, files changed,
   - verification result (command + outcome),
   - open questions / blockers,
   - the next step.
4. Create `docs/SELECTORS_LOG.md`. Each time you confirm, change or add a selector on the live
   site, log: date, page, selector, what it does, how it was confirmed.
5. At the start of each new session: read `CLAUDE.md`, `docs/PLAN.md`, `docs/PROGRESS.md`,
   then continue from the "next step".

---

## 1. Goal

Automate **posting a COC (Certificate of Cover) policy** in Standard Insurance's **iWrite**
system with Playwright (TypeScript):

```
iInsure login → iWrite COC > Create New → Policy Header → Next
→ Policy Details → New → Car Details → Add to List → Post
```

- Host (internal network only): `http://172.16.29.243`
- Login app: `/iInsure`  •  Policy app: `/iWrite`
- Stack of the target site: Struts2 + struts2-jquery, jQuery 1.4.2, jQuery UI dialogs,
  full-page post-backs (not an SPA).

---

## 2. Rules

- Credentials come only from `.env` (`IINSURE_USER`, `IINSURE_PASSWORD`). Never hard-code
  them, never log them, never commit `.env`.
- **Post is final.** Never click Post during development unless the developer says so for
  that run. Use `SKIP_POST=true` by default while building.
- Every run that passes "Next" **saves a real policy**. Use unique test data each run
  (plate, engine, chassis, MV file, authentication numbers).
- `retries: 0` — the flow is not idempotent.
- Prefer element **IDs** as selectors (server-generated, stable).
- Do not add features that are not in this plan without approval.

---

## 3. Project layout to create

```
coc-automation/
├─ CLAUDE.md
├─ docs/
│  ├─ PLAN.md            (this file)
│  ├─ PROGRESS.md
│  └─ SELECTORS_LOG.md
├─ .env.example
├─ .gitignore            node_modules/ .env test-results/ playwright-report/
├─ package.json
├─ tsconfig.json
├─ playwright.config.ts
├─ src/
│  ├─ selectors.ts       all selectors (section 5)
│  └─ flows.ts           login, fillHeader, selectAgent, goToDetails, addRisk, readRiskRow, postPolicy
├─ tests/
│  └─ post-coc-policy.spec.ts
├─ data/
│  └─ coc-policy.json    one policy per file
└─ README.md
```

---

## 4. Phases

### Phase 1 — Scaffold
- `npm init`, install dev deps: `@playwright/test`, `typescript@5`, `@types/node`, `dotenv`.
- `npx playwright install chromium`.
- `tsconfig.json`: target ES2022, module commonjs, moduleResolution node, strict, types [node].
- `playwright.config.ts`:
  - `import 'dotenv/config'`
  - `testDir: ./tests`, `timeout: 180_000`, `retries: 0`, `workers: 1`
  - `use.baseURL = process.env.BASE_URL`, `actionTimeout 15s`, `navigationTimeout 30s`
  - `trace/screenshot/video: retain-on-failure`, viewport 1280×1000
  - reporters: `list` + `html` (open: never)
- `package.json` scripts: `post-coc`, `post-coc:headed`, `report`, `typecheck`.
- `.env.example`: `BASE_URL`, `IINSURE_USER`, `IINSURE_PASSWORD`, `COC_DATA=data/coc-policy.json`, `SKIP_POST=true`.

**Verify:** `npx tsc --noEmit` passes; `npx playwright test --list` shows 1 test.

### Phase 2 — Selectors
Create `src/selectors.ts` with exactly the maps in section 5 (`LOGIN`, `HEADER`, `DETAILS`, `COMMON`).

**Verify:** typecheck passes.

### Phase 3 — Login flow
`login(page, user, password)`:
1. `goto('/iInsure/index.action')`
2. fill `#userLogin_userId`, `#userLogin_password`
3. click `#userLogin input[type=image]` and wait for URL that does not end with `/index.action`
4. if `#userLogin` is still visible → throw "Login failed".

`openNewCoc(page)`: `goto('/iWrite/coc/createNewCocPolicy')`; if `#cocHeaderForm` is not
visible → throw with the current URL.

**Verify (headed, live):** login works and the COC header form opens.
⚠ Unverified: whether iInsure needs a landing-page click before iWrite accepts the session.
If `openNewCoc` fails, map the landing page, log it in `SELECTORS_LOG.md`, and ask before
changing the flow.

### Phase 4 — Policy Header flow
`fillHeader(page, h)` in this order:
1. select `#branchCode`, `#prodcode` → `waitForLoadState('networkidle')` (both have change handlers)
2. inception date (optional): month select value is **0-based** (Jan = "0"); day by label;
   year text has a keypress digit filter → `clear()` + `pressSequentially()` (not `fill()`)
3. select `#cocHeaderForm_policy_paymentPlan` (`E` | `Q` | `O`)
4. expiry date (optional), same rules
5. `#masterClient` (optional, value = client number)
6. fill assured name 1/2, address 1/2
7. select `#province` by label → wait until `#postal option` count ≠ 1 (AJAX) → select postal by
   label (or index 1 if not given)
8. contact type / number / email (optional)
9. `selectAgent()` (Phase 5)

`goToDetails(page)` → returns policy number:
- click Next (`#cocHeaderForm_0`), wait for load + networkidle, check validation errors
- repeat at most 2 times until `#list` (vehicle grid) is visible
- read policy number from `#policyDetails #polno`

`assertNoValidationErrors(page, step)`: find text matching `/^Please (enter|select) /`; if any,
throw with the de-duplicated messages.

**Verify (headed, live, SKIP_POST=true):** header saves, Policy Details tab opens, policy no.
is printed. Log in PROGRESS.md whether one or two Next clicks were needed.

### Phase 5 — Agent lookup (needs mapping)
Known:
- `#getAgent` opens jQuery UI dialog `#getAgentDialog` (content loads on click)
- dialog fields: `#branch_agent` (select), `#agentType` (default ALL), `#category_agent`
  (default -1), `#searchField_agent` (text), Submit = `#getAgentDialog input[value="Submit"]`
- results load into `#agentListResult`
- after a pick, `#agentCode` / `#agentName` (readonly) are filled; Agent Type and Marketing
  Group fill themselves

**Unknown — map it first:** markup of a result row and what to click to pick an agent.
Run a search in headed mode (or `npx playwright codegen`), inspect `#agentListResult`,
log the row selector in `SELECTORS_LOG.md`, then implement:

`selectAgent(page, {branch, search, code})` → open dialog, set branch, fill search, Submit,
click the row for `code`, assert `#agentCode` has value `code`.

Temporary fallback until mapped: click `getByText(code, {exact:true})` inside `#agentListResult`.

Sub-agent (`#getSubAgent` / `#getSubAgentDialog`) is out of scope.

### Phase 6 — Policy Details / Add risk
`addRisk(page, r)`:
1. click `#new`; wait for `#plateNumber_risk` visible (the Car Details form is hidden until then)
2. select `#coverType_risk` (`06` CTPL+PL | `07` CTPL only)
3. optional manual COC: check `#manualCoc_risk`, then fill `#cocNumber_risk` (readonly otherwise)
4. fill auth no., assignee 1 (prefilled with assured name) / 2, plate, manufacturer, make/model
5. select engine capacity (`L|M|H`), body type, year model; fill color
6. seats: digit filter → `pressSequentially`
7. fill engine no.; select vehicle type; fill chassis no., MV file no.; blur last field
8. click `#add` and wait for URL `/iWrite/coc/saveRisk` (full post-back, no alert)
9. `assertNoValidationErrors(page, 'Car Details')`
10. expect `ul.success` contains **"Risk successfully created"**
11. expect `#list tbody tr` count = 1

`readRiskRow(page, i=0)`: row cells → index 2 assured, 3 plate, 4 make/model, 5 engine,
6 chassis, 7 COC no., 8 auth no.; plus `#carDetailsForm_motor_totalAmount`.

**Verify (live, SKIP_POST=true):** success banner, 1 row, COC no. printed.

### Phase 7 — Post
`postPolicy(page)`:
- register `page.once('dialog', d => d.accept())` (none was seen; safety net)
- click `#post` and wait for URL `/iWrite/coc/createNewCocPolicy`
- expect `ul.success` contains **"Policy was successfully posted"**

**Verify:** only when the developer approves a full run.

### Phase 8 — Test spec + data
`tests/post-coc-policy.spec.ts`:
- read `.env` + `COC_DATA` JSON
- steps (`test.step`): Login → Open COC → Fill Header → Next → Add vehicle → (Post unless `SKIP_POST=true`)
- log policy no. and COC no.; attach `result.json` (polno, posted, row data)

`data/coc-policy.json` shape:

```json
{
  "header": {
    "branch": "AL", "prod": "PTP", "paymentPlan": "O",
    "inception": null, "expiry": null, "masterClient": null,
    "assuredName1": "DABS TEST", "assuredName2": "",
    "address1": "Add1", "address2": "Add2",
    "province": "Abra", "postal": "Abra-BANGUED",
    "contactType": "H", "contactNumber": "09121231234", "email": "",
    "agent": { "branch": "AL", "search": "FLORES", "code": "10000141" }
  },
  "risk": {
    "coverType": "07", "manualCocNo": null, "authNo": "<unique>",
    "assignee1": null, "assignee2": "",
    "plateNumber": "<unique>", "manufacturer": "TOYOTA", "makeModel": "TOYOTA ALTIS",
    "engineCapacity": "L", "bodyType": "150", "color": "RED",
    "yearModel": "2023", "seats": "5", "engineNumber": "<unique>",
    "vehicleType": "1", "chassisNumber": "<unique>", "mvFileNumber": "<unique>"
  }
}
```

Dates, when set: `{"y":2026,"m":12,"d":3}` with **m = 1–12** (the code converts to 0-based).

### Phase 9 — README + final verification
- README: setup, run commands, data notes, known gaps.
- Run: typecheck → headed dry run (`SKIP_POST=true`) → full run only with approval.
- Update `docs/PROGRESS.md` with results.

---

## 5. Selector map (mapped from the live site, 2026-12-03)

### LOGIN — `/iInsure/index.action`
`/iWrite/` with no session → `/iWrite/main` → `/iInsure/` → meta refresh → `/iInsure/index.action`

| Key | Selector | Notes |
|---|---|---|
| form | `#userLogin` | POST `/iInsure/userLogin.action` |
| userId | `#userLogin_userId` | |
| password | `#userLogin_password` | |
| submit | `#userLogin input[type=image]` | image button |

### HEADER — `/iWrite/coc/createNewCocPolicy`, form `#cocHeaderForm` (POST `/iWrite/coc/savePolicy`)

| Key | Selector | Notes |
|---|---|---|
| branchCode | `#branchCode` | select, change handler |
| prodcode | `#prodcode` | select, change handler |
| polno | `#polno` | readonly, system-generated |
| accountType | `#accountType` | only `S` (Single Risk) |
| inceptionMonth/Day/Year | `#cocHeaderForm_inceptionMonth` / `_inceptionDay` / `_inceptionYear` | month 0–11; year digit filter |
| paymentPlan | `#cocHeaderForm_policy_paymentPlan` | `E` evenly, `Q` taxes on 1st, `O` one-time |
| expiryMonth/Day/Year | `#cocHeaderForm_expiryMonth` / `_expiryDay` / `_expiryYear` | same rules |
| masterClient | `#masterClient` | value = client no. |
| assuredName1/2 | `#pol_assuredName1` / `#pol_assuredName2` | 1 required |
| address1/2 | `#cocHeaderForm_client_address1` / `_address2` | required |
| province | `#province` | change → AJAX fills `#postal` |
| postal | `#postal` | |
| contactType | `#cocHeaderForm_contactType` | `H` / `O` / `M` |
| contactNumber | `#contactNumber` | |
| email | `#email` | |
| agentCode / agentName | `#agentCode` / `#agentName` | readonly, set by dialog |
| getAgent | `#getAgent` | opens `#getAgentDialog` |
| next | `#cocHeaderForm_0` | submit, `next()` |
| AI autofill (unused) | `#aiCrFile`, `#uploadButton` | out of scope |

Agent dialog: `#getAgentDialog`, `#branch_agent`, `#agentType`, `#category_agent`,
`#searchField_agent`, `#getAgentDialog input[value="Submit"]`, results `#agentListResult`.

After Next the page URL becomes `/iWrite/coc/viewPolicy`; status shows "Alteration in Progress".

### DETAILS — tab panel `#policyDetails`, form `#carDetailsForm` (POST `/iWrite/coc/saveRisk`)

| Key | Selector | Notes |
|---|---|---|
| polno | `#policyDetails #polno` | hidden |
| grid / rows | `#list` / `#list tbody tr` | 10 cells; radio `name=selected`, value `1,1,1,<COC No>` |
| newBtn | `#new` | shows Car Details; hidden once 1 risk exists |
| fleet counters | `#fleet_active`, `#fleet_terminated`, `#fleet_total` | readonly |
| coverType | `#coverType_risk` | `06` CTPL+PL, `07` CTPL only |
| termination date | `#carDetailsForm_terminationMonth/Day/Year` | disabled for new risk |
| manualCoc / cocNumber | `#manualCoc_risk` / `#cocNumber_risk` | number readonly unless checked |
| authNumber | `#carDetailsForm_motor_motor_authNumber` | change handler |
| assignee1/2 | `#assignee1` / `#carDetailsForm_motor_motor_assignee2` | 1 prefilled |
| plateNumber | `#plateNumber_risk` | required |
| manufacturer | `#manufacturer_risk` | required |
| makeModel | `#makeModel_risk` | required |
| engineCapacity | `#engineCapacity` | `L` / `M` / `H`, recomputes premium |
| bodyType | `#bodyType_risk` | `84` Hatchback, `203` Hybrid, `150` Sedan, `161` Sports car |
| color | `#vehicleColor_riskdetails` | required |
| yearModel | `#yearModel_risk` | select, e.g. `2023` |
| seats | `#seats_risk` | digit filter |
| engineNumber | `#engineNumber_risk` | required |
| vehicleType | `#carDetailsForm_motor_motor_vehicleType` | `1` Private, `2` Commercial, … `18` Tricycle, `88` Private |
| chassisNumber | `#chassisNumber_risk` | required |
| mvNumber | `#mvNumber_risk` | required (MV File No.) |
| addToList / cancel | `#add` / `#cancel` | |
| premium (readonly) | `#carDetailsForm_motor_basicPremium`, `_evat`, `_dst`, `_lgt`, `_vf`, `_totalAmount` | auto-computed |
| footer | `#back`, `#save`, `#post` | hidden while Car Details is open |

Hidden rates on page: EVAT 0.12, DST 0.125, LGT 0.005, VF 50.40, days 365.
Sample result: basic 449.28 + EVAT 53.91 + DST 56.16 + LGT 2.25 + VF 50.40 = **611.98**.

### COMMON
| Key | Selector / pattern |
|---|---|
| success banner | `ul.success` |
| validation text | `/^Please (enter\|select) /` (red banner + inline label above the field) |

---

## 6. Observed behaviour (reference)

| Action | Result |
|---|---|
| Next on header | saves header (URL `/iWrite/coc/viewPolicy`); Next again may be needed to open Policy Details |
| Add to List, missing field | same page re-renders, banner e.g. "Please enter Cover Type" |
| Add to List, OK | URL `/iWrite/coc/saveRisk`, `ul.success` "Risk successfully created", 1 grid row |
| Post | no confirm/alert; redirect to `/iWrite/coc/createNewCocPolicy`; `ul.success` "Policy was successfully posted" |

---

## 7. Known gaps / open questions

1. Agent result-row markup (Phase 5) — must be mapped.
2. iInsure → iWrite session handoff — confirm on first live run.
3. One vs. two Next clicks — confirm and log.
4. Save (`#save`) and Print COC (`#print`) were not mapped — out of scope.
5. A failure after Next leaves a saved, unposted policy — report the policy no. in the error
   output so it can be cleaned up by hand.
