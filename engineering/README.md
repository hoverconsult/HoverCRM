# engineering/ — package database v2 (5kW/48V platform)

Internal. Nothing in this folder is customer-facing. See [REPORT.md](REPORT.md) for results, gap analysis and open items.

| Path | What |
|---|---|
| `source/…_v1_HISTORICAL.xlsx` | Unmodified copy of the approved v1 workbook (SHA-256 checked by tests) |
| `build_catalogue.py` → `catalogue/` | Normalised catalogue, per-field spec register (OWNER_CONFIRMED / CATALOGUE_* / CLASS_ONLY / MISSING), supplier references, missing-spec list |
| `rules.json` | `hc.feasibility.rules.v2`: parameters (configurable) and rule IDs |
| `engine.py` | Sizing, feasibility rules, BoQ, commercial checks (pure functions) |
| `regenerate.py` → `out/packages_v2.{csv,json}`, `boq_v2.csv`, `feasibility_findings_v2.csv` | 168 configurations |
| `schematic_v2.py` → `out/schematics/*.svg` | Single-line diagrams drawn from the v2 configs (`hc.schematic.v2`) |
| `build_reports.py` | Commercial exceptions, missing data, owner questions |
| `build_workbook.py` → `out/Hover_Consult_168_Package_BoQ_v2_2026-12-13_DRAFT.xlsx` | Versioned workbook; totals are formulas over the BoQ sheet |

Rebuild everything: `bash engineering/run_all.sh` (Python 3, pandas, openpyxl).
When datasheets arrive, add the values in `build_catalogue.py` with status `DATASHEET` and a source reference, then re-run. Any status other than MISSING is used by the engine.
