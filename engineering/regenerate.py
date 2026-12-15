#!/usr/bin/env python3
"""Phase 3: regenerate the 168 technical packages on the 5kW/48V + 5.12kWh platform.

Same 14 load bands × 6 durations × B/BS and the same package IDs as the historical v1 workbook.
The v1 workbook is read only. Outputs (CSV/JSON) go to <out_dir>.

usage: python3 engineering/regenerate.py <historical_boq.xlsx> <out_dir>
"""
import csv
import json
import os
import sys

import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import Catalogue, boq_lines, commercial, design  # noqa: E402

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
C = Catalogue()

wb = openpyxl.load_workbook(SRC, read_only=True, data_only=True)
def sheet(name):
    it = wb[name].iter_rows(values_only=True); h = next(it)
    return [dict(zip(h, r)) for r in it if r[0]]
pk, boq = sheet('Packages'), sheet('BoQ')
orig_lines = {}
for r in boq:
    orig_lines.setdefault(r['Package'], []).append(r)

def orig_hw(pid):
    o = {'inv': '', 'bat': '', 'pv': ''}
    cost = sell = 0.0
    for r in orig_lines[pid]:
        k = r['SKU'].split('-')[1]
        key = {'INV': 'inv', 'BAT': 'bat', 'PV': 'pv'}.get(k)
        if key:
            o[key] = f"{r['Qty']}× {r['SKU']}"
            cand = C.procurement_candidate(r['SKU'])
            if cand:
                sell += r['Amount GHS']; cost += float(cand['procurement_price_ghs']) * r['Qty']
    o['gm'] = round((sell - cost) / sell * 100, 1) if sell else None
    return o

rows, finds, lines_all = [], [], []
for p in pk:
    pid = p['Package']
    d = design(C, p['Load W'], p['Hours'], p['Type'])
    L = boq_lines(C, d)
    cm = commercial(C, d, L)
    o = orig_hw(pid)
    inv_new = f"{d['inverter_qty']}× {d['inverter_sku']}"
    bat_new = f"{d['battery_qty']}× {d['battery_sku']}"
    pv_new = f"{d['panel_qty']}× {d['panel_sku']}" if d['panel_sku'] else ''
    changed = [k for k, a, b in [('inverter', o['inv'], inv_new), ('battery', o['bat'], bat_new), ('pv', o['pv'], pv_new)] if a != b]
    sim = d['sim'] or {}
    ch = d['charging'] or {}
    rows.append(dict(
        package_id=pid, design_version='v2-2026-12-13', type=d['type'], load_w=d['load_w'], backup_h=d['hours'],
        inverter=inv_new, inverter_kw=d['inverter_kw'], inverter_band=d['inverter_band'] or 'ABOVE_BANDS',
        inverter_selection_reason=d['inverter_reason'],
        battery=bat_new, battery_nominal_kwh=d['battery_kwh'], battery_required_kwh=d['battery_required_kwh'],
        battery_usable_kwh=d['usable_kwh'], est_backup_h_at_load=d['est_backup_h'],
        pv=pv_new, pv_kwp=d['pv_kwp'], pv_required_kwp=d['pv_required_kwp'], est_daily_generation_kwh=d['est_daily_generation_kwh'],
        energy_required_ac_kwh=d['energy_ac_kwh'], energy_from_battery_dc_kwh=d['energy_dc_kwh'],
        grid_window_h=d['grid_window_h'], req_grid_charge_kw=d['req_grid_charge_kw'], req_grid_charge_a_48v=d['req_grid_charge_a'],
        req_solar_charge_kw=d['req_solar_charge_kw'], req_discharge_a_48v=d['req_discharge_a'],
        est_recharge_h='UNVERIFIED (charger A missing)',
        solar_available_for_battery_kwh=ch.get('available_for_battery_kwh', ''), solar_replenish_ratio=ch.get('replenish_ratio', ''),
        sim24_min_soc_pct=sim.get('min_soc_pct', ''), sim24_end_soc_pct=sim.get('end_day_soc_pct', ''), sim24_unmet_kwh=sim.get('unmet_kwh_3d', ''),
        engineering_status=d['engineering_status'], blocking_rules=' '.join(d['blocking_rules']),
        fail_rules=' '.join(f['rule_id'] for f in d['findings'] if f['status'] == 'FAIL'),
        review_rules=' '.join(f['rule_id'] for f in d['findings'] if f['status'] == 'ENGINEERING_REVIEW_REQUIRED'),
        **cm,
        orig_inverter=o['inv'], orig_battery=o['bat'], orig_pv=o['pv'],
        orig_battery_kwh=p['Battery kWh'], orig_pv_kwp=p['PV kWp'],
        orig_materials_ghs=p['Materials GHS'], orig_installation_ghs=p['Installation GHS'], orig_total_ghs=p['Total GHS'],
        orig_covered_hw_indicative_gm_pct=o['gm'],
        equipment_changed=','.join(changed) or 'none',
        delta_materials_ghs=cm['materials_selling_ghs'] - p['Materials GHS'],
        delta_total_ghs=cm['total_selling_ghs'] - p['Total GHS'],
        delta_total_pct=round((cm['total_selling_ghs'] - p['Total GHS']) / p['Total GHS'] * 100, 1),
        engineering_approval='NOT_APPROVED', commercial_approval='NOT_APPROVED',
    ))
    for f in d['findings']:
        finds.append(dict(package_id=pid, **f))
    for l in L:
        lines_all.append(dict(package_id=pid, **l))

def write(name, data):
    with open(os.path.join(OUT, name), 'w', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(data[0].keys())); w.writeheader(); w.writerows(data)
write('packages_v2.csv', rows)
write('feasibility_findings_v2.csv', finds)
write('boq_v2.csv', lines_all)
json.dump(dict(schema='hc.packages.v2', revision='2026-12-13', rules='hc.feasibility.rules.v2',
               params=C.P, customer_publishable=False, packages=rows),
          open(os.path.join(OUT, 'packages_v2.json'), 'w'), indent=1, ensure_ascii=False, default=str)

big = [dict(package_id=r['package_id'], type=r['type'], load_w=r['load_w'], backup_h=r['backup_h'],
            band_inverter=r['inverter_band'], selected_inverter=r['inverter'],
            outcome=('ENGINEERING_REVIEW_REQUIRED: no single catalogue inverter suffices; needs split/parallel design or supplementary charging (e.g. MPPT controller, specs MISSING)'
                     if 'R22_CHARGER_DRIVEN_INVERTER_SELECTION' in r['review_rules'] or r['inverter_band'] == 'ABOVE_BANDS'
                     else 'UPSIZED to next inverter class'),
            reason=r['inverter_selection_reason'], req_grid_charge_kw=r['req_grid_charge_kw'], req_solar_charge_kw=r['req_solar_charge_kw'],
            pv_required_kwp=r['pv_required_kwp'])
       for r in rows if r['inverter_band'] != r['inverter'].split('× ')[1]]
write('packages_requiring_larger_inverter.csv', big)
print('larger inverter / supplementary charging:', len(big))
from collections import Counter
print('engineering', dict(Counter(r['engineering_status'] for r in rows)))
print('commercial', dict(Counter(r['commercial_status'] for r in rows)))
print('inverters', dict(Counter(r['inverter'] for r in rows)))
print('changed', dict(Counter(r['equipment_changed'] for r in rows)))
