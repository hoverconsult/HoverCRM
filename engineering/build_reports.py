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


def mk(sell, cost):  # markup on cost; owner rule 14 Dec: selling >= cost x 1.15
    return f'{(sell - cost) / cost:.1%}'

exc = [
    dict(id='CX-01', status='RESOLVED 2026-12-14', severity='COMMERCIAL_EXCEPTION', item='HC-INV-12K48 vs Menshark 12kW (SUP-MEN-011)',
         detail=f'Owner set the 12kW selling price to GHS15,000 (14 Dec). Against the GHS12,500 procurement ref that is a {mk(15000, 12500)} markup on cost (meets the 15% rule). Used by {uses("HC-INV-12K48")} v2 packages. Model equivalence with SUP-MEN-011 still unverified.',
         required_action='Confirm the Menshark 12kW is the unit sold as HC-INV-12K48 (datasheet).'),
    dict(id='CX-02', status='RESOLVED 2026-12-14', severity='PRICE_CONFLICT', item='HC-INV-12K48 vs HC-INV-10K48',
         detail='12kW now GHS15,000 (owner), equal to the 10kW historical GHS15,000. No longer inverted.',
         required_action='Confirm the 10kW selling price (historical, not owner-confirmed) in Price_Inputs.'),
    dict(id='CX-03', status='RESOLVED 2026-12-14', severity='PRICE_CONFLICT', item='HC-BAT-1500-48 15kWh battery',
         detail=f'Owner confirmed GHS24,000 (14 Dec). At that price it is the cheapest kWh, so the engine selects it in {uses("HC-BAT-1500-48")} of 168 packages.',
         required_action='Confirm exact nameplate kWh (datasheet).'),
    dict(id='CX-04', status='OPEN', severity='MARGIN_CHECK', item='HC-PV-630 vs Menshark 630W (SUP-MEN-002)',
         detail=f'Selling ref GHS1,500 (historical) vs procurement GHS1,300 → markup {mk(1500, 1300)} on cost: passes the 15% rule by GHS5 per panel. No v2 package currently uses the 630W panel.',
         required_action='Confirm the 630W selling price in Price_Inputs.'),
    dict(id='CX-05', status='OPEN', severity='MARGIN_CHECK', item='HC-BAT-1500-48 vs Menshark 300Ah (SUP-MEN-004)',
         detail=f'GHS24,000 vs 19,500 → markup {mk(24000, 19500)} (passes) if equivalent. 300Ah at 51.2V would be 15.36kWh, not 15.0kWh: equivalence unproven.',
         required_action='Confirm voltage, chemistry, BMS and nameplate of the supplier battery.'),
    dict(id='CX-06', status='OPEN', severity='MARGIN_CHECK', item='HC-BAT-1024-48 vs Menshark 200Ah (SUP-MEN-003)',
         detail=f'GHS21,000 (historical) vs 16,500 → markup {mk(21000, 16500)} (passes) if the 200Ah unit is 51.2V LiFePO4.',
         required_action='Confirm equivalence and selling price.'),
    dict(id='CX-07', status='OPEN', severity='DATA_CONFLICT', item='Historical Quote Builder vs v1 Catalog',
         detail='Solar Price Guide "Quote Builder" uses 51.2V 200Ah battery GHS18,000 (Catalog 10.24kWh: 21,000), 545W panel GHS1,900, PV profile GHS180 (Catalog 290), DC cable 800 (1,200), AC Protection Board GHS1,200 (Catalog AC Breaker Board GHS120).',
         required_action='Decide which reference is current for each item.'),
    dict(id='CX-08', status='OPEN', severity='DATA_CONFLICT', item='HC-PRO-AC AC Breaker Board GHS120',
         detail='Priced at GHS120 per inverter; a compliant AC board with SPD/changeover costs far more (Quote Builder shows 1,200). Packages may be under-priced on protection.',
         required_action='Price battery DC breaker, AC SPD, ATS, PV isolator and DC SPD (no approved SKUs exist).'),
    dict(id='CX-09', status='OPEN', severity='POLICY', item='Installation pricing',
         detail='v1 applies 20% of materials to every package; historical FSR quotes used a flat GHS2,500. §18 forbids one universal rate.',
         required_action='Approve installation pricing method per package class.'),
    dict(id='CX-10', status='OPEN', severity='POLICY', item='Tax',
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
    dict(id='MD-06', item='Margin policy', impact='RESOLVED 14 Dec: selling price must be at least cost x 1.15 on every line and package (rule C01, Settings!B3). Still missing: the unit cost of most SKUs, so 168 packages show INCOMPLETE in the workbook.',
         needed_from_owner='Unit costs in Price_Inputs column J (yellow cells).'),
]

qs = [
    ('Q01', 'Exact make and model of the 5kW, 10kW and 12kW hybrid inverters you install (datasheets: PV Voc max, MPPT range/current/count, solar/grid/total charge current, surge, parallel units, BMS protocols).', 'Clears R03, R05–R07, R09, R10, R12 for all 168 packages.'),
    ('Q02', 'Exact battery models (5.12, 10.24, 15kWh class): nameplate kWh, BMS continuous discharge/charge A, parallel limit, protocol.', 'Clears R04 (15kWh class), R05, R07, R11, R12.'),
    ('Q03', 'ANSWERED 14 Dec: 15kWh battery = GHS24,000.', 'CX-03 resolved.'),
    ('Q04', 'Read as: 12kW SELLING price GHS15,000, cost stays GHS12,500 (Menshark ref). Correct? And is the Menshark 12kW the same unit as HC-INV-12K48?', 'CX-01: 42 packages use the 12kW unit.'),
    ('Q05', 'May 550W panels be used on 5kW/48V packages? (catalogue note restricts them to 24V systems)', 'Currently excluded from packages.'),
    ('Q06', 'When required PV exceeds the 5kW unit\'s 6.2kW, do you prefer upsizing to 10kW (current engine) or 5kW + supplementary MPPT (needs MPPT datasheet)?', 'Affects inverter in the 5kW-band packages that were upsized.'),
    ('Q07', 'Hours of grid/generator available to recharge after a 24h outage (engine assumes 12h).', 'Drives R06 and inverter upsizing for 24h packages.'),
    ('Q08', 'Margin rule set (cost x 1.15). Still needed: unit costs per SKU and the installation pricing method per package class.', 'Every package stays INCOMPLETE until costs are entered (CX-09).'),
    ('Q09', 'Upload the Supplier Price Book (8 Dec) and the 13-family marketing catalogue.', 'MD-01, MD-02.'),
]

pd.DataFrame(exc).to_csv(f'{OUT}/commercial_exceptions.csv', index=False)
pd.DataFrame(missing).to_csv(f'{OUT}/missing_data.csv', index=False)
pd.DataFrame(qs, columns=['id', 'question', 'why']).to_csv(f'{OUT}/owner_questions.csv', index=False)
print(len(exc), len(missing), len(qs))
