#!/usr/bin/env python3
"""Commercial exceptions, missing-data register and owner questions for the v2 regeneration.
Facts are taken from the v1 workbook, the historical Solar Price Guide and the 13 Dec 2026 instruction;
nothing is assumed beyond what each row states.

usage: python3 engineering/build_reports.py <out_dir>
"""
import csv
import os
import sys

import pandas as pd

OUT = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
pk = pd.read_csv(f'{OUT}/packages_v2.csv')
boq = pd.read_csv(f'{OUT}/boq_v2.csv')
def uses(sku):
    return boq.loc[boq.sku == sku, 'package_id'].nunique()
def gm(sell, cost):
    return f'{(sell - cost) / sell:.1%}'

exc = [
    dict(id='CX-01', severity='COMMERCIAL_EXCEPTION', item='HC-INV-12K48 vs Menshark 12kW (SUP-MEN-011)',
         detail=f'Historical selling ref GHS12,000 is below 8 Dec procurement ref GHS12,500 (GM {gm(12000, 12500)} if equivalent). Used by {uses("HC-INV-12K48")} v2 packages.',
         required_action='Confirm model equivalence and set an approved selling price before any 12kW package is priced.'),
    dict(id='CX-02', severity='PRICE_CONFLICT', item='HC-INV-12K48 (12,000) vs HC-INV-10K48 (15,000)',
         detail='Larger inverter priced below smaller one in the v1 catalogue.',
         required_action='Confirm both selling prices.'),
    dict(id='CX-03', severity='PRICE_CONFLICT', item='HC-BAT-1500-48 15kWh battery',
         detail=f'v1 Readme records GHS24,000 (provisional, "confirmed 30 Nov") vs GHS240,000 on the historical Dashboard. At 24,000 it is the cheapest kWh, so the engine selects it in {uses("HC-BAT-1500-48")} of 168 packages.',
         required_action='Confirm price and exact nameplate kWh. If 24,000 is wrong, re-run: selection shifts to 10.24kWh/5.12kWh modules.'),
    dict(id='CX-04', severity='LOW_MARGIN_REVIEW', item='HC-PV-630 vs Menshark 630W (SUP-MEN-002)',
         detail=f'Selling ref GHS1,500 vs procurement GHS1,300 → hardware GM {gm(1500, 1300)} before installation, transport and fees.',
         required_action='Set minimum margin policy; confirm 630W selling price.'),
    dict(id='CX-05', severity='LOW_MARGIN_REVIEW', item='HC-BAT-1500-48 vs Menshark 300Ah (SUP-MEN-004)',
         detail=f'GHS24,000 vs 19,500 → GM {gm(24000, 19500)} if equivalent. 300Ah at 51.2V would be 15.36kWh, not 15.0kWh: equivalence unproven.',
         required_action='Confirm voltage, chemistry, BMS and nameplate of the supplier battery.'),
    dict(id='CX-06', severity='LOW_MARGIN_REVIEW', item='HC-BAT-1024-48 vs Menshark 200Ah (SUP-MEN-003)',
         detail=f'GHS21,000 vs 16,500 → GM {gm(21000, 16500)} if the 200Ah unit is 51.2V LiFePO4.',
         required_action='Confirm equivalence.'),
    dict(id='CX-07', severity='DATA_CONFLICT', item='Historical Quote Builder vs v1 Catalog',
         detail='Solar Price Guide "Quote Builder" uses 51.2V 200Ah battery GHS18,000 (Catalog 10.24kWh: 21,000), 545W panel GHS1,900, PV profile GHS180 (Catalog 290), DC cable 800 (1,200), AC Protection Board GHS1,200 (Catalog AC Breaker Board GHS120).',
         required_action='Decide which reference is current for each item.'),
    dict(id='CX-08', severity='DATA_CONFLICT', item='HC-PRO-AC AC Breaker Board GHS120',
         detail='Priced at GHS120 per inverter; a compliant AC board with SPD/changeover costs far more (Quote Builder shows 1,200). Packages may be under-priced on protection.',
         required_action='Price battery DC breaker, AC SPD, ATS, PV isolator and DC SPD (no approved SKUs exist).'),
    dict(id='CX-09', severity='POLICY', item='Installation pricing',
         detail='v1 applies 20% of materials to every package; historical FSR quotes used a flat GHS2,500. §18 forbids one universal rate.',
         required_action='Approve installation pricing method per package class.'),
    dict(id='CX-10', severity='POLICY', item='Tax',
         detail='Historical guide uses VAT 15% + NHIL 2.5% + GETFund 2.5% = 20%; v1 Settings keeps tax at 0. Current applicable rate not verified.',
         required_action='Confirm current GRA tax treatment before any customer quotation.'),
]

missing = [
    dict(id='MD-01', item='Hover_Consult_Supplier_Price_Book_Updated.xlsx (8 Dec 2026)',
         impact='Not in project files. Only the 12 references quoted in instruction §16 are loaded; no supplier codes, models, stock, lead times, warranties or accessory costs. Gross margin cannot be computed for any complete package.',
         needed_from_owner='Upload the workbook.'),
    dict(id='MD-02', item='Approved 13-family customer-facing package catalogue',
         impact='Not in project files. Only "Hover SolarBalance" and "Hover SolarBalance Pro" are named (instruction §14) with no specs or prices. No family mapping produced; nothing invented.',
         needed_from_owner='Upload the marketing catalogue: names, descriptions, base configs, approved starting prices.'),
    dict(id='MD-03', item='Equipment datasheets (all inverters, batteries, panels)',
         impact='124 mandatory spec fields MISSING (see Missing_Specs). Every package is at best UNVERIFIED.',
         needed_from_owner='Manufacturer + model + datasheet PDF for each SKU actually stocked.'),
    dict(id='MD-04', item='Hover_Consult_Solar_Price_Guide.xlsx (non-"Approved" version named in §3)',
         impact='Only the "_Approved" guide exists in project files; used as historical reference.', needed_from_owner='Confirm the Approved guide is the one meant, or upload the other.'),
    dict(id='MD-05', item='Prices for protection items', impact='Battery DC breaker, AC/DC SPD, ATS, PV isolator, busbar listed in every BoQ at no price.',
         needed_from_owner='Approved SKUs and prices.'),
    dict(id='MD-06', item='Margin policy', impact='No minimum gross margin defined, so LOW_MARGIN items cannot be judged.',
         needed_from_owner='Minimum and target gross margin by category / package.'),
]

qs = [
    ('Q01', 'Exact make and model of the 5kW, 10kW and 12kW hybrid inverters you install (datasheets: PV Voc max, MPPT range/current/count, solar/grid/total charge current, surge, parallel units, BMS protocols).', 'Clears R03, R05–R07, R09, R10, R12 for all 168 packages.'),
    ('Q02', 'Exact battery models (5.12, 10.24, 15kWh class): nameplate kWh, BMS continuous discharge/charge A, parallel limit, protocol.', 'Clears R04 (15kWh class), R05, R07, R11, R12.'),
    ('Q03', 'Is the 15kWh battery GHS24,000 or GHS240,000?', 'Changes battery choice in most packages (CX-03).'),
    ('Q04', 'Is the Menshark 12kW (GHS12,500 cost) the same unit as HC-INV-12K48, and what is the approved 12kW selling price?', 'CX-01: 42 packages use the 12kW unit.'),
    ('Q05', 'May 550W panels be used on 5kW/48V packages? (catalogue note restricts them to 24V systems)', 'Currently excluded from packages.'),
    ('Q06', 'When required PV exceeds the 5kW unit\'s 6.2kW, do you prefer upsizing to 10kW (current engine) or 5kW + supplementary MPPT (needs MPPT datasheet)?', 'Affects inverter in the 5kW-band packages that were upsized.'),
    ('Q07', 'Hours of grid/generator available to recharge after a 24h outage (engine assumes 12h).', 'Drives R06 and inverter upsizing for 24h packages.'),
    ('Q08', 'Minimum gross margin per category and the installation pricing method per package class.', 'Needed for commercial approval (CX-04 to CX-06, CX-09).'),
    ('Q09', 'Upload the Supplier Price Book (8 Dec) and the 13-family marketing catalogue.', 'MD-01, MD-02.'),
]

pd.DataFrame(exc).to_csv(f'{OUT}/commercial_exceptions.csv', index=False)
pd.DataFrame(missing).to_csv(f'{OUT}/missing_data.csv', index=False)
pd.DataFrame(qs, columns=['id', 'question', 'why']).to_csv(f'{OUT}/owner_questions.csv', index=False)
print(len(exc), len(missing), len(qs))
