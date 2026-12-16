# 168-package regeneration on the 5kW/48V platform — v2.2 DRAFT (15 Dec 2026)

## v2.2 changes (15 Dec 2026)

- **Menshark cost list loaded**: all 70 items from the owner's 15 Dec list (plus the 8 Dec RT 6kW ref). Item list in `catalogue/supplier_products.csv`; the **costs are private** (`engineering/private/supplier_costs.csv`, gitignored; owner copy in project files `pricing/private/`) because this repository is public. VAT basis NOT stated (CX-11).
- **Standard markup 25% on cost** (owner decision, 15 Dec; `rules.json` STANDARD_MARKUP_ON_COST, Settings!B4). Price order: owner-confirmed → cost × 1.25 (rounded to the cedi) → historical v1 reference. The 15% minimum stays as the floor.
- **Costs mapped to 9 SKUs** (identical nominal rating only; equivalence UNVERIFIED): 15kWh ← 48V 300Ah, 10kWh ← 48V 200Ah, 630W ← 630W, 12kW ← Menshark 12kW, 5kW ← Growatt 5kW, AC SPD, DC SPD, ATS ← ATS 63A single phase.
- **Price changes**: 5kW inverter 9,000 → 7,250 (CX-13); 10kWh battery 21,000 → 20,625; 630W 1,500 → 1,625; AC SPD 175, DC SPD 175, ATS 313 (were unpriced). Kept (owner-confirmed, CX-12): 15kWh 24,000 (standard 24,375), 12kW 15,000 (standard 15,625).
- **Package totals (incl. 20% installation)**: 80 packages on the 5kW inverter fall by GHS1,304–2,414; 88 packages on 10/12kW rise by GHS586 (backup) or 796 (solar) for the newly priced SPD/ATS. No equipment selection changed. 26/26 engineering tests pass; workbook 0 formula errors.
- Still unpriced: battery DC breaker, PV isolator, busbar. Still no cost: 5.12kWh battery, 10kW inverter, 600W/720W panels, accessory lots (Menshark sells per piece/metre).


## v2.1 changes (14 Dec 2026)

- **Owner prices** (`catalogue/owner_prices.csv`, OWNER_CONFIRMED): 15kWh battery GHS24,000; 12kW inverter selling GHS15,000 (read as the selling price; its supplier cost reference is in the private cost file). CX-01, CX-02, CX-03 resolved.
- **15% rule** (C01_MIN_MARKUP, `rules.json` MIN_MARKUP_ON_COST 0.15): selling ≥ cost × 1.15 on every line and every package. Engine flags MARGIN_BELOW_MIN; workbook checks each line and package with formulas.
- **Pricing workbook** (v2.2 now built to `engineering/private/out/`, not committed, because it holds costs): Price_Inputs (one row per SKU; yellow = type your selling price or unit cost), BoQ (all 2,548 lines; pale-yellow line override where the price is doubtful), Packages (formula totals, lines below 15%, margin check PASS/FAIL/INCOMPLETE). 17,112 formulas, 0 errors. All 168 packages are INCOMPLETE until unit costs are entered: only 4 SKUs have a supplier cost reference.
- **Rules R18–R24** (14 Dec architecture revision): package minimum inverter/battery/48V architecture, retail exemption (R21, warning only), charger-driven inverter selection (R22), expansion readiness (R23, bounded, never "unlimited"), specification provenance (R24: MANUFACTURER_VERIFIED / OWNER_CONFIRMED / OWNER_CATALOGUE / ENGINEERING_ASSUMPTION / UNKNOWN).
- **Larger inverter list** `out/packages_requiring_larger_inverter.csv`: 62 packages (25 upsized above their band for charging or PV, 25 where even 12kW cannot cover charging/PV, 12 loads above the 9.6kW band).
- **Apps Script** `Recommendation.gs` + generated `RecommendationConfig.gs`: port of the engine for Solar Mall Route 3 (`portal.recommend`); matches the Python engine on all 168 configs (`tests/recommendation.test.js`). Contains ratings and selling-price ranks only; no costs or margins.
- **Solar Mall routing**: Route 1 components (full catalogue incl. 24V, warning when a list mixes 24V and 48V); Route 2 engineered 5kW/48V packages only, no price until approved (`catalogue/approved_package_prices.csv`, none yet), customer diagrams without internal status; Route 3 Help me choose. Package requests go in as kind ENGINEERED with no estimate.


Scope: Master Development Instruction 13 Dec 2026, §5–§19, §28 (product/engineering entities), §31 (schematics), §34 Phases 1–3 and the data part of Phase 4. Nothing here is published to customers.

## 1. Result

| | v1 (historical) | v2 draft |
|---|---|---|
| Package IDs | 168 | Same 168 IDs |
| Inverters used | 1.5kW 24V, 3kW 24V, 5kW, 10kW, 12kW | 5kW ×80, 10kW ×46, 12kW ×42 (all 48V) |
| 24V equipment in packages | 48 packages | 0 (retail/legacy only) |
| Engineering status | "REVIEW" text on all | 112 UNVERIFIED, 56 ENGINEERING_REVIEW_REQUIRED, 0 PASS, 0 FAIL |
| Commercial status | none | 168 PENDING_PRICE_AND_COST_DATA (v2.1; no line below 15% where cost is known) |
| Sum of 168 totals (historical refs + owner prices) | GHS 27.62m | GHS 28.27m (+2.3%) |

No package can PASS: only three equipment facts are owner-confirmed (5kW AC, 48V class, 6.2kW max PV). Every package lists the datasheet thresholds it must meet (discharge A, grid-charge A, solar-charge A).

Equipment changed in 115/168 packages. Small loads carry the cost of the platform rule: 500W–1,500W packages rise on average 29% (B) and 21% (BS), up to +93% (HC-500-8H-B: GHS20,604 → 39,804, 1.5kW + 7.2kWh 24V becomes 5kW + 10.24kWh 48V, because no single 48V module between 5.12 and 10.24kWh exists). 2,000W and above move by −6% to +6%.

25 packages were upsized from their §8 band because required charge power or PV exceeded what the band inverter can carry (e.g. HC-4000-24H-B needs 8.9kW of recharge in a 12h grid window → 10kW). Review drivers: R11 battery parallel >4 modules (54), R13 outside single-inverter envelope (37), R06 recharge power > 12kW (8).

## 2. Gap analysis (Phase 1, product/engineering/commercial data only)

| Area | Existing | Gap / conflict | Action in this PR |
|---|---|---|---|
| Package architecture | v1 uses 1.5kW/3kW 24V for 500–1,500W | Violates §5 minimum | Regenerated on 5kW/48V + 5.12kWh |
| Equipment records | One generic row per SKU, no make/model | §6 needs generic class vs supplier model split | `catalogue/equipment_catalogue.csv` + `supplier_products.csv` kept separate |
| Specs | Prior audit used ASSUMED_TYPICAL values | §6.2 forbids invented specs | Spec register with status per field; 124 mandatory fields MISSING |
| Rules | R01–R11 (WARN/FAIL) | §12 statuses, policy rules, unknown ≠ pass | `rules.json` v2: P01–P04, R01–R14, five statuses |
| PV sizing | Solar day only; arrays could exceed MPPT | §7 6.2kW ceiling; never shrink array | Ceiling enforced on 5kW; upsizes inverter instead |
| 24h systems | Daily balance | §11 time-based simulation | Hourly 3-day simulation for 24h BS |
| BoQ | Allowance lots; no battery DC breaker/SPD/ATS/PV isolator | §19 | Allowance rules reproduced exactly (verified on all 168 v1 BoQs); protection items listed unpriced |
| Prices | Single "Recommended" column = selling ref | §16/§18 need procurement vs selling split | Labelled HISTORICAL_SELLING_REFERENCE; 4 supplier refs mapped as UNVERIFIED candidates |
| Live CRM `Pricing.gs` | Validates exactly 33 SKUs / 1,774 BoQ lines | v2 has 39 SKUs (6 unpriced placeholders) and different line counts: importing v2 into the live sheet would fail validation | Not imported. Migration step needed after approval |
| Customer app `packages.json` | Built from v1 (still shows 24V packages) | Contradicts §5 once v2 is approved | Not changed (no publishing). Rebuild after approval |

## 3. Method

- Battery nominal = load × hours ÷ (0.8 × 0.9), minimum 5.12kWh; identical 48V modules, least historical-reference cost.
- Inverter: §8 band, then upsized if required charge power exceeds the rating (planning screen, configurable) or required PV exceeds the confirmed 6.2kW (5kW) or 1.3× AC (others, screen). Above 12kW need → ENGINEERING_REVIEW_REQUIRED.
- PV (BS): energy drawn from battery ÷ (4.5 PSH × 0.75); 24h: full day load ÷ efficiency, then hourly simulation. Daytime load deducted before battery replenishment (`charging_audit`). Panel: least cost of 600/630/720W within the confirmed limit. 550W excluded (catalogue note limits it to 24V systems).
- Assumptions and screens are in `rules.json` → workbook Settings sheet.

## 4. Commercial exceptions (detail in workbook)

Resolved 14 Dec: CX-01 (12kW now GHS15,000, above cost × 1.15), CX-02 (12kW no longer below 10kW), CX-03 (15kWh = 24,000; selected in 134 packages). Open: CX-04–06 markups on the 630W panel, 15kWh (vs 300Ah) and 10.24kWh (vs 200Ah) all pass 15% but equivalence is unproven (figures in the private build); CX-07/08 historical Quote Builder prices disagree with the Catalog (AC board 1,200 vs 120 and others); CX-09 installation 20% vs flat 2,500; CX-10 tax rate not verified.

## 5. Missing data (not invented)

- **Supplier Price Book (8 Dec 2026)**: not in project files. Only the 12 references quoted in §16 are loaded.
- **13 package families**: not in project files. No family mapping produced.
- Datasheets for every inverter, battery and panel; prices for protection items; unit costs for all but 4 SKUs (margin rule itself is now set: cost × 1.15).

## 6. Tests

`python3 tests/engineering_test.py`: 23/23 pass (§35 items 1–8 and 10, 12kW margin pass/fail, R21 retail, R18–R24 present, regeneration invariants incl. no line below 15% markup and v1 file unchanged by SHA-256). `node tests/recommendation.test.js`: Apps Script engine = Python engine on 168/168.

## 7. Known limits

- Low-load BS packages get 1–2 panels; the MPPT start voltage (MISSING) may force a longer string.
- DC currents computed at 48V (conservative) until exact battery voltage is known.
- Battery choice follows selling price per kWh; change a price in `catalogue/owner_prices.csv` and re-run `bash engineering/run_all.sh`.
- Live Apps Script still prices from v1 (Pricing.gs, 33 SKUs). Route 2 therefore shows no package price; approved package prices need a pricing migration first.

## Private data

This repository is public. Supplier costs, cost-based margins, commercial exceptions, owner questions, missing-data notes, engineering test output and the costed workbook are built to `engineering/private/out/` by `engineering/run_all.sh` (needs `engineering/private/supplier_costs.csv`) and are not committed. `engineering/publish_public.py` copies only the cost-free files to `engineering/out/`. Costs were removed from current files on 15 Dec 2026; earlier commits still contain them.
