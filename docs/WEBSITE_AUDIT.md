# hoverconsult.com audit — 18 December 2026

Method: every page of the corporate site (source `hoverconsult/site`, `main`) built with `tools/vercel-build.mjs` and rendered in Chromium at 1366×900 (desktop) and 390×844 (phone), scrolled top to bottom; console errors, failed requests, broken images, sideways overflow and placeholder text checked automatically. The live domain could not be loaded from the build environment, so the audit is of the code that Vercel deploys.

Status key: **Fixed** = fixed in this PR (build-time, no change to the site repo) · **Site repo** = needs an edit in `hoverconsult/site` (read-only from here) · **Decision** = owner's call.

## Findings by page

| Page | Finding | Status |
|---|---|---|
| All pages | No way for staff to see bookings, calculator use or Clinic reads; everything went only to the separate "Hover Consult Web" Apps Script | **Fixed**: copies + activity reach the CRM console (Website & careers) and owner e-mail |
| All pages | No Careers, Jobs delivered or Branches pages | **Fixed**: `/careers/`, `/our-work/`, `/branches/`, home sections, footer links |
| All pages | No visible keyboard focus ring on many links and buttons | **Fixed** (`hc-site.css`) |
| Home | Required-field star `*` dropped onto its own line under every label of the technical-review form | **Fixed** (labels wrapped at build) |
| Home | Empty required fields showed red error borders before the visitor typed anything | **Fixed** (red only after interaction, `:user-invalid`) |
| Home, inner pages | Footer brand ran together: "HOVER CONSULTIndependent power…" | **Fixed** |
| Home | Footer link "Hardware guide and shop" goes to `shop.html`, which now redirects to SolarMallGH | **Fixed**: renamed "SolarMallGH shop" |
| Home | Load estimator recommends 500 W–3 kW "Comfort/Basic" systems and links 500 W–3 kW flyers, while the engineered catalogue now starts at 5 kW / 48 V | **Decision**: align estimator classes and flyers with the 13 marketing families, or keep small systems as advisory only |
| Home | Flyer guides quote fixed prices (e.g. "From GHS 25,000+" on the 5 kW guide) that are not tied to the BoQ price book | **Decision / Site repo**: regenerate from the approved price book or remove prices |
| Book consultation | On phones the payment card was wider than the screen (long service names in the select) — page scrolled sideways | **Fixed** |
| Book consultation | Preferred time is a request only; no confirmation path back to the customer in the CRM | **Fixed in part**: booking reaches the console Inbox with WhatsApp/call/e-mail links; confirming the slot is still manual |
| Power Clinic (index + 24 articles) | "Menu" button shown on desktop next to the full navigation (quality.css overrides the mobile-only rule) | **Fixed** |
| Power Clinic articles | Minimal footer (copyright + "Clinic home" only) unlike the rest of the site | **Fixed in part**: Our work / Careers / Branches links added; full footer needs **Site repo** |
| Power Clinic | Same 3–4 cover images reused across many articles | **Site repo**: one cover per topic |
| Clinic community page (`clinic.html`, `clinic-submit.html`) | Shows "No published community posts yet" box; both pages titled "Clinic \| Hover Consult" (duplicate titles) | **Site repo**: hide the empty feed, give `clinic-submit.html` its own title |
| Inner pages | Navigation differs from home (Home · Clinic · Verify quote · SolarMallGH vs Solutions · Load Estimator · Power Clinic · EPC Pro), and "Clinic" vs "Power Clinic" naming | **Site repo**: one shared nav |
| Shop (`shop.html`) | Every product card says "No approved reviews yet" and "Price on request"; page is now redirected to SolarMallGH on hoverconsult.com | No action on Vercel (redirected); GitHub Pages copy still shows it |
| EPC Pro | Monthly subscription amount empty in `config.js` (`monthlyAmountGhs: null`) | **Decision**: publish the fee or keep "price confirmed at checkout" |
| Verify quotation | Works; empty "Local document preview" box looks unfinished before a file is chosen | **Site repo** (minor) |
| Solar for EV | No issues found beyond the shared footer/nav points | — |
| Flyers (9) | Printable one-page guides render narrow on desktop by design; prices as above | **Decision** |
| SolarMallGH | Out of scope here (audited in earlier threads) | — |

No lorem ipsum, broken internal links, broken images or JavaScript errors were found on any page.

## Data still needed from the owner
- Branch street addresses, GhanaPost GPS codes, phone numbers and opening hours for Accra, Kumasi and Tamale (`website/branches.json`, marked `[TO BE UPDATED]`; hidden on the site until filled).
- Real "Jobs delivered" photos (upload in the console; the site shows illustrative photos, labelled as such, until then).
