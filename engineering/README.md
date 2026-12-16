# engineering/ — package database v2 (5kW/48V platform)

**This repository is public: supplier costs are never committed.** They live in `private/supplier_costs.csv` (gitignored; owner copy in the project files under `pricing/private/`). `run_all.sh` builds everything with costs into `private/out/` and `publish_public.py` copies only cost-free files to `out/`.

Internal. Nothing in this folder is customer-facing (the customer builder strips costs, margins and rule codes). See [REPORT.md](REPORT.md) for results, gap analysis and open items.

| Path | What |
|---|---|
| `source/…_v1_HISTORICAL.xlsx` | Unmodified copy of the approved v1 workbook (SHA-256 checked by tests) |
| `build_catalogue.py` → `catalogue/` | Normalised catalogue, per-field spec register (OWNER_CONFIRMED / CATALOGUE_* / CLASS_ONLY / MISSING), supplier references, missing-spec list |
| `rules.json` | `hc.feasibility.rules.v2`: parameters (configurable) and rule IDs |
| `engine.py` | Sizing, feasibility rules, BoQ, commercial checks (pure functions) |
| `regenerate.py` → `out/packages_v2.{csv,json}`, `boq_v2.csv`, `feasibility_findings_v2.csv` | 168 configurations |
| `schematic_v2.py` → `out/schematics/*.svg` | Single-line diagrams drawn from the v2 configs (`hc.schematic.v2`) |
| `build_reports.py` → `private/out/` | Commercial exceptions, missing data, owner questions (private: cite costs) |
| `catalogue/owner_prices.csv` | Owner-confirmed selling prices (override historical refs) |
| `build_workbook.py` → `private/out/Hover_Consult_168_Package_BoQ_v2.2_2026-12-15_DRAFT.xlsx` (not committed) | Pricing workbook: yellow input cells for selling price / unit cost; selling = owner price, else cost × 1.25 (standard markup), else historical; formula margin checks (≥ cost × 1.15) |
| `publish_public.py` → `out/` | Cost-free copy of the build (cost and margin columns dropped) |
| `export_price_config.py` → `apps-script/PackagePriceConfig.gs` | Owner prices + BoQ quantities for live selling prices (`PackagePrices.gs`) |
| `export_rec_config.py` → `apps-script/RecommendationConfig.gs` | Customer-safe config for the Apps Script recommendation engine (`Recommendation.gs`) |
| `../tools/build_customer_packages_v2.py` → `customer-app/data/packages.json` | Solar Mall Route 2 data (no costs, no unapproved prices) |
| `catalogue/approved_package_prices.csv` (optional) | `package_id,residential_ghs,institutional_ghs,status` with status OWNER_APPROVED; only then does a PASS/CONDITIONAL package show a price |

Rebuild everything: `bash engineering/run_all.sh` (Python 3, pandas, openpyxl; needs `private/supplier_costs.csv`).
When datasheets arrive, add the values in `build_catalogue.py` with status `DATASHEET` and a source reference, then re-run. Any status other than MISSING is used by the engine.

New Apps Script files to paste into the live project: `Recommendation.gs`, `RecommendationConfig.gs` (and the updated `CustomerPortal.gs`).
