#!/usr/bin/env python3
"""Phase 2: normalise the Hover Consult equipment catalogue.

Reads the historical approved BoQ workbook (never modified) and writes:
  catalogue/equipment_catalogue.csv      one row per catalogue SKU (generic equipment class)
  catalogue/equipment_specifications.csv long format: sku, field, value, unit, status, source
  catalogue/supplier_products.csv        supplier-specific procurement references (kept separate)
  catalogue/missing_specifications.csv   every mandatory field with status MISSING

Spec status vocabulary
  OWNER_CONFIRMED  explicit written instruction from Hover Consult (13 Dec 2026 master instruction)
  CATALOGUE_NAME   read from the approved catalogue item name (nominal class rating only)
  CATALOGUE_NOTE   read from the approved catalogue notes column
  CLASS_ONLY       marketing class; exact nameplate value unknown
  MISSING          not in any project file; must come from the exact model datasheet
Nothing here is invented: a value is either sourced or MISSING.

usage: python3 engineering/build_catalogue.py <historical_boq.xlsx> <out_dir>
"""
import csv
import os
import sys

import openpyxl

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
INSTR = 'Master instruction 13 Dec 2026'
WB = 'Hover_Consult_168_Package_BoQ_Approved.xlsx (v1, historical) Catalog'

wb = openpyxl.load_workbook(SRC, read_only=True, data_only=True)
rows = list(wb['Catalog'].iter_rows(values_only=True))
hdr = rows[0]
cat = {r[0]: dict(zip(hdr, r)) for r in rows[1:] if r[0]}

# --- class, architecture and eligibility (instruction §5, §6.1, §6.3) -----------------------
INVERTERS = {
    'HC-INV-15H24': (1500, 24, 'RETAIL_ONLY', 'Retail and legacy 24V systems; below 5kW/48V package minimum (§5, §6.1)'),
    'HC-INV-3K24': (3000, 24, 'RETAIL_ONLY', 'Retail and legacy 24V systems; below 5kW/48V package minimum (§5, §6.1)'),
    'HC-INV-5K48': (5000, 48, 'PACKAGE_MINIMUM', 'Minimum engineered-package platform (§5, §6.1)'),
    'HC-INV-10K48': (10000, 48, 'PACKAGE_CANDIDATE', 'Approved design candidate (§6.1)'),
    'HC-INV-12K48': (12000, 48, 'PACKAGE_CANDIDATE', 'Approved design candidate (§6.1)'),
}
# nominal kWh, status of that figure, voltage class
BATTERIES = {
    'HC-BAT-512-48': (5.12, 'CATALOGUE_NAME', 48, 'PACKAGE_ELIGIBLE'),
    'HC-BAT-1024-48': (10.24, 'CATALOGUE_NOTE', 48, 'PACKAGE_ELIGIBLE'),   # note: "10.24kWh battery"
    'HC-BAT-1500-48': (15.0, 'CLASS_ONLY', 48, 'PACKAGE_ELIGIBLE'),        # "15kWh class"; nameplate unknown (§6.3)
    'HC-BAT-720-24': (7.2, 'CATALOGUE_NAME', 24, 'RETAIL_ONLY'),
    'HC-BAT-1440-24': (14.4, 'CATALOGUE_NAME', 24, 'RETAIL_ONLY'),
}
PANELS = {
    # 550W: catalogue note "For inverter below 3kw | Inverters from 1.5-3kw 24v" -> not used in 48V packages
    'HC-PV-550': (550, 'RETAIL_ONLY', 'Catalogue note restricts 550W to 1.5-3kW 24V inverters; owner to confirm if allowed on 5kW/48V'),
    'HC-PV-600': (600, 'PACKAGE_ELIGIBLE', 'Catalogue note: inverter from 5kW 48V and higher'),
    'HC-PV-630': (630, 'PACKAGE_ELIGIBLE', 'Catalogue note: inverters 5kW to 10kW'),
    'HC-PV-720': (720, 'PACKAGE_ELIGIBLE', 'Catalogue note: inverter between 5kW and 15kW'),
}

INV_FIELDS = [  # field, unit
    ('manufacturer', ''), ('model', ''), ('rated_ac_w', 'W'), ('battery_v_class', 'V'), ('pv_max_w', 'W'),
    ('pv_voc_max_v', 'V'), ('mppt_v_min', 'V'), ('mppt_v_max', 'V'), ('mppt_startup_v', 'V'), ('mppt_count', ''),
    ('mppt_imax_a', 'A'), ('mppt_isc_max_a', 'A'), ('max_solar_charge_a', 'A'), ('max_grid_charge_a', 'A'),
    ('max_total_charge_a', 'A'), ('surge_w', 'W'), ('surge_duration_s', 's'), ('parallel_max_units', ''),
    ('battery_comms', ''), ('ac_passthrough_a', 'A'), ('phase', ''), ('standby_w', 'W'), ('efficiency_pct', '%'),
    ('warranty_years', 'y'),
]
BAT_FIELDS = [
    ('manufacturer', ''), ('model', ''), ('chemistry', ''), ('nominal_v', 'V'), ('rated_ah', 'Ah'),
    ('nominal_kwh', 'kWh'), ('usable_kwh', 'kWh'), ('recommended_dod', ''), ('cont_discharge_a', 'A'),
    ('peak_discharge_a', 'A'), ('max_charge_a', 'A'), ('bms_protocol', ''), ('parallel_max', ''),
    ('warranty_years', 'y'), ('compatible_inverters', ''),
]
PV_FIELDS = [
    ('manufacturer', ''), ('model', ''), ('rated_w', 'W'), ('voc_v', 'V'), ('vmp_v', 'V'), ('isc_a', 'A'),
    ('imp_a', 'A'), ('temp_coeff_voc_pct_c', '%/°C'), ('temp_coeff_pmax_pct_c', '%/°C'), ('dimensions_mm', 'mm'),
    ('weight_kg', 'kg'), ('cell_technology', ''), ('bifacial', ''), ('product_warranty_years', 'y'),
    ('performance_warranty_years', 'y'),
]
# Fields the engineering rules cannot pass without (drive UNVERIFIED in the engine)
MANDATORY = {
    'inverter': {'rated_ac_w', 'battery_v_class', 'pv_max_w', 'pv_voc_max_v', 'mppt_v_min', 'mppt_v_max', 'mppt_count',
                 'mppt_imax_a', 'mppt_isc_max_a', 'max_solar_charge_a', 'max_grid_charge_a', 'max_total_charge_a',
                 'surge_w', 'parallel_max_units', 'battery_comms', 'ac_passthrough_a'},
    'battery': {'nominal_v', 'rated_ah', 'nominal_kwh', 'recommended_dod', 'cont_discharge_a', 'max_charge_a',
                'bms_protocol', 'parallel_max', 'compatible_inverters'},
    'panel': {'rated_w', 'voc_v', 'vmp_v', 'isc_a', 'imp_a', 'temp_coeff_voc_pct_c'},
}

specs = []
def put(sku, cls, fields, known):
    for f, unit in fields:
        if f in known:
            v, st, src = known[f]
        else:
            v, st, src = '', 'MISSING', 'Requires exact model datasheet'
        prov = {'DATASHEET': 'MANUFACTURER_VERIFIED', 'OWNER_CONFIRMED': 'OWNER_CONFIRMED', 'CATALOGUE_NAME': 'OWNER_CATALOGUE',
                'CATALOGUE_NOTE': 'OWNER_CATALOGUE', 'CLASS_ONLY': 'ENGINEERING_ASSUMPTION'}.get(st, 'UNKNOWN')
        specs.append(dict(sku=sku, equipment_class=cls, field=f, value=v, unit=unit, status=st, provenance_r24=prov, source=src,
                          mandatory='Y' if f in MANDATORY[cls] else 'N'))

for sku, (w, v, elig, note) in INVERTERS.items():
    k = {'rated_ac_w': (w, 'CATALOGUE_NAME', WB), 'battery_v_class': (v, 'CATALOGUE_NAME', WB)}
    if sku == 'HC-INV-5K48':
        k = {'rated_ac_w': (5000, 'OWNER_CONFIRMED', f'{INSTR} §6.2'),
             'battery_v_class': (48, 'OWNER_CONFIRMED', f'{INSTR} §6.2'),
             'pv_max_w': (6200, 'OWNER_CONFIRMED', f'{INSTR} §6.2 (max PV input power; not the AC rating)')}
    put(sku, 'inverter', INV_FIELDS, k)
for sku, (kwh, st, v, elig) in BATTERIES.items():
    k = {'nominal_kwh': (kwh, st, WB + (' — 15kWh class; exact nameplate unknown (§6.3)' if st == 'CLASS_ONLY' else '')),
         'nominal_v': (v, 'CLASS_ONLY', WB + f' — "{v}V" voltage class only'),
         'chemistry': ('LiFePO4', 'CATALOGUE_NAME', WB)}
    put(sku, 'battery', BAT_FIELDS, k)
for sku, (w, elig, note) in PANELS.items():
    put(sku, 'panel', PV_FIELDS, {'rated_w': (w, 'CATALOGUE_NAME', WB)})

def completeness(sku):
    m = [s for s in specs if s['sku'] == sku and s['mandatory'] == 'Y']
    ok = sum(s['status'] != 'MISSING' for s in m)
    return f'{ok}/{len(m)}'

cat_rows = []
for sku, r in cat.items():
    pfx = sku.split('-')[1]
    base = dict(sku=sku, record_type='GENERIC_CLASS', item=r['Item'].strip(), unit=r['Unit'],
                manufacturer='MISSING', model='MISSING',
                historical_selling_ref_ghs=r['Recommended GHS'], historical_high_ref_ghs=r['High price GHS'],
                price_basis='HISTORICAL_SELLING_REFERENCE (not procurement cost, not current approved price)',
                catalogue_note=(r['Notes'] or '').strip())
    if sku in INVERTERS:
        w, v, elig, note = INVERTERS[sku]
        base.update(equipment_class='inverter', architecture_v=v, nominal_rating=w / 1000, rating_unit='kW',
                    retail_eligible='Y', package_eligibility=elig, eligibility_note=note)
    elif sku in BATTERIES:
        kwh, st, v, elig = BATTERIES[sku]
        base.update(equipment_class='battery', architecture_v=v, nominal_rating=kwh, rating_unit='kWh',
                    retail_eligible='Y', package_eligibility=elig,
                    eligibility_note='48V-class package battery (§6.3)' if v == 48 else 'Retail and legacy 24V systems (§6.3)')
    elif sku in PANELS:
        w, elig, note = PANELS[sku]
        base.update(equipment_class='panel', architecture_v='', nominal_rating=w, rating_unit='W',
                    retail_eligible='Y', package_eligibility=elig, eligibility_note=note)
    elif sku in ('HC-LAB-RES', 'HC-LAB-INS', 'HC-TAX'):
        base.update(equipment_class='rate', architecture_v='', nominal_rating=r['Recommended GHS'], rating_unit='fraction',
                    retail_eligible='N', package_eligibility='PRICING_RULE',
                    eligibility_note='Historical rate; configurable, not universal (§18). Tax: confirm current legal rate.')
    else:
        base.update(equipment_class={'MNT': 'mounting', 'PRO': 'protection', 'CAB': 'cabling', 'EARTH': 'earthing',
                                     'TRK': 'containment', 'LOG': 'logistics'}.get(pfx, 'accessory'),
                    architecture_v='', nominal_rating='', rating_unit='',
                    retail_eligible='N' if pfx in ('LOG',) or sku in ('HC-CAB-B', 'HC-CAB-BS', 'HC-TRK-B', 'HC-TRK-BS') else 'Y',
                    package_eligibility='BOQ_ALLOWANCE',
                    eligibility_note='Historical allowance; quantities must be site-confirmed (§19)')
    base['mandatory_spec_completeness'] = completeness(sku) if base['equipment_class'] in MANDATORY else 'n/a'
    cat_rows.append(base)

# Protection items the engine needs but the catalogue has no SKU for (§19)
for sku, item in [('HC-PRO-BATDC', 'Battery DC breaker / fuse (rated to bank current)'),
                  ('HC-PRO-SPD-AC', 'AC surge protection device (Type 2)'),
                  ('HC-PRO-SPD-DC', 'PV DC surge protection device'),
                  ('HC-PRO-PVISO', 'PV DC isolator'),
                  ('HC-PRO-ATS', 'Automatic changeover / ATS'),
                  ('HC-PRO-BUSBAR', 'Battery busbar (3+ modules)')]:
    cat_rows.append(dict(sku=sku, record_type='PLACEHOLDER_NO_PRICE', item=item, unit='Unit', manufacturer='MISSING',
                         model='MISSING', historical_selling_ref_ghs='', historical_high_ref_ghs='',
                         price_basis='MISSING — no approved price', catalogue_note='Proposed SKU; not in approved catalogue',
                         equipment_class='protection', architecture_v='', nominal_rating='', rating_unit='',
                         retail_eligible='N', package_eligibility='REQUIRED_NOT_PRICED',
                         eligibility_note='Required for a compliant install; price and model needed', mandatory_spec_completeness='n/a'))

# --- supplier-specific procurement references (§16). Never merged into generic classes. -------
# Menshark ("Shark-M products") cost list pasted by the owner on 15 Dec 2026 (project thread
# "Calculate Menshark markup percentages"); it supersedes the 8 Dec references quoted in §16 (same prices
# where both exist). VAT basis of these costs is NOT stated (see CX-11). A candidate SKU is set only where
# the nominal rating is identical; technical equivalence stays UNVERIFIED until a datasheet is approved.
# Costs are NOT in this public repository: supplier_products.csv says PRIVATE. engine.Catalogue reads them from
# engineering/private/supplier_costs.csv (gitignored; owner copy in the project files under pricing/private/).
SUP = 'Menshark cost list, Ransford, project thread 15 Dec 2026 (VAT basis not stated)'
UNVER = 'equivalence UNVERIFIED'
MEN = [
    # item as written by the supplier, class, rating, rating unit, price unit, cost (None: read from the private file), candidate SKU, note
    ('48V 300Ah battery', 'battery', 300, 'Ah', 'Unit', None, 'HC-BAT-1500-48', 'Only comparable if 51.2V LiFePO4 (=15.36kWh); ' + UNVER),
    ('48V 200Ah battery', 'battery', 200, 'Ah', 'Unit', None, 'HC-BAT-1024-48', 'Only equivalent if 51.2V LiFePO4 (=10.24kWh); ' + UNVER),
    ('48V 420Ah battery', 'battery', 420, 'Ah', 'Unit', None, '', 'No ~21.5kWh SKU in catalogue'),
    ('Huawei battery', 'battery', '', '', 'Unit', None, '', 'Capacity and voltage not stated'),
    ('Eve battery', 'battery', '', '', 'Unit', None, '', 'Capacity and voltage not stated'),
    ('12V 120Ah battery', 'battery', 120, 'Ah', 'Unit', None, '', '12V: retail only'),
    ('24V 300Ah battery', 'battery', 300, 'Ah', 'Unit', None, '', '24V ~7.68kWh; nearest SKU HC-BAT-720-24 (7.2kWh) is not the same rating'),
    ('MPPT 100A', 'mppt_controller', 100, 'A', 'Unit', None, '', 'Candidate supplementary MPPT; voltage and PV limits unknown'),
    ('MPPT 200A', 'mppt_controller', 200, 'A', 'Unit', None, '', 'Voltage and PV limits unknown'),
    ('6mm cable', 'cabling', 6, 'mm2', 'Roll', None, '', 'Roll length not stated; HC-CAB-PV is a priced lot, not comparable'),
    ('4mm cable', 'cabling', 4, 'mm2', 'Roll', None, '', 'Roll length not stated'),
    ('3-way breaker box', 'protection', 3, 'way', 'Unit', None, '', ''),
    ('5-way breaker box', 'protection', 5, 'way', 'Unit', None, '', ''),
    ('8-way breaker box', 'protection', 8, 'way', 'Unit', None, '', ''),
    ('12-way breaker box', 'protection', 12, 'way', 'Unit', None, '', 'Compare with HC-PRO-AC selling ref: see CX-08'),
    ('15-way breaker box', 'protection', 15, 'way', 'Unit', None, '', ''),
    ('24-way breaker box', 'protection', 24, 'way', 'Unit', None, '', ''),
    ('MCCB 200A', 'protection', 200, 'A', 'Unit', None, '', 'Candidate battery DC breaker; AC/DC rating not stated'),
    ('MCCB 125A', 'protection', 125, 'A', 'Unit', None, '', 'Candidate battery DC breaker; AC/DC rating not stated'),
    ('MCCB 160A', 'protection', 160, 'A', 'Unit', None, '', 'Candidate battery DC breaker; AC/DC rating not stated'),
    ('DC SPD', 'protection', '', '', 'Unit', None, 'HC-PRO-SPD-DC', 'Voltage rating not stated; ' + UNVER),
    ('AC SPD', 'protection', '', '', 'Unit', None, 'HC-PRO-SPD-AC', 'Type not stated; ' + UNVER),
    ('Rails', 'mounting', '', '', 'Unit', None, '', 'Unit vs HC-MNT-RAIL "Set" not confirmed'),
    ('ATS 125A (single phase)', 'protection', 125, 'A', 'Unit', None, '', ''),
    ('ATS 125A (3-phase)', 'protection', 125, 'A', 'Unit', None, '', ''),
    ('ATS 63A (single phase)', 'protection', 63, 'A', 'Unit', None, 'HC-PRO-ATS', 'Residential single-phase changeover; ' + UNVER),
    ('ATS 63A (3-phase)', 'protection', 63, 'A', 'Unit', None, '', ''),
    ('560W panel', 'panel', 560, 'W', 'Panel', None, '', 'No 560W SKU in catalogue; import as new supplier model'),
    ('630W panel', 'panel', 630, 'W', 'Panel', None, 'HC-PV-630', 'Same nominal rating as HC-PV-630; ' + UNVER),
    ('6mm double cable', 'cabling', 6, 'mm2', 'Roll', None, '', 'Roll length not stated'),
    ('4mm double cable', 'cabling', 4, 'mm2', 'Roll', None, '', 'Roll length not stated'),
    ('Menshark 1kW inverter', 'inverter', 1, 'kW', 'Unit', None, '', 'Below 5kW: retail only'),
    ('Menshark 2.2kW inverter', 'inverter', 2.2, 'kW', 'Unit', None, '', 'Below 5kW: retail only'),
    ('Menshark 3.2kW inverter', 'inverter', 3.2, 'kW', 'Unit', None, '', 'Below 5kW: retail only'),
    ('Menshark 4.2kW inverter', 'inverter', 4.2, 'kW', 'Unit', None, '', 'Below 5kW: retail only'),
    ('Menshark 6.2kW inverter', 'inverter', 6.2, 'kW', 'Unit', None, '', 'Separate model; do not merge with HC-INV-5K48 (its 6.2kW is PV input, not AC rating)'),
    ('Menshark 10.2kW inverter', 'inverter', 10.2, 'kW', 'Unit', None, '', 'Separate model; not merged with HC-INV-10K48 until datasheet equivalence approved'),
    ('Menshark 11kW inverter (parallel)', 'inverter', 11, 'kW', 'Unit', None, '', 'Separate model'),
    ('Menshark 11kW inverter (non-parallel)', 'inverter', 11, 'kW', 'Unit', None, '', 'Separate model'),
    ('Menshark 12kW inverter', 'inverter', 12, 'kW', 'Unit', None, 'HC-INV-12K48', 'Same nominal rating as HC-INV-12K48; ' + UNVER),
    ('Growatt 5kW inverter', 'inverter', 5, 'kW', 'Unit', None, 'HC-INV-5K48', 'Same nominal rating as HC-INV-5K48; must meet the owner-confirmed 6.2kW PV input; ' + UNVER),
    ('Growatt 6kW inverter', 'inverter', 6, 'kW', 'Unit', None, '', 'Separate model'),
    ('Growatt 12kW inverter', 'inverter', 12, 'kW', 'Unit', None, '', 'Separate model from the HC-INV-12K48 cost reference'),
    ('DC breaker 32A', 'protection', 32, 'A', 'Unit', None, '', 'Candidate PV string breaker'),
    ('DC breaker 20A', 'protection', 20, 'A', 'Unit', None, '', 'Candidate PV string breaker'),
    ('AC breaker 63A', 'protection', 63, 'A', 'Unit', None, '', ''),
    ('AC breaker 32A', 'protection', 32, 'A', 'Unit', None, '', ''),
    ('AC breaker 125A (4P)', 'protection', 125, 'A', 'Unit', None, '', ''),
    ('AC breaker 100A (2P)', 'protection', 100, 'A', 'Unit', None, '', ''),
    ('AVS', 'protection', '', '', 'Unit', None, '', 'Automatic voltage switcher'),
    ('Solar pump 1.5HP', 'appliance', 1.5, 'HP', 'Unit', None, '', ''),
    ('Solar pump 2HP', 'appliance', 2, 'HP', 'Unit', None, '', ''),
    ('Solar air conditioner 1.5HP', 'appliance', 1.5, 'HP', 'Unit', None, '', ''),
    ('Solar air conditioner 2HP', 'appliance', 2, 'HP', 'Unit', None, '', ''),
    ('25mm2 battery cable', 'cabling', 25, 'mm2', 'Metre', None, '', 'Per metre; HC-CAB-BAT is a priced lot, not comparable'),
    ('35mm2 battery cable', 'cabling', 35, 'mm2', 'Metre', None, '', 'Per metre'),
    ('50mm2 battery cable', 'cabling', 50, 'mm2', 'Metre', None, '', 'Per metre'),
    ('75mm2 battery cable', 'cabling', 75, 'mm2', 'Metre', None, '', 'Per metre'),
    ('Cable lug', 'cabling', '', '', 'Piece', None, '', ''),
    ('Middle clamp', 'mounting', '', '', 'Piece', None, '', 'HC-MNT-CLAMP is a priced lot, not comparable'),
    ('End clamp', 'mounting', '', '', 'Piece', None, '', ''),
    ('Roof clamp', 'mounting', '', '', 'Piece', None, '', ''),
    ('Roof bracket (T-shape)', 'mounting', '', '', 'Piece', None, '', ''),
    ('Roof bracket (V-shape)', 'mounting', '', '', 'Piece', None, '', ''),
    ('High-voltage battery', 'battery', '', '', 'Unit', None, '', 'Capacity and voltage not stated'),
    ('High-voltage inverter 50kVA', 'inverter', 50, 'kVA', 'Unit', None, '', 'Commercial; engineering review'),
    ('High-voltage inverter 30kVA', 'inverter', 30, 'kVA', 'Unit', None, '', 'Commercial; engineering review'),
    ('MC4 connectors', 'cabling', '', '', 'Pair', None, '', 'HC-CAB-MC4 is a priced lot, not comparable'),
    ('MC4 Y connector', 'cabling', '', '', 'Unit', None, '', ''),
    ('MC4 3-to-1 connector', 'cabling', '', '', 'Unit', None, '', ''),
]
supplier = [('Menshark',) + m for m in MEN] + [
    ('RT', '6kW inverter', 'inverter', 6, 'kW', 'Unit', None, '', 'Stock UNCONFIRMED per 8 Dec supplier comparison')]
sup_rows, n_by = [], {}
for (s, item, c, rat, u, pu, ghs, cand, note) in supplier:
    n_by[s] = n_by.get(s, 0) + 1
    src, date = (SUP, '2026-12-15') if s == 'Menshark' else ('8 Dec 2026 supplier comparison as quoted in ' + INSTR + ' §16', '2026-12-08')
    pid = f'SUP-{s[:3].upper()}-{n_by[s]:03d}'
    sup_rows.append(dict(supplier_product_id=pid, supplier=s, supplier_item=item,
                         supplier_product_code='MISSING', equipment_class=c, nominal_rating=rat, rating_unit=u, price_unit=pu,
                         manufacturer='Growatt' if item.startswith('Growatt') else ('Menshark' if item.startswith('Menshark') else 'MISSING'),
                         model='MISSING', procurement_price_ghs='PRIVATE', price_date=date, price_status='DATED_REFERENCE_NOT_LIVE',
                         vat_basis='NOT_STATED', stock_status='UNCONFIRMED', lead_time_days='MISSING', warranty='MISSING',
                         candidate_catalogue_sku=cand, technical_equivalence='UNVERIFIED',
                         package_eligibility='RETAIL_ONLY' if (c == 'inverter' and u == 'kW' and rat < 5) else 'PENDING_SPECS',
                         note=note, source=src))
assert len({r['candidate_catalogue_sku'] for r in sup_rows if r['candidate_catalogue_sku']}) == \
    sum(1 for r in sup_rows if r['candidate_catalogue_sku']), 'one supplier cost per catalogue SKU'

def write(name, rows):
    with open(os.path.join(OUT, name), 'w', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader(); w.writerows(rows)

order = ['sku', 'record_type', 'equipment_class', 'item', 'unit', 'architecture_v', 'nominal_rating', 'rating_unit',
         'retail_eligible', 'package_eligibility', 'eligibility_note', 'manufacturer', 'model',
         'historical_selling_ref_ghs', 'historical_high_ref_ghs', 'price_basis', 'mandatory_spec_completeness', 'catalogue_note']
write('equipment_catalogue.csv', [{k: r.get(k, '') for k in order} for r in cat_rows])
write('equipment_specifications.csv', specs)
write('supplier_products.csv', sup_rows)
write('missing_specifications.csv', [s for s in specs if s['status'] == 'MISSING'])
print(f'catalogue {len(cat_rows)} | spec fields {len(specs)} | missing {sum(s["status"] == "MISSING" for s in specs)} '
      f'(mandatory {sum(s["status"] == "MISSING" and s["mandatory"] == "Y" for s in specs)}) | supplier refs {len(sup_rows)}')
