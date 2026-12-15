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
    ('Version', 'v2.2-2026-12-15 (DRAFT, NOT APPROVED, NOT FOR CUSTOMER PUBLICATION)'),
    ('Changes v2.2', '15 Dec 2026: full Menshark cost list (70 items, Supplier_Refs) loaded as costs; owner-confirmed standard markup 25% on cost (Settings!B4) now sets the selling price of every SKU that has a supplier cost and no owner-confirmed price. Owner-confirmed prices are kept and flagged where they differ from cost × 1.25 (Price_Inputs!Q).'),
    ('Supersedes', 'v2.1-2026-12-14 draft. Historical v1 kept unchanged: Hover_Consult_168_Package_BoQ_Approved.xlsx'),
    ('v1 SHA-256', V1SHA),
    ('Instruction', 'Master Development Instruction, 13 Dec 2026, §5–§13, §16, §18, §19'),
    ('Package IDs', 'Unchanged: 14 load bands × 6 durations (4/6/8/10/12/24h) × B/BS = 168'),
    ('Platform', 'Every package: ≥5kW 48V hybrid inverter, 48V-class LiFePO4, ≥5.12kWh nominal. 24V items are retail/legacy only.'),
    ('Sizing', 'Battery nominal = load × hours ÷ (DoD × efficiency); least historical-reference cost identical modules. PV sized to replenish battery energy in one solar day; 24h BS uses an hourly simulation. Inverter starts at the §8 band and is upsized for charging power or PV need; the array is never shrunk to fit.'),
    ('5kW inverter', 'OWNER_CONFIRMED: 5,000W AC, 48V class, 6,200W max PV input. All other specs MISSING.'),
    ('Statuses', 'PASS / CONDITIONAL / UNVERIFIED / ENGINEERING_REVIEW_REQUIRED / FAIL. Unknown mandatory specs give UNVERIFIED, never PASS.'),
    ('HOW TO PRICE', 'Go to Price_Inputs. Selling price used = YOUR SELLING PRICE (H) if typed, else owner-confirmed (G), else unit cost × (1 + standard markup, Settings!B4), else the historical v1 reference (F). Yellow "YOUR SELLING PRICE" cells are not owner-confirmed. Yellow "Unit cost" cells have no supplier cost on file: type your cost and the 25% standard price and the 15% check switch on.'),
    ('15% rule', 'OWNER_CONFIRMED 14 Dec 2026: selling ≥ cost × 1.15 (Settings!B3). Checked per SKU (Price_Inputs!N), per BoQ line (BoQ!N) and per package (Packages margin_check: PASS / FAIL / INCOMPLETE when any line lacks cost or price).'),
    ('Standard markup', 'OWNER_CONFIRMED 15 Dec 2026: 25% on supplier cost (Settings!B4). Costs are Menshark 15 Dec 2026; VAT basis NOT stated: if they exclude VAT the real markup is lower (see Commercial_Exceptions CX-11).'),
    ('Owner prices', '15kWh battery GHS24,000 and 12kW inverter GHS15,000 (owner, 14 Dec 2026), kept as confirmed. At 25% they would be 24,375 and 15,625 (Price_Inputs!Q, CX-12).'),
    ('Prices', 'SKUs without a supplier cost keep their HISTORICAL v1 reference (not approved). Costs are mapped to 9 catalogue SKUs (identical nominal rating only; model equivalence unverified). Installation uses the historical 20% formula (Settings!B2), configurable; installation labour cost is not in the BoQ.'),
    ('Procurement', '71 supplier references (70 Menshark 15 Dec + 1 RT 8 Dec) in Supplier_Refs, each with its 25% standard selling price. 9 are set against catalogue SKUs, all with equivalence UNVERIFIED. Gross margin is indicative and partial (see Comparison).'),
    ('BoQ quantities', 'Accessory quantities reproduce the v1 allowance rules exactly (verified on all 168 v1 packages) and are PRELIMINARY until a site survey. Protection items without an approved SKU are listed at no price.'),
    ('Approvals', 'engineering_approval and commercial_approval are NOT_APPROVED for all 168 rows.'),
    ('Edit', 'Blue cells are inputs (Price_Inputs H and J, BoQ I, Settings B2:B4, Supplier_Refs cost). Everything else is a formula or engine output. Package selection (which battery/panel) was ranked by the engine on the prices at build time; editing prices here re-totals but does not re-select equipment.'),
    ('Rules', 'hc.feasibility.rules.v2 rev 2026-12-14: R01–R14, R18–R24 (14 Dec revision) and C01 minimum markup. See Rules and Larger_Inverters sheets.'),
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
srows = [('Installation rate (residential)', inst, 'Historical v1 formula: 20% of material subtotal. Configurable per project (§18).'),
         ('Minimum markup on cost', rules['params']['MIN_MARKUP_ON_COST']['value'], 'OWNER_CONFIRMED 14 Dec 2026: selling price ≥ cost × (1 + this) on every line and package.'),
         ('Standard markup on cost', rules['params']['STANDARD_MARKUP_ON_COST']['value'], 'OWNER_CONFIRMED 15 Dec 2026: standard selling price = supplier cost × (1 + this), rounded to the cedi, for every SKU with a cost and no owner-confirmed price.')]
for k, v in rules['params'].items():
    if k in ('MIN_MARKUP_ON_COST', 'STANDARD_MARKUP_ON_COST'):
        continue
    srows.append((k, json.dumps(v['value']) if isinstance(v['value'], list) or v['value'] is None else v['value'], v['basis']))
for i, (a_, b_, c_) in enumerate(srows, 2):
    ws.cell(i, 1, a_).font = BODY
    x = ws.cell(i, 2, b_); x.font = BLUE_IN
    if i in (2, 3, 4):
        x.number_format = '0%'; x.fill = YEL
        x.comment = Comment('Input. Drives Price_Inputs, BoQ and Packages formulas.', 'Hover Consult')
    ws.cell(i, 3, c_).font = BODY
ws.column_dimensions['A'].width = 34; ws.column_dimensions['B'].width = 16; ws.column_dimensions['C'].width = 110

# ---------------------------------------------------------------- Price_Inputs (one row per SKU; owner types prices here)
owner = {r['sku']: r for r in csv.DictReader(open(os.path.join(CATD, 'owner_prices.csv')))}
cost = {}
for r in sup.itertuples():
    if isinstance(r.candidate_catalogue_sku, str) and r.candidate_catalogue_sku:
        cost[r.candidate_catalogue_sku] = (r.procurement_price_ghs, f'{r.supplier} {r.supplier_item} {r.supplier_product_id}, {r.price_date} ref; equivalence UNVERIFIED; VAT basis not stated')
PI = cat[cat.equipment_class != 'rate'].reset_index(drop=True)
ws = wb.create_sheet('Price_Inputs', 1)
hdr = ['SKU', 'Item', 'Class', 'Retail', 'Package eligibility', 'Historical selling ref (GHS)', 'Owner-confirmed price (GHS)',
       'YOUR SELLING PRICE (type here)', 'Selling price used (GHS)', 'Unit cost (GHS)', 'Cost source', 'Minimum selling (cost × 1.15)',
       'Markup on cost', 'Check', 'Why this price is in doubt', 'Standard price (cost × 1.25)', 'Confirmed price vs standard']
for j, h in enumerate(hdr, 1):
    x = ws.cell(1, j, h); x.font = HFONT; x.fill = HFILL; x.alignment = Alignment(wrap_text=True, vertical='top')
NP = len(PI) + 1
for i, r in enumerate(PI.itertuples(index=False), 2):
    hist = None if pd.isna(r.historical_selling_ref_ghs) else float(r.historical_selling_ref_ghs)
    oc = float(owner[r.sku]['selling_price_ghs']) if r.sku in owner else None
    c, csrc = cost.get(r.sku, (None, 'MISSING: no supplier cost on file'))
    doubt = []
    if oc is None and c is not None:
        doubt.append('selling price set by the 25% standard markup' + (f' (replaces historical GHS{hist:,.0f})' if hist is not None else ''))
    elif oc is None:
        doubt.append('selling price not confirmed (historical v1 reference)' if hist is not None else 'no selling price on file')
    if c is None:
        doubt.append('no cost on file, so the 15% rule cannot be checked')
    elif r.sku in cost:
        doubt.append('supplier model equivalence unverified')
    if r.package_eligibility == 'REQUIRED_NOT_PRICED':
        doubt.append('item has no approved SKU yet')
    vals = [r.sku, r.item, r.equipment_class, r.retail_eligible, r.package_eligibility, hist, oc, oc, None, c, csrc, None, None, None,
            '; '.join(doubt) or 'confirmed']
    for j, v in enumerate(vals, 1):
        x = ws.cell(i, j, v); x.font = BODY; x.border = thin
    ws.cell(i, 6).font = Font(name=AR, size=10, color='008000'); ws.cell(i, 7).font = BLUE_IN
    h = ws.cell(i, 8); h.font = BLUE_IN
    if oc is None:
        h.fill = YEL
    ws.cell(i, 10).font = BLUE_IN
    if c is None:
        ws.cell(i, 10).fill = YEL
    ws[f'I{i}'] = f'=IF(H{i}<>"",H{i},IF(G{i}<>"",G{i},IF(J{i}<>"",P{i},IF(F{i}<>"",F{i},""))))'
    ws[f'P{i}'] = f'=IF(J{i}="","",ROUND(J{i}*(1+Settings!$B$4),0))'
    ws[f'Q{i}'] = (f'=IF(OR(G{i}="",P{i}=""),"",IF(ABS(G{i}-P{i})<0.5,"matches standard",'
                   f'"CONFIRMED PRICE KEPT: standard would be "&TEXT(P{i},"#,##0")&" ("&TEXT(P{i}-G{i},"+#,##0;-#,##0")&")"))')
    ws[f'L{i}'] = f'=IF(J{i}="","",J{i}*(1+Settings!$B$3))'
    ws[f'M{i}'] = f'=IF(OR(J{i}="",I{i}=""),"",I{i}/J{i}-1)'
    ws[f'N{i}'] = f'=IF(I{i}="","NO PRICE",IF(J{i}="","NO COST",IF(I{i}>=L{i}-0.005,"PASS","FAIL")))'
    for col in 'FGHIJLP':
        ws[f'{col}{i}'].number_format = GHS
    ws[f'M{i}'].number_format = '0.0%;(0.0%);-'
for col, w in zip('ABCDEFGHIJKLMNOPQ', [16, 34, 12, 8, 20, 14, 14, 16, 14, 12, 44, 14, 10, 11, 70, 14, 44]):
    ws.column_dimensions[col].width = w
for k, fill in (('PASS', 'D4EDDA'), ('FAIL', 'F8D7DA'), ('NO COST', 'FFF3CD'), ('NO PRICE', 'F8D7DA')):
    ws.conditional_formatting.add(f'N2:N{NP}', FormulaRule(formula=[f'N2="{k}"'], fill=PatternFill('solid', fgColor=fill)))
ws.conditional_formatting.add(f'Q2:Q{NP}', FormulaRule(formula=[f'LEFT(Q2,9)="CONFIRMED"'], fill=PatternFill('solid', fgColor='FCE4D6')))
ws.freeze_panes = 'C2'; ws.auto_filter.ref = f'A1:Q{NP}'
ws['H1'].comment = Comment('Yellow = price in doubt. Type the selling price you approve; it flows to every BoQ line and package. Leave blank to keep the historical reference.', 'Hover Consult')
ws['J1'].comment = Comment('Yellow = no cost on file. Type your procurement cost to activate the 25% standard price and the 15% check.', 'Hover Consult')
PR = f'Price_Inputs!$A$2:$A${NP}'

# ---------------------------------------------------------------- Packages (formulas)
pcols = ['package_id', 'type', 'load_w', 'backup_h', 'inverter', 'inverter_kw', 'battery', 'battery_nominal_kwh',
         'battery_required_kwh', 'battery_usable_kwh', 'est_backup_h_at_load', 'pv', 'pv_kwp', 'pv_required_kwp',
         'est_daily_generation_kwh', 'req_grid_charge_a_48v', 'req_discharge_a_48v', 'engineering_status',
         'blocking_rules', 'engineering_approval', 'commercial_approval']
P = pk[pcols].copy()
for c in ('materials_selling_ghs', 'installation_ghs', 'total_selling_ghs', 'known_cost_ghs', 'lines_no_cost', 'lines_no_price',
          'lines_below_15pct', 'margin_check'):
    P[c] = None
P['orig_total_ghs'] = pk['orig_total_ghs']; P['delta_total_ghs'] = None; P['delta_total_pct'] = None
P['customer_publishable'] = 'NO'
ws = sheet('Packages', P, widths={'inverter': 18, 'battery': 20, 'pv': 16, 'blocking_rules': 40, 'engineering_status': 28},
           status_cols=('engineering_status',))
cidx = {c: get_column_letter(i + 1) for i, c in enumerate(P.columns)}
n = len(P) + 1; bn = len(boq) + 1
rng = lambda col: f'BoQ!${col}$2:${col}${bn}'
for i in range(2, n + 1):
    g = lambda c: f'{cidx[c]}{i}'
    ws[g('materials_selling_ghs')] = f'=SUMIFS({rng("K")},{rng("A")},$A{i})'
    ws[g('installation_ghs')] = f'=ROUND({g("materials_selling_ghs")}*Settings!$B$2,0)'
    ws[g('total_selling_ghs')] = f'={g("materials_selling_ghs")}+{g("installation_ghs")}'
    ws[g('known_cost_ghs')] = f'=SUMIFS({rng("M")},{rng("A")},$A{i})'
    ws[g('lines_no_cost')] = f'=COUNTIFS({rng("A")},$A{i},{rng("N")},"NO COST")'
    ws[g('lines_no_price')] = f'=COUNTIFS({rng("A")},$A{i},{rng("N")},"NO PRICE")'
    ws[g('lines_below_15pct')] = f'=COUNTIFS({rng("A")},$A{i},{rng("N")},"FAIL")'
    ws[g('margin_check')] = f'=IF({g("lines_below_15pct")}>0,"FAIL",IF({g("lines_no_cost")}+{g("lines_no_price")}>0,"INCOMPLETE","PASS"))'
    ws[g('delta_total_ghs')] = f'={g("total_selling_ghs")}-{g("orig_total_ghs")}'
    ws[g('delta_total_pct')] = f'=IF({g("orig_total_ghs")}=0,0,{g("delta_total_ghs")}/{g("orig_total_ghs")})'
    for c in ('materials_selling_ghs', 'installation_ghs', 'total_selling_ghs', 'known_cost_ghs', 'orig_total_ghs', 'delta_total_ghs'):
        ws[g(c)].number_format = GHS; ws[g(c)].font = BODY
    ws[g('delta_total_pct')].number_format = '0.0%;(0.0%);-'
    ws[g('orig_total_ghs')].font = Font(name=AR, size=10, color='008000')
mc = cidx['margin_check']
for k, fill in (('PASS', 'D4EDDA'), ('FAIL', 'F8D7DA'), ('INCOMPLETE', 'FFF3CD')):
    ws.conditional_formatting.add(f'{mc}2:{mc}{n}', FormulaRule(formula=[f'{mc}2="{k}"'], fill=PatternFill('solid', fgColor=fill)))
ws[f'{cidx["orig_total_ghs"]}1'].comment = Comment('v1 historical Total GHS (Packages sheet of the approved v1 workbook)', 'Hover Consult')
ws[f'{mc}1'].comment = Comment('FAIL = a line sells below cost × 1.15. INCOMPLETE = some lines have no cost or no price, so the 15% rule cannot be proven. Installation labour cost is not in the BoQ.', 'Hover Consult')

# ---------------------------------------------------------------- BoQ (every material line, with per-line override)
ws = wb.create_sheet('BoQ')
bh = ['Package', 'SKU', 'Item', 'Qty', 'Unit', 'Quantity basis', 'Price status', 'Unit price from Price_Inputs',
      'LINE PRICE OVERRIDE (optional)', 'Unit selling used', 'Amount (GHS)', 'Unit cost', 'Cost amount', 'Check']
for j, h in enumerate(bh, 1):
    x = ws.cell(1, j, h); x.font = HFONT; x.fill = HFILL; x.alignment = Alignment(wrap_text=True, vertical='top')
pb = {r.sku: ('OWNER_CONFIRMED' if r.sku in owner else 'STANDARD_MARKUP_ON_COST' if r.sku in cost
              else 'HISTORICAL_REF_UNCONFIRMED' if not pd.isna(r.historical_selling_ref_ghs) else 'MISSING_PRICE')
      for r in PI.itertuples()}
for i, r in enumerate(boq.itertuples(index=False), 2):
    for j, v in enumerate([r.package_id, r.sku, r.item, r.qty, r.unit, r.qty_basis, pb.get(r.sku, 'MISSING_PRICE')], 1):
        x = ws.cell(i, j, v); x.font = BODY; x.border = thin
    look = lambda col: f'INDEX(Price_Inputs!${col}$2:${col}${NP},MATCH($B{i},{PR},0))'
    ws[f'H{i}'] = f'=IFERROR(IF({look("I")}="","",{look("I")}),"")'
    ws[f'J{i}'] = f'=IF(I{i}<>"",I{i},H{i})'
    ws[f'K{i}'] = f'=IF(J{i}="",0,D{i}*J{i})'
    ws[f'L{i}'] = f'=IFERROR(IF({look("J")}="","",{look("J")}),"")'
    ws[f'M{i}'] = f'=IF(L{i}="","",D{i}*L{i})'
    ws[f'N{i}'] = f'=IF(J{i}="","NO PRICE",IF(L{i}="","NO COST",IF(J{i}>=L{i}*(1+Settings!$B$3)-0.005,"PASS","FAIL")))'
    ws[f'I{i}'].font = BLUE_IN
    if pb.get(r.sku) != 'OWNER_CONFIRMED':
        ws[f'I{i}'].fill = PatternFill('solid', fgColor='FFFBD6')
    for col in 'HIJKLM':
        ws[f'{col}{i}'].number_format = GHS
for col, w in zip('ABCDEFGHIJKLMN', [16, 16, 34, 6, 7, 26, 24, 14, 16, 13, 13, 11, 12, 10]):
    ws.column_dimensions[col].width = w
for k, fill in (('PASS', 'D4EDDA'), ('FAIL', 'F8D7DA'), ('NO COST', 'FFF3CD'), ('NO PRICE', 'F8D7DA')):
    ws.conditional_formatting.add(f'N2:N{bn}', FormulaRule(formula=[f'N2="{k}"'], fill=PatternFill('solid', fgColor=fill)))
ws.freeze_panes = 'D2'; ws.auto_filter.ref = f'A1:N{bn}'
ws['I1'].comment = Comment('Optional. Type a price here only to override Price_Inputs for this one line (e.g. a negotiated price). Pale yellow = price in doubt.', 'Hover Consult')

# ---------------------------------------------------------------- reference sheets
sheet('Catalog', cat, widths={'item': 30, 'eligibility_note': 50, 'price_basis': 30, 'catalogue_note': 60}, wrap=('eligibility_note',),
      status_cols=('package_eligibility',))
sheet('Specifications', spec, widths={'source': 60}, status_cols=('status',))
sheet('Missing_Specs', spec[spec.status == 'MISSING'], widths={'source': 40}, status_cols=('status',))
ws = sheet('Supplier_Refs', sup.assign(standard_selling_ghs=None), widths={'supplier_item': 30, 'note': 60, 'source': 50}, wrap=('note',))
sc = {c: get_column_letter(i + 1) for i, c in enumerate(sup.columns.tolist() + ['standard_selling_ghs'])}
for i in range(2, len(sup) + 2):
    ws[f'{sc["standard_selling_ghs"]}{i}'] = f'=ROUND({sc["procurement_price_ghs"]}{i}*(1+Settings!$B$4),2)'
    ws[f'{sc["standard_selling_ghs"]}{i}'].number_format = '#,##0.##'
    ws[f'{sc["procurement_price_ghs"]}{i}'].font = BLUE_IN
ws[f'{sc["standard_selling_ghs"]}1'].comment = Comment('Supplier cost × (1 + Settings!B4 standard markup). Per price_unit (metre, piece, pair…).', 'Hover Consult')
sheet('Findings', fd, widths={'message': 110, 'rule_id': 28}, status_cols=('status',))

comp_cols = ['package_id', 'type', 'load_w', 'backup_h', 'orig_inverter', 'inverter', 'orig_battery', 'battery',
             'orig_battery_kwh', 'battery_nominal_kwh', 'orig_pv', 'pv', 'orig_pv_kwp', 'pv_kwp', 'equipment_changed',
             'inverter_selection_reason', 'orig_materials_ghs', 'materials_selling_ghs', 'delta_materials_ghs',
             'orig_total_ghs', 'total_selling_ghs', 'delta_total_ghs', 'delta_total_pct',
             'orig_covered_hw_indicative_gm_pct', 'covered_hw_indicative_gm_pct', 'hardware_cost_coverage_pct',
             'commercial_flags', 'hw_prices_unconfirmed']
ws = sheet('Comparison', pk[comp_cols], widths={'inverter_selection_reason': 60, 'commercial_flags': 80})
for col in ('Q', 'R', 'S', 'T', 'U', 'V'):
    for i in range(2, n + 1):
        ws[f'{col}{i}'].number_format = GHS
sheet('Commercial_Exceptions', exc, widths={'detail': 90, 'required_action': 60}, wrap=('detail', 'required_action'),
      status_cols=('severity',))
sheet('Missing_Data', md, widths={'item': 40, 'impact': 80, 'needed_from_owner': 60}, wrap=('impact', 'needed_from_owner'))
sheet('Owner_Questions', oq, widths={'question': 90, 'why': 70}, wrap=('question', 'why'))
sheet('Rules', pd.DataFrame(rules['rules']), widths={'check': 80, 'unknown': 60})
sheet('Larger_Inverters', pd.read_csv(f'{OUT}/packages_requiring_larger_inverter.csv'), widths={'outcome': 60, 'reason': 90}, wrap=('reason',))

order = ['Readme', 'Price_Inputs', 'Packages', 'BoQ', 'Settings']
wb._sheets = [wb[n] for n in order] + [x for x in wb._sheets if x.title not in order]
path = f'{OUT}/Hover_Consult_168_Package_BoQ_v2.2_2026-12-15_DRAFT.xlsx'
wb.save(path); print(path)
