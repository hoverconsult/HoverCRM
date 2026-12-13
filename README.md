# Hover Consult CRM & Solar Mall

Solar business operating system for Hover Consult (Ghana).

| Folder | What |
|---|---|
| `apps-script/` | Google Apps Script backend (CRM). Validated `APPS_SCRIPT_UPLOAD` set plus `CustomerPortal.gs` (public customer API). |
| `customer-app/` | Solar Mall customer PWA: Buy components, Get a package (materials beside the wiring diagram), Report a problem, Register my system, Refer and earn. Static, hosted on GitHub Pages. |
| `tools/` | `build_customer_data.py`: builds customer-safe price and package JSON from the approved BoQ workbook and feasibility audit. |
| `tests/` | Node unit tests (`npm test`) and a Playwright browser test (`npm run test:e2e`). |
| `docs/` | [Phase 1 setup](docs/PHASE1_SETUP.md) and [Phase 2 setup](docs/PHASE2_SETUP.md): Apps Script paste guides. |

Money is integer pesewas (GHS). Customer pages never include supplier cost, margin or staff entry points.

```
npm test                 # backend + data + helpers
npm run serve            # http://localhost:8765
npm run test:e2e         # with serve running
```
