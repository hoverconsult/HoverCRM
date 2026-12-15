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

sys.path.insert(0, HERE)
from engine import Catalogue  # noqa: E402
C = Catalogue()
if not C.has_private_costs:
    sys.exit('build_reports needs engineering/private/supplier_costs.csv (private supplier costs; not in the repo)')
STD = C.P['STANDARD_MARKUP_ON_COST']
def cost(sku):
    return float(C.procurement_candidate(sku)['procurement_price_ghs'])
def sid(sku):
    return C.procurement_candidate(sku)['supplier_product_id']
def hist(sku):
    return float(C.items[sku]['historical_selling_ref_ghs'])
std = C.standard_price

exc = [
    dict(id='CX-01', status='RESOLVED 2026-12-14', severity='COMMERCIAL_EXCEPTION', item=f'HC-INV-12K48 vs Menshark 12kW ({sid("HC-INV-12K48")})',
         detail=f'Owner set the 12kW selling price to GHS15,000 (14 Dec). Against the GHS{cost("HC-INV-12K48"):,.0f} cost that is a {mk(15000, cost("HC-INV-12K48"))} markup on cost (meets the 15% rule; below the 25% standard, see CX-12). Used by {uses("HC-INV-12K48")} v2 packages. Model equivalence still unverified.',
         required_action='Confirm the Menshark 12kW is the unit sold as HC-INV-12K48 (datasheet).'),
    dict(id='CX-02', status='RESOLVED 2026-12-14', severity='PRICE_CONFLICT', item='HC-INV-12K48 vs HC-INV-10K48',
         detail='12kW now GHS15,000 (owner), equal to the 10kW historical GHS15,000. No longer inverted.',
         required_action='Confirm the 10kW selling price (historical, not owner-confirmed) in Price_Inputs.'),
    dict(id='CX-03', status='RESOLVED 2026-12-14', severity='PRICE_CONFLICT', item='HC-BAT-1500-48 15kWh battery',
         detail=f'Owner confirmed GHS24,000 (14 Dec). At that price it is the cheapest kWh, so the engine selects it in {uses("HC-BAT-1500-48")} of 168 packages.',
         required_action='Confirm exact nameplate kWh (datasheet).'),
    dict(id='CX-04', status='RESOLVED 2026-12-15', severity='MARGIN_CHECK', item=f'HC-PV-630 vs Menshark 630W ({sid("HC-PV-630")})',
         detail=f'Was GHS{hist("HC-PV-630"):,.0f} historical ({mk(hist("HC-PV-630"), cost("HC-PV-630"))} on cost). Now GHS{std("HC-PV-630"):,.0f} at the 25% standard. Used by {uses("HC-PV-630")} v2 packages.',
         required_action='None for price; model equivalence still unverified.'),
    dict(id='CX-05', status='OPEN', severity='MARGIN_CHECK', item=f'HC-BAT-1500-48 vs Menshark 300Ah ({sid("HC-BAT-1500-48")})',
         detail=f'GHS24,000 (owner) vs {cost("HC-BAT-1500-48"):,.0f} → markup {mk(24000, cost("HC-BAT-1500-48"))} (passes 15%, below 25% standard: CX-12) if equivalent. 300Ah at 51.2V would be 15.36kWh, not 15.0kWh: equivalence unproven.',
         required_action='Confirm voltage, chemistry, BMS and nameplate of the supplier battery.'),
    dict(id='CX-06', status='RESOLVED 2026-12-15', severity='MARGIN_CHECK', item=f'HC-BAT-1024-48 vs Menshark 200Ah ({sid("HC-BAT-1024-48")})',
         detail=f'Was GHS{hist("HC-BAT-1024-48"):,.0f} historical ({mk(hist("HC-BAT-1024-48"), cost("HC-BAT-1024-48"))} on cost). Now GHS{std("HC-BAT-1024-48"):,.0f} at the 25% standard. Used by {uses("HC-BAT-1024-48")} v2 packages. Equivalent only if the 200Ah unit is 51.2V LiFePO4.',
         required_action='Confirm equivalence (datasheet).'),
    dict(id='CX-07', status='OPEN', severity='DATA_CONFLICT', item='Historical Quote Builder vs v1 Catalog',
         detail='Solar Price Guide "Quote Builder" uses 51.2V 200Ah battery GHS18,000 (Catalog 10.24kWh: 21,000), 545W panel GHS1,900, PV profile GHS180 (Catalog 290), DC cable 800 (1,200), AC Protection Board GHS1,200 (Catalog AC Breaker Board GHS120).',
         required_action='Decide which reference is current for each item.'),
    dict(id='CX-08', status='OPEN', severity='DATA_CONFLICT', item='HC-PRO-AC AC Breaker Board GHS120',
         detail='Priced at GHS120 per inverter; a compliant AC board with SPD/changeover costs far more (Quote Builder shows 1,200). Packages may be under-priced on protection.',
         required_action='15 Dec: AC SPD, DC SPD and ATS now priced from Menshark cost at 25%. Still unpriced: battery DC breaker (rating per bank; Menshark MCCB 125/160/200A candidates), PV isolator, busbar. HC-PRO-AC (GHS120) equals the Menshark 12-way box cost.'),
    dict(id='CX-09', status='OPEN', severity='POLICY', item='Installation pricing',
         detail='v1 applies 20% of materials to every package; historical FSR quotes used a flat GHS2,500. §18 forbids one universal rate.',
         required_action='Approve installation pricing method per package class.'),
    dict(id='CX-10', status='OPEN', severity='POLICY', item='Tax',
         detail='Historical guide uses VAT 15% + NHIL 2.5% + GETFund 2.5% = 20%; v1 Settings keeps tax at 0. Current applicable rate not verified.',
         required_action='Confirm current GRA tax treatment before any customer quotation.'),
    dict(id='CX-11', status='OPEN', severity='POLICY', item='VAT basis of Menshark costs',
         detail=f'The 15 Dec list does not say whether costs include VAT. Selling prices here are cost × {1 + STD:.2f}. If costs exclude VAT and the VAT is not recoverable, the real cost is about 20% higher and the 25% markup falls to about 4% (1.25 ÷ 1.20); owner-confirmed 12kW (15,000 vs {cost("HC-INV-12K48") * 1.2:,.0f}) and 15kWh (24,000 vs {cost("HC-BAT-1500-48") * 1.2:,.0f}) would be at or near cost.',
         required_action='Confirm whether Menshark prices include VAT and whether Hover Consult recovers input VAT.'),
    dict(id='CX-12', status='OPEN', severity='PRICE_CONFLICT', item='Owner-confirmed prices below the 25% standard',
         detail='; '.join(f'{s}: confirmed GHS{float(C.owner_prices[s]["selling_price_ghs"]):,.0f} vs standard GHS{std(s):,.0f} ({mk(float(C.owner_prices[s]["selling_price_ghs"]), cost(s))} on cost)'
                          for s in sorted(C.owner_prices) if std(s) is not None) + '. Confirmed prices are kept; packages use them.',
         required_action='Keep the confirmed prices, or delete them from owner_prices.csv to move these SKUs to the 25% standard.'),
    dict(id='CX-13', status='OPEN', severity='PRICE_CHANGE', item=f'HC-INV-5K48 priced from Growatt 5kW ({sid("HC-INV-5K48")})',
         detail=f'Historical GHS{hist("HC-INV-5K48"):,.0f} ({mk(hist("HC-INV-5K48"), cost("HC-INV-5K48"))} on cost) replaced by GHS{std("HC-INV-5K48"):,.0f} at 25%. Used by {uses("HC-INV-5K48")} v2 packages, so their totals fall. Growatt 5kW must also meet the owner-confirmed 6.2kW PV input.',
         required_action='Confirm the Growatt 5kW is the unit sold as HC-INV-5K48, or type a selling price in Price_Inputs!H.'),
]

missing = [
    dict(id='MD-01', item='Hover_Consult_Supplier_Price_Book_Updated.xlsx (8 Dec 2026)',
         impact='Not in project files. The 15 Dec Menshark list (70 items) is loaded, but without supplier codes, models, stock, lead times or warranties. Accessory lots (cables, clamps, MC4, lugs) are priced per lot in the BoQ and per piece/metre by Menshark, so their cost is still unknown.',
         needed_from_owner='Upload the workbook, or give per-lot quantities for accessory allowances.'),
    dict(id='MD-02', item='Approved 13-family customer-facing package catalogue',
         impact='Not in project files. Only "Hover SolarBalance" and "Hover SolarBalance Pro" are named (instruction §14) with no specs or prices. No family mapping produced; nothing invented.',
         needed_from_owner='Upload the marketing catalogue: names, descriptions, base configs, approved starting prices.'),
    dict(id='MD-03', item='Equipment datasheets (all inverters, batteries, panels)',
         impact='124 mandatory spec fields MISSING (see Missing_Specs). Every package is at best UNVERIFIED.',
         needed_from_owner='Manufacturer + model + datasheet PDF for each SKU actually stocked.'),
    dict(id='MD-04', item='Hover_Consult_Solar_Price_Guide.xlsx (non-"Approved" version named in §3)',
         impact='Only the "_Approved" guide exists in project files; used as historical reference.', needed_from_owner='Confirm the Approved guide is the one meant, or upload the other.'),
    dict(id='MD-05', item='Prices for protection items', impact='AC/DC SPD and ATS priced from Menshark cost (15 Dec). Battery DC breaker, PV isolator and busbar still listed in every BoQ at no price.',
         needed_from_owner='Battery DC breaker rating per bank size, PV isolator and busbar SKUs and costs.'),
    dict(id='MD-06', item='Margin policy', impact='RESOLVED: minimum cost x 1.15 (14 Dec, Settings!B3); standard cost x 1.25 (15 Dec, Settings!B4). Still missing: unit cost of SKUs without a Menshark match (5.12kWh battery, 10kW inverter, 600W/720W panels, accessory lots), so packages show INCOMPLETE.',
         needed_from_owner='Unit costs in Price_Inputs column J (yellow cells).'),
]

qs = [
    ('Q01', 'Exact make and model of the 5kW, 10kW and 12kW hybrid inverters you install (datasheets: PV Voc max, MPPT range/current/count, solar/grid/total charge current, surge, parallel units, BMS protocols).', 'Clears R03, R05–R07, R09, R10, R12 for all 168 packages.'),
    ('Q02', 'Exact battery models (5.12, 10.24, 15kWh class): nameplate kWh, BMS continuous discharge/charge A, parallel limit, protocol.', 'Clears R04 (15kWh class), R05, R07, R11, R12.'),
    ('Q03', 'ANSWERED 14 Dec: 15kWh battery = GHS24,000.', 'CX-03 resolved.'),
    ('Q04', f'Read as: 12kW SELLING price GHS15,000, cost stays GHS{cost("HC-INV-12K48"):,.0f} (Menshark ref). Correct? And is the Menshark 12kW the same unit as HC-INV-12K48?', 'CX-01: 42 packages use the 12kW unit.'),
    ('Q05', 'May 550W panels be used on 5kW/48V packages? (catalogue note restricts them to 24V systems)', 'Currently excluded from packages.'),
    ('Q06', 'When required PV exceeds the 5kW unit\'s 6.2kW, do you prefer upsizing to 10kW (current engine) or 5kW + supplementary MPPT (needs MPPT datasheet)?', 'Affects inverter in the 5kW-band packages that were upsized.'),
    ('Q07', 'Hours of grid/generator available to recharge after a 24h outage (engine assumes 12h).', 'Drives R06 and inverter upsizing for 24h packages.'),
    ('Q08', 'Margin rules set (minimum cost x 1.15, standard cost x 1.25). Still needed: costs for SKUs with no Menshark match and the installation pricing method per package class.', 'Every package stays INCOMPLETE until costs are entered (CX-09).'),
    ('Q10', 'Do the Menshark prices (15 Dec) include VAT, and do you recover input VAT?', 'CX-11: decides whether the 25% markup is real.'),
    ('Q11', f'Keep 15kWh at GHS24,000 and 12kW at GHS15,000, or move them to the 25% standard ({std("HC-BAT-1500-48"):,.0f} and {std("HC-INV-12K48"):,.0f})?', 'CX-12.'),
    ('Q12', f'Is the Growatt 5kW (cost {cost("HC-INV-5K48"):,.0f}) the 5kW inverter you sell? At 25% it prices at {std("HC-INV-5K48"):,.0f} instead of the historical {hist("HC-INV-5K48"):,.0f}.', 'CX-13.'),
    ('Q09', 'Upload the Supplier Price Book (8 Dec) and the 13-family marketing catalogue.', 'MD-01, MD-02.'),
]

pd.DataFrame(exc).to_csv(f'{OUT}/commercial_exceptions.csv', index=False)
pd.DataFrame(missing).to_csv(f'{OUT}/missing_data.csv', index=False)
pd.DataFrame(qs, columns=['id', 'question', 'why']).to_csv(f'{OUT}/owner_questions.csv', index=False)
print(len(exc), len(missing), len(qs))
