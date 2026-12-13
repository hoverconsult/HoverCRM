#!/usr/bin/env python3
"""Build the versioned v2 package workbook (new file; the v1 workbook is never modified).

usage: python3 engineering/build_workbook.py <out_dir> <v1_sha256>
"""
import csv
import json
import os
import sys

import pandas as pd
from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

OUT, V1SHA = sys.argv[1], sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
CATD = os.path.join(HERE, 'catalogue')
pk = pd.read_csv(f'{OUT}/packages_v2.csv')
boq = pd.read_csv(f'{OUT}/boq_v2.csv')
fd = pd.read_csv(f'{OUT}/feasibility_findings_v2.csv')
cat = pd.read_csv(f'{CATD}/equipment_catalogue.csv')
spec = pd.read_csv(f'{CATD}/equipment_specifications.csv')
sup = pd.read_csv(f'{CATD}/supplier_products.csv')
rules = json.load(open(os.path.join(HERE, 'rules.json')))
exc = pd.read_csv(f'{OUT}/commercial_exceptions.csv')
md = pd.read_csv(f'{OUT}/missing_data.csv')
oq = pd.read_csv(f'{OUT}/owner_questions.csv')

AR = 'Arial'
NAVY, GOLD = '071B31', 'F5B91B'
HFONT = Font(name=AR, bold=True, color='FFFFFF'); HFILL = PatternFill('solid', fgColor=NAVY)
BODY = Font(name=AR, size=10); BOLD = Font(name=AR, bold=True, size=10); BLUE_IN = Font(name=AR, size=10, color='0000FF')
YEL = PatternFill('solid', fgColor='FFFF00')
FILLS = {'PASS': 'D4EDDA', 'CONDITIONAL': 'FFF3CD', 'UNVERIFIED': 'FFF3CD', 'ENGINEERING_REVIEW_REQUIRED': 'FCE4D6',
         'FAIL': 'F8D7DA', 'MISSING': 'F8D7DA', 'COMMERCIAL_EXCEPTION': 'F8D7DA', 'PRICE_CONFLICT': 'FCE4D6',
         'OWNER_CONFIRMED': 'D4EDDA'}
thin = Border(bottom=Side(style='thin', color='DDDDDD'))
GHS = '#,##0;(#,##0);-'

wb = Workbook(); wb.remove(wb.active)

def sheet(name, df, widths=None, wrap=(), status_cols=(), freeze='B2'):
    ws = wb.create_sheet(name)
    for j, c in enumerate(df.columns, 1):
        x = ws.cell(1, j, c); x.font = HFONT; x.fill = HFILL; x.alignment = Alignment(wrap_text=True, vertical='top')
    for i, row in enumerate(df.itertuples(index=False), 2):
        for j, v in enumerate(row, 1):
            if isinstance(v, float) and pd.isna(v):
                v = None
            x = ws.cell(i, j, v); x.font = BODY; x.border = thin
            x.alignment = Alignment(wrap_text=df.columns[j - 1] in wrap, vertical='top')
    for j, c in enumerate(df.columns, 1):
        ws.column_dimensions[get_column_letter(j)].width = (widths or {}).get(c, max(10, min(22, len(str(c)) + 2)))
    n = len(df) + 1
    for c in status_cols:
        if c in df.columns:
            col = get_column_letter(list(df.columns).index(c) + 1)
            for k, fill in FILLS.items():
                ws.conditional_formatting.add(f'{col}2:{col}{n}', FormulaRule(formula=[f'LEFT({col}2,{len(k)})="{k}"'],
                                                                            fill=PatternFill('solid', fgColor=fill)))
    ws.freeze_panes = freeze; ws.auto_filter.ref = ws.dimensions
    return ws

# ---------------------------------------------------------------- Readme
ws = wb.create_sheet('Readme')
lines = [
    ('Hover Consult 168-Package Database — v2 DRAFT (5kW/48V platform)', None),
    ('Version', 'v2-2026-12-13 (DRAFT, NOT APPROVED, NOT FOR CUSTOMER PUBLICATION)'),
    ('Supersedes', 'Nothing yet. Historical v1 kept unchanged: Hover_Consult_168_Package_BoQ_Approved.xlsx'),
    ('v1 SHA-256', V1SHA),
    ('Instruction', 'Master Development Instruction, 13 Dec 2026, §5–§13, §16, §18, §19'),
    ('Package IDs', 'Unchanged: 14 load bands × 6 durations (4/6/8/10/12/24h) × B/BS = 168'),
    ('Platform', 'Every package: ≥5kW 48V hybrid inverter, 48V-class LiFePO4, ≥5.12kWh nominal. 24V items are retail/legacy only.'),
    ('Sizing', 'Battery nominal = load × hours ÷ (DoD × efficiency); least historical-reference cost identical modules. PV sized to replenish battery energy in one solar day; 24h BS uses an hourly simulation. Inverter starts at the §8 band and is upsized for charging power or PV need; the array is never shrunk to fit.'),
    ('5kW inverter', 'OWNER_CONFIRMED: 5,000W AC, 48V class, 6,200W max PV input. All other specs MISSING.'),
    ('Statuses', 'PASS / CONDITIONAL / UNVERIFIED / ENGINEERING_REVIEW_REQUIRED / FAIL. Unknown mandatory specs give UNVERIFIED, never PASS.'),
    ('Prices', 'All GHS figures are HISTORICAL SELLING REFERENCES from v1 Catalog, not procurement cost and not approved current prices. Installation uses the historical 20% formula (Settings!B3), configurable.'),
    ('Procurement', 'Only 4 supplier references can be set against catalogue SKUs, all with equivalence UNVERIFIED. Gross margin is therefore indicative and partial (see Comparison).'),
    ('BoQ quantities', 'Accessory quantities reproduce the v1 allowance rules exactly (verified on all 168 v1 packages) and are PRELIMINARY until a site survey. Protection items without an approved SKU are listed at no price.'),
    ('Approvals', 'engineering_approval and commercial_approval are NOT_APPROVED for all 168 rows.'),
    ('Edit', 'Blue cells in Settings are inputs. Package totals are formulas over the BoQ sheet.'),
]
for i, (a, b) in enumerate(lines, 1):
    ws.cell(i, 1, a).font = Font(name=AR, bold=True, size=14 if i == 1 else 10, color=NAVY if i == 1 else '000000')
    if b:
        c = ws.cell(i, 2, b); c.font = BODY; c.alignment = Alignment(wrap_text=True, vertical='top')
ws.column_dimensions['A'].width = 18; ws.column_dimensions['B'].width = 120

# ---------------------------------------------------------------- Settings (inputs)
ws = wb.create_sheet('Settings')
for j, h in enumerate(['Setting', 'Value', 'Basis'], 1):
    x = ws.cell(1, j, h); x.font = HFONT; x.fill = HFILL
inst = float(cat.loc[cat.sku == 'HC-LAB-RES', 'historical_selling_ref_ghs'].iloc[0])
srows = [('Installation rate (residential)', inst, 'Historical v1 formula: 20% of material subtotal. Configurable per project (§18).')]
for k, v in rules['params'].items():
    srows.append((k, json.dumps(v['value']) if isinstance(v['value'], list) or v['value'] is None else v['value'], v['basis']))
for i, (a, b, c) in enumerate(srows, 2):
    ws.cell(i, 1, a).font = BODY
    x = ws.cell(i, 2, b); x.font = BLUE_IN
    if i == 2:
        x.number_format = '0%'; x.fill = YEL
        x.comment = Comment('Input. Drives Packages!Installation. Source: v1 Catalog HC-LAB-RES.', 'Hover Consult')
    ws.cell(i, 3, c).font = BODY
ws.column_dimensions['A'].width = 34; ws.column_dimensions['B'].width = 16; ws.column_dimensions['C'].width = 110

# ---------------------------------------------------------------- Packages (formulas)
pcols = ['package_id', 'type', 'load_w', 'backup_h', 'inverter', 'inverter_kw', 'battery', 'battery_nominal_kwh',
         'battery_required_kwh', 'battery_usable_kwh', 'est_backup_h_at_load', 'pv', 'pv_kwp', 'pv_required_kwp',
         'est_daily_generation_kwh', 'req_grid_charge_a_48v', 'req_discharge_a_48v', 'engineering_status',
         'blocking_rules', 'commercial_status', 'engineering_approval', 'commercial_approval']
P = pk[pcols].copy()
P['materials_hist_ref_ghs'] = None; P['installation_ghs'] = None; P['total_hist_ref_ghs'] = None
P['orig_total_ghs'] = pk['orig_total_ghs']; P['delta_total_ghs'] = None; P['delta_total_pct'] = None
P['customer_publishable'] = 'NO'
ws = sheet('Packages', P, widths={'inverter': 18, 'battery': 20, 'pv': 16, 'blocking_rules': 40, 'engineering_status': 28,
                                  'commercial_status': 24}, status_cols=('engineering_status', 'commercial_status'))
cidx = {c: get_column_letter(i + 1) for i, c in enumerate(P.columns)}
n = len(P) + 1; bn = len(boq) + 1
for i in range(2, n + 1):
    m, ins, t, o = cidx['materials_hist_ref_ghs'], cidx['installation_ghs'], cidx['total_hist_ref_ghs'], cidx['orig_total_ghs']
    ws[f'{m}{i}'] = f'=SUMIFS(BoQ!$I$2:$I${bn},BoQ!$A$2:$A${bn},$A{i})'
    ws[f'{ins}{i}'] = f'=ROUND({m}{i}*Settings!$B$2,0)'
    ws[f'{t}{i}'] = f'={m}{i}+{ins}{i}'
    ws[f'{cidx["delta_total_ghs"]}{i}'] = f'={t}{i}-{o}{i}'
    ws[f'{cidx["delta_total_pct"]}{i}'] = f'=IF({o}{i}=0,0,{cidx["delta_total_ghs"]}{i}/{o}{i})'
    for c in (m, ins, t, o, cidx['delta_total_ghs']):
        ws[f'{c}{i}'].number_format = GHS; ws[f'{c}{i}'].font = BODY
    ws[f'{cidx["delta_total_pct"]}{i}'].number_format = '0.0%;(0.0%);-'
    ws[f'{o}{i}'].font = Font(name=AR, size=10, color='008000')
ws[f'{o}1'].comment = Comment('v1 historical Total GHS (Packages sheet of the approved v1 workbook)', 'Hover Consult')

# ---------------------------------------------------------------- BoQ
B = boq[['package_id', 'sku', 'item', 'qty', 'unit', 'qty_basis', 'basis', 'hist_unit_ref_ghs']].copy()
B['hist_amount_ghs'] = None
B['procurement_ref_ghs'] = boq['procurement_ref_ghs']; B['procurement_ref_id'] = boq['procurement_ref_id']
ws = sheet('BoQ', B, widths={'item': 34, 'qty_basis': 30, 'basis': 18}, status_cols=('basis',))
for i in range(2, bn + 1):
    ws[f'I{i}'] = f'=IF(H{i}="",0,D{i}*H{i})'; ws[f'I{i}'].number_format = GHS; ws[f'I{i}'].font = BODY
    ws[f'H{i}'].number_format = GHS; ws[f'J{i}'].number_format = GHS

# ---------------------------------------------------------------- reference sheets
sheet('Catalog', cat, widths={'item': 30, 'eligibility_note': 50, 'price_basis': 30, 'catalogue_note': 60}, wrap=('eligibility_note',),
      status_cols=('package_eligibility',))
sheet('Specifications', spec, widths={'source': 60}, status_cols=('status',))
sheet('Missing_Specs', spec[spec.status == 'MISSING'], widths={'source': 40}, status_cols=('status',))
sheet('Supplier_Refs', sup, widths={'note': 60, 'source': 50}, wrap=('note',))
sheet('Findings', fd, widths={'message': 110, 'rule_id': 28}, status_cols=('status',))

comp_cols = ['package_id', 'type', 'load_w', 'backup_h', 'orig_inverter', 'inverter', 'orig_battery', 'battery',
             'orig_battery_kwh', 'battery_nominal_kwh', 'orig_pv', 'pv', 'orig_pv_kwp', 'pv_kwp', 'equipment_changed',
             'inverter_selection_reason', 'orig_materials_ghs', 'materials_hist_ref_ghs', 'delta_materials_ghs',
             'orig_total_ghs', 'total_hist_ref_ghs', 'delta_total_ghs', 'delta_total_pct',
             'orig_covered_hw_indicative_gm_pct', 'covered_hw_indicative_gm_pct', 'hardware_cost_coverage_pct',
             'commercial_flags']
ws = sheet('Comparison', pk[comp_cols], widths={'inverter_selection_reason': 60, 'commercial_flags': 80})
for col in ('Q', 'R', 'S', 'T', 'U', 'V'):
    for i in range(2, n + 1):
        ws[f'{col}{i}'].number_format = GHS
sheet('Commercial_Exceptions', exc, widths={'detail': 90, 'required_action': 60}, wrap=('detail', 'required_action'),
      status_cols=('severity',))
sheet('Missing_Data', md, widths={'item': 40, 'impact': 80, 'needed_from_owner': 60}, wrap=('impact', 'needed_from_owner'))
sheet('Owner_Questions', oq, widths={'question': 90, 'why': 70}, wrap=('question', 'why'))
sheet('Rules', pd.DataFrame(rules['rules']), widths={'check': 80, 'unknown': 60})

wb.move_sheet('Settings', offset=-(len(wb.sheetnames) - 2))
path = f'{OUT}/Hover_Consult_168_Package_BoQ_v2_2026-12-13_DRAFT.xlsx'
wb.save(path); print(path)
