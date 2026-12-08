# Selectors log

Log each selector confirmed, changed or added on the live site: date, page, selector, what it does, how it was confirmed.

| Date | Page | Selector | What it does | How confirmed |
|---|---|---|---|---|
| 2026-12-03 | all | Section 5 of `PLAN.md` | Initial map supplied with the plan | From the plan; not yet re-confirmed by this agent |
| 2026-12-03 | iInsure landing (`/iInsure/index.action` after login) | `#iim001_1_m` | Menu item `<li onclick="systemRedirect('iWrite')">`; sets `#system` and submits `#redirectForm` (POST `/iInsure/systemRedirect.action`), which lands on `/iWrite/main?umap=…&authKey=…` and creates the `/iWrite` session cookie | Read-only probe, headless: after clicking it, `goto('/iWrite/coc/createNewCocPolicy')` showed `#cocHeaderForm` visible. Without the click, iWrite redirects back to `/iInsure/index.action`. |
| 2026-12-03 | iInsure landing | `#redirectForm`, `#system` | Hidden form behind the menu | Seen in page source; not clicked directly |
| 2026-12-03 | COC header, agent dialog | `#category_agent` | Search box `#searchField_agent` and Submit stay `disabled` until a category is chosen: `F` First name, `L` Last name, `C` Company name, `N` Agent number (`onchange="validate()"`) | Read-only probe: initial state disabled; after selecting `L` and filling, Submit worked |
| 2026-12-03 | COC header, agent dialog | `#getAgentDialog input[value="Submit"]` | Is `<input type=image id="iag002_2_l">` | Probe |
| 2026-12-03 | COC header, agent dialog results | `#agentListResult #agtlist tbody tr` | Result row; cells: Agent No, Agent Name, Agent Type, Branch, Status, Overdue Flag. Header text "Click item to view" | Probe: search L/FLORES in branch AL returned one row, 10000141 FLORES ARACELI B. |
| 2026-12-03 | iWrite main (`/iWrite/main`) | `a[href*="/iWrite/coc/createNewCocPolicy"]` | Menu "COC" link (`onclick=loading(content)`), full-page navigation to the COC header. `#iwr001_10_m a` is too broad (also matches the Portfolio Transfer links); "COC Module" (`#iwr001_8_m`) is a CSV export, not this | Headless probe, then passing live run |
| 2026-12-03 | Car Details after Add to List | `ul.validation li` | Red error banner (inside `#actionMessages`); also inline `div.errorMessage` per field | Seen in trace of a failed run ("Authentication Number must be 12 characters") |
| 2026-12-03 | Car Details after Add to List | `ul.success` | "Risk successfully created" only appears in the intermediate `/iWrite/coc/saveRisk` response; the site then redirects to `/iWrite/coc/viewPolicyDetails?…&success=true` and the banner is gone | Trace of a live run; final-state assertion is now URL `success=true` + 1 row in `#list tbody tr` |
| 2026-12-03 | Car Details | `#carDetailsForm_motor_motor_authNumber` | Must be exactly 12 characters | Validation message on a live run |
| 2026-12-03 | COC header, agent dialog | `#branch_agent`, `#category_agent`, `#searchField_agent`, Submit | Exist only some time after `#getAgentDialog` becomes visible; scripts without auto-wait must wait for them | First extension run failed with "Element not found: #branch_agent"; passed after waiting for the fields |
| 2026-12-03 | COC header, agent results | `#agentListResult #agtlist tbody tr` | A plain DOM `click()` on the row sets `#agentCode` (works without real mouse events) | Passing live extension run |
| 2026-12-03 | Header → Details, Car Details | `#cocHeaderForm_0`, `#new`, `#add` and all header/risk fields | Work when set via `.value` + native `input`/`change` events (no keypress), incl. year/seats | Passing live extension run, 2 policies saved |
