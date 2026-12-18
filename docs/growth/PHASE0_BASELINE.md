# HoverConsult.com organic growth system — Phase Zero baseline

**Date:** 18 December 2026 · **Scope:** SEO, Answer Engine Optimisation (AEO), Generative Engine Optimisation (GEO) for hoverconsult.com (Hover Consult) and /solarmallgh/ (SolarMallGH by Hover Consult) · **Status:** Phase Zero complete; no production change made.

## 1. Brief and guardrails

- **Authoritative spec:** the "SEO, AEO and GEO Growth Architecture specification" referenced in the request was **not found** in the project files, uploads or repository. This baseline follows the request text; phases below are provisional and will be re-mapped to the spec's phase numbering once supplied.
- **Never invented:** search volumes, rankings, AI citations, testimonials, technical measurements, examination results, product capabilities. Every number below is either observed (with method) or marked *unknown*.
- **No auto-publish:** AI-drafted content enters as `draft`; only `approved` items (named human reviewer + date) are built into the public site.
- **Preserve:** corporate site, SolarMallGH, payments (Paystack), CRM console, Apps Script data, customer records. All growth changes are build-time, additive and behind a flag.
- **Deploy gate:** nothing reaches hoverconsult.com without owner authorisation (Section 8).

## 2. Verified baseline (observed 18 Dec 2026)

Method: live pages fetched via web fetch (the build container cannot reach hoverconsult.com directly); repository code at `main` d1a9072; one web-search sample. Not available: Google Search Console, Bing Webmaster, analytics — so **no search performance evidence exists yet**.

| Area | Finding | Evidence | Severity |
|---|---|---|---|
| Hosting | Live site is the Vercel build from this repo (Our Work, SolarMallGH nav, /careers/ etc. present) | Home page nav and sitemap | Info |
| Hosting | Vercel project `hovercrm` in team *hoverconsult-6832s-projects* builds this repo and already creates **preview deployments per PR branch** (confirmed by the Vercel bot on PR #20). The connected Vercel account (*questioningboxgmailcom's projects*) holds an unrelated `hovercrm` project from `Quizboxdev/hovercrm`, no domain, not production. Custom-domain binding of hoverconsult.com to the hoverconsult team project is assumed, not verified via API | Vercel bot, Vercel API | Info |
| robots.txt | `Allow: /` + sitemap. No AI-crawler rules (GPTBot, ClaudeBot, PerplexityBot, Google-Extended all allowed by default) | /robots.txt | OK, decision needed |
| Sitemap | 32 URLs. Lists `/shop.html`, which **redirects (302, temporary)** to /solarmallgh/products. **Missing** /solarmallgh/, /privacy/, /cookies/. `lastmod` on 18/32 only; none on home or clinic hub | /sitemap.xml, vercel.json | High |
| Structured data | **No JSON-LD on any page checked** (home, clinic hub, article, verify-quotation, SolarMallGH): no Organization, LocalBusiness, Article, FAQPage, Product, Service, BreadcrumbList | Page fetches | High |
| Clinic hub | `/clinic/` "Featured and recent" renders **no article links in HTML** (client-side list). 22 articles reachable to crawlers mainly via sitemap and a few related links → weak internal linking | /clinic/ fetch | High |
| Articles | Sample (`lithium-vs-lead-acid-batteries-ghana`): ~400–450 body words by estimate vs a "9 minutes" read label; byline "Hover Consult Technical Team" (no named author/reviewer); published 25 Jul 2026, no updated date; **no figures, no sources, no FAQ**; og:image = logo | Article fetch | High (E-E-A-T, AEO) |
| Canonicals | Present on home, clinic, articles, new pages. **Missing** on /verify-quotation.html and /solarmallgh/ | Fetches | Medium |
| SolarMallGH | Single-page app; products, packages, prices live behind hash routes (`#/components`, `#/packages`) → **not indexable**. 168 engineered packages and 39 catalogue items have no crawlable URLs | customer-app/, fetch | High (commercial) |
| Home estimator | Sizes 500 W–3 kW; engineered catalogue starts at 5 kW / 48 V; flyer prices ("From GHS 25,000+") not tied to the BoQ | docs/WEBSITE_AUDIT.md | High (content consistency) |
| Engineering data | 168 packages in `engineering/out/packages_v2.csv`; many carry `UNVERIFIED` checks (e.g. charger current missing) → **cannot be published as technical claims yet** | packages_v2.csv | Constraint |
| Analytics | **None** (no GA4, GTM, Vercel Analytics, pixels). Cookie policy states no analytics and promises consent first. First-party events (`site.event`: estimator first use, Clinic reads, forms) post to Apps Script `Site_Events` — **pending owner paste of Website.gs** | hc-site.js, legal/cookies.body.html, memory | High |
| Lead capture | Forms: technical review, booking, verify quotation (file upload), EV assessment, clinic submission, newsletter; copies reach CRM console once Website.gs is live | hc-site.js | Info |
| Discoverability | Brand query "hoverconsult.com Hover Consult solar Ghana" returned no hoverconsult.com result in one search engine sample (directories, LinkedIn, enfsolar instead). Single sample, not conclusive | Web search | Signal |
| SERP landscape (sample) | Ghana price/sizing queries return news/aggregators (yen.com.gh, myjoyonline, graphic.com.gh), marketplaces (jiji.com.gh), directories (ghanayello, enfsolar) and **AI-built calculator sites on pages.dev** (solardecide, solarsizecalculator, yourwatts-africa) | Web search | Opportunity |
| Tests | `npm test` 15 suites PASS at d1a9072 (unchanged by this phase) | Local run | OK |

## 3. Repository and deployment map

| Asset | Location | Access from here | Role in growth system |
|---|---|---|---|
| `hoverconsult/hovercrm` (public) | `main`; work branch `claude/project-thread-jzhokh` | Read/write | **Implementation home**: build-time SEO layer in `tools/vercel-build.mjs`, new `growth/` content store, tests |
| `hoverconsult/site` (public) | `main`, cloned at build (`SITE_REF`) | **Read-only** (push refused) | Source of corporate pages and 22 Clinic articles; changes applied as build-time transforms, as already done for nav/footer |
| Vercel `hovercrm` (team hoverconsult-6832s-projects) | Git-connected to this repo | Bot comments only; no API access from here | Production (assumed). Preview isolation = automatic per-PR preview deployments |
| Vercel `hovercrm` (questioningbox team) | Quizboxdev/hovercrm initial commit | Read | Not production; candidate preview target if owner wants |
| Apps Script "Hover Consult CRM" | web app `/exec` | Via owner paste | Leads, Site_Events, Website.gs; attribution sink |
| Apps Script "Hover Consult Web" | Separate | None | Site's own JSONP backend (untouched) |
| GitHub Pages copies | hoverconsult.github.io/site, /hovercrm | — | Legacy; must canonicalise to hoverconsult.com to avoid duplicates |
| QuizBox | Vercel projects `quizbox`, `quizbox-app`, `app` | **Repo not in this session's scope** | Out of scope until repo access is granted |

Routes: `/` corporate · `/clinic/*` articles · `/solarmallgh/` PWA (+ `/products|packages|calculator|pay|track|supplier` → go.html, noindex) · `/careers/ /our-work/ /branches/ /privacy/ /cookies/` · `/api/public|crm|health|console` (noindex, no-store) · `/solarmallgh/crm` → staff console. **Private surfaces to keep out of indexes:** /api/*, /solarmallgh/crm, supplier.html, pay/track links with tokens, go.html.

## 4. Architecture decisions (proposed)

| # | Decision | Rationale | Reversal |
|---|---|---|---|
| AD-1 | Implement everything as **build-time layers in hovercrm**; no change to the site repo, no new framework, no CMS | Site repo is read-only; existing build already transforms pages; zero runtime cost | Remove layer; build reverts |
| AD-2 | **Content store** `growth/content/*.md` (front matter: status, author, reviewer, reviewed_at, sources, claims) + `growth/registry.json` | Git = audit trail; PR = expert approval workflow | Delete folder |
| AD-3 | **Publish gate**: build includes only `status: approved` with reviewer + date + every numeric claim sourced to repo data or a cited reference; build fails otherwise | Enforces "no unreviewed AI content", "no invented numbers" | Flag off |
| AD-4 | **Feature flag** `GROWTH_LAYER=off|preview|on` (env var). `preview` = Vercel preview only; `on` needs production authorisation | Production/preview isolation | Set `off` |
| AD-5 | **JSON-LD injected at build** from one source (`growth/entities.json`): Organization, LocalBusiness (head office only; branches hidden until real data), WebSite, Article, BreadcrumbList, FAQPage (only for visible Q&A), Service, Product/Offer only for SolarMallGH items with BoQ price | Single truth; no fabricated reviews/ratings | Flag off |
| AD-6 | **SolarMallGH crawlable pages**: static prerendered `/solarmallgh/p/<package>/` and `/c/<category>/` generated from `customer-app/data/*.json`, linking into the PWA for purchase | Make catalogue indexable without rewriting the app | Delete generated dir |
| AD-7 | **Calculators as static, citable tools** reusing `engineering/engine.py` rules (ported to JS where needed) with visible method + assumptions | Answer-engine extractable; competes with pages.dev calculators | Flag off |
| AD-8 | **Measurement**: Google Search Console + Bing Webmaster (no cookies), Vercel Web Analytics (cookieless) after owner decision, first-party `Site_Events` + UTM/referrer capture into CRM leads; GA4 only with consent banner | Honour current cookie policy | Remove script |
| AD-9 | **AI citation monitoring**: quarterly manual/assisted benchmark of the 25 questions per brand across ChatGPT, Gemini, Perplexity, Copilot, Google AI Overviews, logged to `growth/benchmarks/ai-citations.csv`; results recorded only as observed | No invented citations | — |
| AD-10 | **AI crawler policy** in robots.txt: allow search/answer bots, decide on training bots (owner) | GEO depends on crawl access | Edit robots |

## 5. Implementation plan (provisional phases)

| Phase | Goal | Deliverables | Exit criteria |
|---|---|---|---|
| 0 | Baseline (this document) | Audit, repo map, plan, backlog, opportunity + benchmark sets | Owner review |
| 1 | Measurement foundation | GSC + Bing verified; sitemap fixed; Website.gs live; UTM/referrer on leads; benchmark run #0 | 28 days of GSC data; first real priority re-rank |
| 2 | Technical SEO layer | AD-4 flag, JSON-LD, canonicals, crawlable clinic hub, sitemap with lastmod, robots AI policy, og images, GitHub Pages canonicalisation | Unit + e2e + Rich Results validation pass on preview |
| 3 | Content architecture + approval workflow | `growth/` store, publish gate, templates (pillar, answer page, calculator, comparison, price guide), reviewer registry | Gate rejects unsourced/unapproved content in tests |
| 4 | SolarMallGH indexable catalogue | Static package/category pages, Product/Offer schema from BoQ prices only, internal links to PWA | Pages indexed in GSC |
| 5 | Pillars + calculators | Pricing, design, lithium batteries, quotation verification pillars; 3 calculators | Expert-approved; impressions tracked |
| 6 | Intelligence loop | Monthly competitor/SERP snapshot, quarterly AI benchmark, GSC-driven backlog re-rank, lead attribution report | Report shows leads and revenue by landing page |

**Success metrics (measured, not targeted with invented numbers):** GSC impressions/clicks/indexed pages per cluster; AI benchmark mention + citation rate; qualified leads (CRM status) by landing page; SolarMallGH orders/pay-link completions by source; attributable revenue (paid invoices linked to first-touch page). Baselines are set at the end of Phase 1.

## 6. Prioritised backlog

Priority = commercial impact × evidence readiness × effort, to be re-weighted with GSC data after Phase 1.

| ID | P | Item | Depends on |
|---|---|---|---|
| B-01 | P0 | Owner: verify hoverconsult.com in Google Search Console and Bing Webmaster; grant access | Owner |
| B-02 | P1 | Previews already on (team hoverconsult-6832s-projects). Optional: connect that Vercel account so previews can be inspected and env flags set from here | Owner |
| B-03 | P0 | Paste Website.gs (PR #19) so first-party events/leads reach the CRM | Owner |
| B-04 | P0 | Sitemap: drop /shop.html, add /solarmallgh/, /privacy/, /cookies/, lastmod everywhere (build-time) | — |
| B-05 | P0 | `GROWTH_LAYER` flag + tests scaffold | — |
| B-06 | P0 | Organization + WebSite + LocalBusiness (head office only) JSON-LD | B-05 |
| B-07 | P0 | Crawlable Clinic hub: server-render article list into /clinic/ HTML at build | B-05 |
| B-08 | P0 | Canonicals on verify-quotation and /solarmallgh/; noindex on supplier.html and tokenised pay/track URLs (go.html already noindex) | B-05 |
| B-09 | P1 | Article + BreadcrumbList schema; dateModified; named author/reviewer once registry exists | B-15 |
| B-10 | P1 | Resolve estimator (500 W–3 kW) vs 5 kW/48 V catalogue and flyer prices vs BoQ | Owner decision |
| B-11 | P1 | Static SolarMallGH package/category pages + Product/Offer (BoQ "Recommended GHS" only; FAIL/UNVERIFIED packages excluded) | B-05 |
| B-12 | P1 | UTM + referrer + landing page captured on every form and portal order | B-03 |
| B-13 | P1 | robots.txt AI crawler policy | Owner decision |
| B-14 | P1 | Benchmark run #0 (25 questions × 2 brands × 5 engines), logged as observed | — |
| B-15 | P1 | Reviewer registry: named engineer(s), credentials, review scope | Owner |
| B-16 | P1 | Content store + publish gate + templates | B-05 |
| B-17 | P2 | Pillars and calculators (Section 7) | B-15, B-16 |
| B-18 | P2 | Vercel Web Analytics or consented GA4; cookie policy update | Owner decision |
| B-19 | P2 | GitHub Pages copies: canonical to hoverconsult.com or retire | Owner (site repo) |
| B-20 | P2 | Per-topic og images; Clinic covers (site repo audit item) | — |
| B-21 | P2 | Monthly competitor/SERP snapshot job | B-01 |
| B-22 | P2 | QuizBox: same baseline once its repo is in scope | Repo access |

## 7. Content opportunities (30 per brand)

Validation rule: each item is backed by (a) a data asset in this repo or the business, (b) an observed SERP gap/competitor type, and/or (c) a missing or thin page on the site. **No search volumes are stated because none have been measured.** "Asset" names the evidence source; numeric claims must come only from it.

### 7.1 Hover Consult (hoverconsult.com)

| # | Opportunity (working title) | Cluster | Intent | Type | Asset / evidence | Existing coverage | P |
|---|---|---|---|---|---|---|---|
| H1 | Solar system prices in Ghana: what a 5 kW / 48 V system costs and why | Pricing | Commercial | Pillar | BoQ price book; SERP led by yen.com.gh, jiji | Flyers with untied prices | P1 |
| H2 | Price breakdown of a solar quotation: inverter, battery, PV, protection, labour | Pricing | Commercial | Guide | BoQ line items | None | P1 |
| H3 | Why two solar quotes for "5 kVA" differ by thousands of cedis | Pricing / verify | Commercial | Answer page | Verify-quotation service | Verify article (thin) | P1 |
| H4 | Independent solar quotation review: what we check (checklist) | Verify | Transactional | Service page upgrade | Verify form fields | /verify-quotation.html, no schema | P0 |
| H5 | Red flags in a solar quotation in Ghana | Verify | Commercial | Answer page | Feasibility rule codes (R03 surge etc.) | Partial | P1 |
| H6 | Solar battery backup calculator: hours of backup from load and kWh | Calculators | Tool | Calculator | engine.py backup formula | Home estimator (500 W–3 kW) | P1 |
| H7 | Inverter size calculator: surge and continuous load | Calculators | Tool | Calculator | R03_SURGE rule | Article only | P1 |
| H8 | PV array size calculator for Ghana (daily kWh to kWp) | Calculators | Tool | Calculator | est_daily_generation in packages | None | P2 |
| H9 | How many batteries does a Ghanaian home need (rewrite with worked examples) | Batteries | Informational | Article refresh | packages_v2 usable kWh | Thin article | P1 |
| H10 | Lithium (LiFePO4) vs lead-acid: usable energy, cycles, total cost | Batteries | Commercial | Article refresh + comparison table | Supplier specs (cited datasheets) | Thin article | P1 |
| H11 | 5.12 kWh 48 V lithium battery explained: usable capacity, BMS, expansion | Batteries | Commercial | Answer page | HC-BAT-512-48 spec | None | P1 |
| H12 | Battery BMS communication with inverters: why it matters | Batteries / design | Informational | Article | R12_BMS_COMMS | None | P2 |
| H13 | Why Hover Consult designs start at 5 kW / 48 V | System design | Commercial | Position page | Owner decision 2026-12-14 | None | P1 |
| H14 | Designing solar for load-shedding (dumsor) schedules | System design | Informational | Pillar | grid_window_h in engine | Offloading article | P1 |
| H15 | Grid recharge vs solar recharge: sizing the charger | System design | Informational | Article | R06/R08 rules | None | P2 |
| H16 | Surge loads: fridges, pumps, ACs and inverter sizing | System design | Informational | Article | R03 rule | Inverter article | P2 |
| H17 | Solar for shops and offices: worked sizing examples | System design | Commercial | Article refresh | Package examples | Existing article | P2 |
| H18 | Solar water pumping with VFDs | System design | Commercial | Article refresh | Motor/VFD service | Existing article | P2 |
| H19 | Protection and earthing checklist (SPD, breakers, cable sizing) | Technical support | Informational | Checklist | Protection photo/specs | Fire-prevention article | P2 |
| H20 | Inverter alarm codes and what to do first | Technical support | Support | Answer hub | Report-a-problem categories | None | P1 |
| H21 | Battery draining fast: causes and checks | Technical support | Support | Answer page | Portal ticket types | None | P1 |
| H22 | Annual solar maintenance checklist for Ghana (harmattan dust, heat) | Technical support | Support | Checklist | Harmattan article | Partial | P2 |
| H23 | Ghana solar market brief: equipment price movements and cedi effects | Market intelligence | Informational | Quarterly report | Supplier price book history (only own data) | None | P2 |
| H24 | Import duty and VAT on solar equipment in Ghana (cited GRA/official sources only) | Market intelligence | Informational | Explainer | Official sources required | None | P2 |
| H25 | Net metering and ECG rules for solar homes | Market intelligence | Informational | Explainer | PURC/ECG official docs required | None | P2 |
| H26 | Solar for EV charging in Ghana (refresh) | System design | Commercial | Refresh | Existing page | Existing | P2 |
| H27 | Generator + solar hybrid design | System design | Commercial | Refresh | Existing article | Existing | P2 |
| H28 | Solar for schools and clinics: procurement checklist | Sector | Commercial | Refresh | Existing article | Existing | P2 |
| H29 | How our consultation works and what it costs | Conversion | Transactional | Service page | Booking form | Book page | P1 |
| H30 | Glossary: kW vs kVA vs kWh, DoD, MPPT, BMS | Foundations | Informational | Glossary (DefinedTerm) | — | None | P1 |

### 7.2 SolarMallGH (hoverconsult.com/solarmallgh/)

| # | Opportunity | Cluster | Intent | Type | Asset / evidence | Existing coverage | P |
|---|---|---|---|---|---|---|---|
| S1 | 5 kW / 48 V solar packages: compare by load and backup hours | Packages | Transactional | Category page | packages.json | Hash route only | P0 |
| S2 | One page per engineered package (PASS only), with BoQ price, materials, diagram | Packages | Transactional | Product pages | packages_v2, schematics | None crawlable | P1 |
| S3 | Backup-only (battery + inverter) packages | Packages | Transactional | Category | Type B packages | None | P1 |
| S4 | Battery + solar packages | Packages | Transactional | Category | Type BS packages | None | P1 |
| S5 | Help me choose: package recommender (crawlable intro + tool) | Tools | Tool | Landing page | #/recommend | Hash only | P1 |
| S6 | Lithium batteries for sale in Ghana (category) | Components | Transactional | Category | catalogue.json | Hash only | P1 |
| S7 | Hybrid inverters for sale (category) | Components | Transactional | Category | catalogue.json | Hash only | P1 |
| S8 | Solar panels for sale (category) | Components | Transactional | Category | catalogue.json | Hash only | P1 |
| S9 | Protection devices, cables and accessories | Components | Transactional | Category | catalogue.json | Hash only | P2 |
| S10 | Each component product page (39 items) with spec + stock flag | Components | Transactional | Product pages | equipment_specifications | None | P2 |
| S11 | How buying works: list, invoice, Paystack payment, delivery | Trust | Transactional | Help page | Checkout flow (PR #16/18) | In-app only | P1 |
| S12 | Paying with Paystack: what to expect | Trust | Support | FAQ | Paystack flow | None | P1 |
| S13 | What "engineer-checked" means on SolarMallGH | Trust | Commercial | Explainer | Feasibility rules | Home copy | P1 |
| S14 | Why some designs show "Request a corrected design" | Trust | Commercial | FAQ | FAIL guard | In-app | P2 |
| S15 | Stock status explained (in stock, low, sold out) | Trust | Support | FAQ | supPublicStock_ | In-app | P2 |
| S16 | Installation with your package: who installs and where | Service | Commercial | Service page | Field jobs module | None | P1 (needs owner facts) |
| S17 | Delivery areas and lead times | Service | Commercial | FAQ | **Owner facts needed** | None | P2 |
| S18 | Warranty terms by component | Trust | Commercial | Page | **Supplier warranties needed** | None | P2 |
| S19 | Report a problem / track a repair | Support | Support | Landing page | #/report | Hash only | P1 |
| S20 | Register a system installed by another company | Support | Commercial | Landing page | Portal_Systems | Hash only | P2 |
| S21 | Referral programme: how it works | Acquisition | Commercial | Page | Referrers, commission set by owner | In-app | P2 |
| S22 | Upgrade path: adding batteries or panels to a 5 kW system | Packages | Commercial | Guide | R23 expansion rule | None | P2 |
| S23 | Package for a 2–3 bedroom home (load-based landing) | Packages | Commercial | Landing | Package load bands | None | P1 |
| S24 | Package for a shop / small office | Packages | Commercial | Landing | Package load bands | None | P2 |
| S25 | Package for running a fridge + TV + fans through outages | Packages | Commercial | Landing | Load examples | None | P2 |
| S26 | Wiring diagram for a 5 kW 48 V system (from schematics) | Design | Informational | Resource | schematics/ | In-app | P2 |
| S27 | Price list of solar components (BoQ recommended prices, dated) | Pricing | Commercial | Price page | BoQ "Recommended GHS" | None | P1 |
| S28 | Compare: buying a package vs buying components | Packages | Commercial | Comparison | Both catalogues | None | P2 |
| S29 | Supplier partners: how vendors list stock (B2B) | Vendors | B2B | Page | Supplier portal | supplier.html (private) | P2 |
| S30 | SolarMallGH FAQ hub (FAQPage schema) | Trust | Mixed | FAQ hub | Above answers | None | P1 |

## 8. AI search benchmarking questions (25 per brand)

Protocol: ask each question verbatim in a fresh session on ChatGPT, Gemini, Perplexity, Microsoft Copilot and Google (AI Overview if shown); record date, engine, brand mentioned (Y/N), hoverconsult.com cited (URL), competitors cited, factual accuracy against our approved content. Log: `growth/benchmarks/ai-citations.csv`. **Run #0 not yet performed; no results exist.**

### 8.1 Hover Consult
1. How much does a 5kW solar system cost in Ghana?
2. How do I know if a solar quotation in Ghana is fair?
3. Who can independently review a solar installer's quotation in Accra?
4. What size inverter do I need for a fridge, TV, fans and lights in Ghana?
5. How many batteries do I need for 8 hours of backup in Ghana?
6. Is lithium better than lead-acid for solar in Ghana?
7. How long does a 5kWh lithium battery last on a 500W load?
8. What is the difference between kVA and kW when buying an inverter?
9. Which solar consultants in Ghana design systems before selling equipment?
10. How do I size solar panels for a home in Accra?
11. Can solar run an air conditioner in Ghana?
12. How do I design a solar system around ECG load shedding?
13. What protection devices should a solar installation in Ghana have?
14. Why is my solar battery draining quickly?
15. What does an inverter overload alarm mean and what should I do?
16. How does harmattan affect solar panel output in Ghana?
17. Is solar water pumping worth it for farms in Ghana?
18. How do I combine a generator with solar and batteries?
19. What should a solar installation warranty in Ghana cover?
20. Does Ghana have net metering for home solar?
21. Are there import duties on solar panels in Ghana?
22. How do I prepare for a solar consultation?
23. What is a good solar company for engineering design in Kumasi or Tamale?
24. How much does an independent solar design consultation cost in Ghana?
25. What causes solar system fires in Ghana and how are they prevented?

### 8.2 SolarMallGH
1. Where can I buy a complete 5kW 48V solar package in Ghana?
2. Where can I buy a 5.12kWh lithium battery in Accra?
3. Which online shop in Ghana sells engineer-checked solar packages?
4. What is the price of a 5kW hybrid inverter in Ghana?
5. Where can I buy solar panels online in Ghana and pay with Paystack?
6. Which Ghana solar shops show a wiring diagram with the package?
7. What solar package do I need for a 2 bedroom house in Ghana?
8. What is the cheapest backup system for a shop in Accra?
9. Can I buy solar components and get them installed in Ghana?
10. Where can I report a fault on my solar system in Ghana and track the repair?
11. Is SolarMallGH legit?
12. What is SolarMallGH?
13. Does SolarMallGH deliver outside Accra?
14. What warranty comes with batteries from SolarMallGH?
15. How do I pay for solar equipment online in Ghana?
16. Where can I compare solar packages by backup hours in Ghana?
17. Which solar shop in Ghana shows stock availability online?
18. Can I add more batteries to a 5kW solar system later?
19. Where can I buy surge protection and DC breakers for solar in Ghana?
20. Is it cheaper to buy a solar package or separate components in Ghana?
21. Are there solar referral programmes in Ghana?
22. Where can I register a solar system installed by another company for support?
23. What does "engineer-checked" mean for a solar package?
24. Which Ghana solar shop lists prices openly online?
25. What solar package runs a fridge, TV and fans during dumsor?

## 9. Unresolved dependencies (owner)

1. **Growth Architecture specification** file — needed to align phase numbers and any requirements not covered here.
2. **Search Console + Bing Webmaster** verification and access (B-01) — without it, prioritisation cannot use real performance evidence.
3. **Vercel access** (optional): connect the hoverconsult-6832s-projects account so previews and the `GROWTH_LAYER` env var can be managed from here (B-02).
4. **Website.gs paste** (B-03) and other pending Apps Script pastes.
5. **Named expert reviewer(s)** with credentials for bylines/approval (B-15).
6. **Decisions:** estimator range vs 5 kW platform and flyer prices (B-10); AI crawler policy (B-13); analytics tool and consent (B-18); publish installation, delivery and warranty facts (S16–S18).
7. **QuizBox** repository access, positioning and audience — no QuizBox opportunities or benchmarks were drafted, to avoid inventing product capabilities.
8. Brand list confirmation: this baseline treats Hover Consult and SolarMallGH as the two brands on hoverconsult.com.

## 10. Test results and changes in this phase

- `npm test`: all 15 suites PASS at `main` d1a9072 (run 18 Dec 2026). E2E not run: no code changed.
- Changes: documentation only (`docs/growth/`). No production, configuration, route, data or Apps Script change.
