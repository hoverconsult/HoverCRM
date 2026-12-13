# Phase 1 setup: Solar Mall customer app

Three links, three audiences. Customers never see the staff link.

| Audience | Link | What it is |
|---|---|---|
| Customers | `https://hoverconsult.github.io/hovercrm/` (after step 3) | Solar Mall app (installable PWA). Share with `?ref=CODE` for referrals. |
| Owner, supervisors, technicians, warehouse | Apps Script web app URL (`…/exec`) | Existing staff console, sign-in with access key. Do not publish it on customer channels. |
| Developers | this repo | Source, tests, data build. |

## 1. Paste into Apps Script (about 5 minutes)

Open the **Hover Consult CRM** Apps Script project (Extensions > Apps Script from the CRM sheet).

1. **Add a new file**: click **+ > Script**, name it `CustomerPortal`, and paste the full contents of [`apps-script/CustomerPortal.gs`](../apps-script/CustomerPortal.gs).
2. **Replace `Router.gs`** with [`apps-script/Router.gs`](../apps-script/Router.gs). The only changes are:
   - `doPost` sends `{channel:'customer'}` requests to `portalHandle_`. Every other request still needs the signed envelope.
   - `route_` adds staff operations `portal.adminList`, `portal.setCommission` and `portal.updateStatus` (owner or supervisor only).
3. **Script property** (Project Settings > Script properties > Add): `REFERRAL_COMMISSION_PCT` = the commission percentage, for example `3`. Allowed range 0 to 20. Leave it out, or set it to 0, and the app says the rate is confirmed by Hover Consult. The owner can change it later from the staff console with `portal.setCommission`.
4. **Deploy**: Deploy > Manage deployments > edit (pencil) > Version: **New version** > Deploy.
   - **Execute as:** Me. **Who has access:** **Anyone**. Customers are not signed in to Google, so the app cannot reach the API without "Anyone". Staff data stays protected by the console sign-in and role checks.
   - Copy the **Web app URL** (ends in `/exec`).
5. **No new tabs to create.** These five tabs appear in the CRM sheet automatically the first time each is used: `Portal_Requests`, `Portal_Tickets`, `Portal_Systems`, `Referrers`, `Referral_Commissions`.

Nothing else changes: existing tabs, diagnostics (59-table schema check) and the 336 pricing calculations are untouched.

## 2. Connect the app to the API

Edit [`customer-app/config.js`](../customer-app/config.js) and set `apiUrl` to the `/exec` URL from step 1.4. Until you do, the app still works: every form falls back to a pre-filled WhatsApp message to 0244358113.

## 3. Publish the customer app on GitHub Pages (owner of the repo, one time)

Repo **Settings > Pages > Build and deployment > Source: GitHub Actions**. After this PR merges to `main`, the workflow `.github/workflows/customer-app.yml` runs all tests and publishes `customer-app/`. The URL appears in the workflow run and under Settings > Pages.

Customers open the link and tap **Install app** (Android/Chrome/Edge) or **Share > Add to Home Screen** (iPhone). The app keeps working offline for browsing prices and diagrams.

## 4. Check it works

1. Open the customer link, go to **Report a problem**, and send a test report. You should get a reference like `HC-T-261213-AB2CD`, and a new row should appear in `Portal_Tickets`.
2. **Refer and earn** > get a link. Open it in a private window and request a package. `Referral_Commissions` should get a `PENDING` row at your commission rate.
3. Open a package marked **Needs redesign**. It only offers **Request a corrected design**. The API also refuses a direct order for it.

## How the pieces fit

- **Prices**: `customer-app/data/*.json` are built from `Hover_Consult_168_Package_BoQ_Approved.xlsx` (the "Recommended GHS" selling price only) and the feasibility audit by `tools/build_customer_data.py`. The API never trusts a browser price: it recomputes every estimate from the live pricing workbook (`calculate_`), so a changed workbook price takes effect at once. Rebuild the JSON when the workbook changes:
  `python3 tools/build_customer_data.py <BoQ.xlsx> <feasibility.json> customer-app/data`
  Keep the source workbooks out of this repo. It is public.
- **Feasibility**: PASS = "Engineer checked", WARN = "Works with conditions" (conditions listed), FAIL = "Needs redesign" (no Buy button). The audit runs on typical specs until datasheets replace `Spec_Assumptions.csv` (Phase 4).
- **Diagrams**: `customer-app/schematics/{package}.svg`, one per package, branded single-line diagrams. Each package page shows the material list beside its diagram plus a plain-language "What each part does" panel (panels, inverter, batteries, ATS, SPD, DC/AC breakers, bus bar, earthing).
- **Security**: The public channel allows 7 operations and nothing else. Payloads are capped at 20 KB. A honeypot field catches bots. Writes are rate-limited (40 per minute overall, 8 per hour per phone number). Spreadsheet formula injection is neutralised. Referral status requires both code and phone. Commission approval and payment are owner-only.

## Known limits (Phase 2 onward)

- No staff-console screens for portal tabs yet. Work them directly in the sheet, or call the admin operations. Phase 2 adds the panel.
- A single price list. Multi-vendor pricing needs the Supplier Price Book (not in the project yet).
- No photo upload on problem reports yet.
- Commission basis is the estimate at request time. The owner sets APPROVED/PAID after the customer pays, and should adjust the amount in the sheet if the final invoice differs.
