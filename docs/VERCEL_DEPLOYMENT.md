# hoverconsult.com on Vercel

One Vercel project, built from this repository, serves the whole domain. Apps Script and Google Sheets stay the backend and the single source of truth. Nothing in Apps Script has to change for this step.

```
Browser ─► hoverconsult.com (Vercel)
            ├─ /                corporate website  (copied at build time from github.com/hoverconsult/site)
            ├─ /solarmallgh/    Solar Mall PWA     (customer-app/)
            ├─ /api/public      gateway ─► Apps Script doPost {channel: customer|pay|supplier} ─► existing handlers ─► Sheets
            ├─ /api/crm         signed gateway (HMAC envelope) ─► verifyEnvelope_ + route_ ─► Sheets
            └─ /solarmallgh/crm ─► 302 to the Apps Script staff console (transitional)
```

GitHub Pages (`hoverconsult.github.io/site/` and `hoverconsult.github.io/hovercrm/`) keeps working unchanged until you switch off Pages yourself.

## 1. Audit (16 Dec 2026)

| Item | Finding |
|---|---|
| Repositories | `hoverconsult/hovercrm` (this repo, default/production branch `main`, public). `hoverconsult/site` (corporate site, `main`, public, GitHub Pages from branch). Claude has read access only to `site`, so the site is not edited: the build copies it. |
| Corporate site | Plain static HTML/CSS/JS, all internal links relative. Only absolute `https://hoverconsult.github.io/site/` URLs are canonical/OG tags, `sitemap.xml`, `feed.xml` and `config.js publicBaseUrl`. It calls its own Apps Script project ("Hover Consult Web", JSONP) and Paystack pages; both keep working from any domain. |
| Solar Mall | Static PWA in `customer-app/`, hash routes (`#/components`, `#/packages/<id>`, `#/recommend`, `#/report?tab=track`, `#/pay/<token>`), `supplier.html#<token>`. All asset paths relative, so it runs under any folder that ends in `/`. Calls Apps Script directly (text/plain POST to `/exec`, CORS). It is an independent frontend (option 4), not a redirect or embed. |
| Staff CRM | `apps-script/Index.html` served by `doGet`; every call goes through one `rpc()` wrapper over `google.script.run` (`nativeLogin`, `nativeLogout`, `nativeInvite`, `nativeCall`). No template scriptlets. Cannot run off Apps Script without a new staff channel, so it stays there for now. |
| Apps Script entry points | `doGet` → console. `doPost` → `channel:'customer'` (11 portal ops), `'pay'` (5 ops), `'supplier'` (3 ops); anything else must be a signed envelope. |
| Signing | `verifyEnvelope_`: `base64url(HMAC-SHA256(API_SIGNING_SECRET, ts+"\n"+nonce+"\n"+body))`, ±120 s, hex nonce single-use (Script Properties), secret ≥ 43 chars. Staff identity in the envelope is re-checked against the Users tab (`staff_`, `requireRole_`). `TOKEN_SIGNING_SECRET` is used only inside Apps Script (staff sessions, payment and supplier link tokens). |
| Old Vercel gateway | `gateway/` in the handover folder: `api/crm.mjs` + `lib/security.mjs` produce exactly that envelope. Ported here as `api/crm.mjs`, `lib/security.mjs`, `lib/allowlist.mjs` (same operation lists). |
| Manifest / clasp | `apps-script/appsscript.json` (V8, Africa/Accra, Sheets/Drive/mail/external_request/scriptapp scopes). No `.clasp.json` in any repo; code is pasted by hand. |
| Live deployment | Script project `1lPtBENDeYVfZvOIwgLCkht7A3tawCVunePsgGIZ8p_4_fVGdb9NnHRQl`, web app `…/AKfycbydsJ…kwg/exec`, access "Anyone". Version number not re-checked in this step. |
| Triggers | `payReconcileJob` every 15 min (Paystack verify), `supConfirmationJob` (owner-set schedule). Unaffected. |
| Payments | Paystack page `https://paystack.shop/pay/hoverconsult-pay`; secret is the Script Property `PAYSTACK_SECRET_KEY`. Credits only via `/transaction/verify` from Apps Script. |
| Vercel account connected to Claude | Team "questioningboxgmailcom's projects": 4 unrelated projects and **no domains**. hoverconsult.com was not visible there, so it is probably in another Vercel account. |

## 2. What this change adds

| File | Purpose |
|---|---|
| `vercel.json` | Build, `www` → apex 308, `/solarmallgh` → `/solarmallgh/`, section paths → `go.html`, `/solarmallgh/crm` → console, security headers. No global catch-all. |
| `tools/vercel-build.mjs` | Builds `public/`: clones `hoverconsult/site` (`SITE_REF`, default `main`), replaces `https://hoverconsult.github.io/site/` with `APP_BASE_URL`, adds a **SolarMallGH** link before the "Book consultation" button in each page's menu, copies `customer-app/` to `/solarmallgh/`, turns on the gateway in its `config.js`, writes `go.html`. |
| `api/public.mjs` | Same-origin gateway for the customer, payment-link and supplier-link channels. Explicit operation allowlist, origin check, size limit, optional per-IP rate limit, 25–55 s timeout, follows the Apps Script redirect only to `script.googleusercontent.com`. |
| `api/crm.mjs` | Signed gateway for staff and acceptance operations (Google ID token for staff ops, Upstash rate limit mandatory). Ready for a Vercel-hosted console; the current console does not use it. |
| `api/console.mjs` | `/solarmallgh/crm` → 302 to `GAS_WEB_APP_URL` (staff console). |
| `api/health.mjs` | Which settings are present (true/false only). `?deep=1` also pings Apps Script. |
| `customer-app/assets/api.mjs` | Uses `/api/public` when `gatewayUrl` is set; bodies over 4 MB (payment proof, supplier quote files) still go straight to `/exec` because Vercel functions accept at most 4.5 MB. GitHub Pages copy behaves exactly as before. |

Section paths: `/solarmallgh/products` → `#/components`, `/packages[/<id>]` → `#/packages[/<id>]`, `/calculator` → `#/recommend`, `/track` → `#/report?tab=track`, `/pay[/<token>]` → `#/pay[/<token>]`, `/supplier[/<token>]` → `supplier.html#<token>`. Query strings (`?ref=`, Paystack `?reference=`) are kept.

## 3. Set up Vercel (owner, about 15 minutes)

1. Sign in to the Vercel account that holds **hoverconsult.com**.
2. **Add New → Project → Import** `hoverconsult/hovercrm`. Framework preset: *Other*. Leave build settings empty (they come from `vercel.json`). Production branch: `main`.
3. **Settings → Environment Variables** (type each value in the dashboard; never paste secrets into chat, GitHub or docs):

   | Name | Production | Preview | Value |
   |---|---|---|---|
   | `APP_BASE_URL` | yes | yes | `https://hoverconsult.com` |
   | `ALLOWED_ORIGINS` | optional | yes | the project's `https://<project>.vercel.app` URL, so preview builds can call `/api` |
   | `GAS_WEB_APP_URL` | yes | yes | Apps Script web app URL ending in `/exec` |
   | `API_SIGNING_SECRET` | only for `/api/crm` | – | same value as the Apps Script Script Property, mark **Sensitive** |
   | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | recommended | – | from an Upstash Redis database (Vercel Marketplace); mandatory for `/api/crm` |
   | `AUTH_CLIENT_ID` | only for `/api/crm` | – | Google OAuth web client ID |

   `TOKEN_SIGNING_SECRET` and `PAYSTACK_SECRET_KEY` stay in Apps Script only. Vercel does not need them.
4. **Deploy**, then open `https://<project>.vercel.app/api/health` and check `GAS_WEB_APP_URL: true`. Open `/api/health?deep=1` and check `appsScript: "OK"`.
5. **Settings → Domains**: add `hoverconsult.com` and `www.hoverconsult.com`. Set `www` to redirect to `hoverconsult.com` (308) in the dashboard as well; `vercel.json` also enforces it.

## 4. Validate before switching links (on the vercel.app URL or the domain)

- `/` looks like the GitHub Pages site; menu shows **SolarMallGH**; Load Estimator, Shop, Clinic articles and images work.
- `/solarmallgh`, `/solarmallgh/products`, `/solarmallgh/packages`, `/solarmallgh/calculator`, `/solarmallgh/track` open the right screen; refresh on each works.
- Submit a test request and a "Track my report" lookup; in the browser network tab they go to `/api/public`, not `script.google.com`.
- Open a real payment link with `/solarmallgh/pay/<token>`; start Paystack; after paying you return to the receipt.
- Open a supplier link with `/solarmallgh/supplier/<token>`.
- `/solarmallgh/crm` opens the staff console and sign-in works.
- `https://www.hoverconsult.com/shop.html` lands on `https://hoverconsult.com/shop.html`.

## 5. Cut over customer links (after validation)

In the staff console (no code change):

- **Payments → Settings → Portal URL**: `https://hoverconsult.com/solarmallgh/` (new payment links and Paystack callback use it).
- **Suppliers → Settings → Portal URL**: `https://hoverconsult.com/solarmallgh/supplier.html`.
- Script Property `CUSTOMER_APP_URL`: `https://hoverconsult.com/solarmallgh/` (work-order notifications).

Links already sent keep working on GitHub Pages. Only after a few weeks with no traffic there, switch off Pages. For search engines, add `hoverconsult.com` in Google Search Console and submit `https://hoverconsult.com/sitemap.xml`.

## 6. Deliberately not done here

- **Staff console on Vercel.** It needs a new Apps Script `doPost` staff channel that accepts `nativeLogin`/`nativeCall` from the signed gateway, then `Index.html` swapped from `google.script.run` to `fetch('/api/…')` inside its single `rpc()` function. Separate, reviewable change. Not iframed.
- **Paystack webhook.** Apps Script cannot read the `x-paystack-signature` header. A Vercel `/api/paystack-webhook` would need a new signed Apps Script operation to trigger verification; today's 15-minute `payReconcileJob` plus the on-return check already credit payments.
- **Corporate site edits in its own repo** (Claude has no push access to `hoverconsult/site`). The build adds the nav link and canonical URLs on the fly; to make them permanent, apply them in that repo later.
- **Site redeploy on site changes.** A push to `hoverconsult/site` does not rebuild Vercel. Either redeploy from the Vercel dashboard, or create a Deploy Hook (Settings → Git → Deploy Hooks) and call it from a GitHub Action in the site repo.

## 7. Rollback

Remove the domains from the Vercel project (or point DNS back). GitHub Pages was never changed, so both old addresses keep serving.

## Local check

```
SITE_DIR=../site npm run build:vercel   # builds ./public from a local site checkout
npm test                                 # includes vercel-gateway and vercel-build tests
```
