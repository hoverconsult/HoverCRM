# 168-package regeneration on the 5kW/48V platform — v2 DRAFT (13 Dec 2026)

Scope: Master Development Instruction 13 Dec 2026, §5–§19, §28 (product/engineering entities), §31 (schematics), §34 Phases 1–3 and the data part of Phase 4. Nothing here is published to customers.

## 1. Result

| | v1 (historical) | v2 draft |
|---|---|---|
| Package IDs | 168 | Same 168 IDs |
| Inverters used | 1.5kW 24V, 3kW 24V, 5kW, 10kW, 12kW | 5kW ×80, 10kW ×46, 12kW ×42 (all 48V) |
| 24V equipment in packages | 48 packages | 0 (retail/legacy only) |
| Engineering status | "REVIEW" text on all | 112 UNVERIFIED, 56 ENGINEERING_REVIEW_REQUIRED, 0 PASS, 0 FAIL |
| Commercial status | none | 42 COMMERCIAL_EXCEPTION, 92 PRICE_CONFLICT, 34 PENDING_PROCUREMENT_DATA |
| Sum of 168 totals (historical refs) | GHS 27.62m | GHS 28.12m (+1.8%) |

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

CX-01 12kW selling ref GHS12,000 < Menshark 12kW procurement GHS12,500 (42 packages). CX-02 12kW priced below 10kW. CX-03 15kWh battery 24,000 vs 240,000 (selected in most packages because it is the cheapest kWh at 24,000). CX-04–06 indicative hardware GM 13.3% (630W panel), 18.8% (15kWh vs 300Ah), 21.4% (10.24kWh vs 200Ah), all subject to equivalence. CX-07/08 historical Quote Builder prices disagree with the Catalog (AC board 1,200 vs 120 and others). CX-09 installation 20% vs flat 2,500. CX-10 tax rate not verified.

## 5. Missing data (not invented)

- **Supplier Price Book (8 Dec 2026)**: not in project files. Only the 12 references quoted in §16 are loaded.
- **13 package families**: not in project files. No family mapping produced.
- Datasheets for every inverter, battery and panel; prices for protection items; margin policy.

## 6. Tests

`python3 tests/engineering_test.py`: 18/18 pass (§35 items 1–8 and 10, plus regeneration invariants: same IDs, no 24V, nothing auto-approved, 6.2kW ceiling, autonomy, v1 file unchanged by SHA-256).

## 7. Known limits

- Low-load BS packages get 1–2 panels; the MPPT start voltage (MISSING) may force a longer string.
- DC currents computed at 48V (conservative) until exact battery voltage is known.
- Battery choice follows the 15kWh price; if CX-03 resolves to 240,000, re-run `bash engineering/run_all.sh`.
