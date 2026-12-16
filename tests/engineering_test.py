"""Engineering acceptance tests (instruction §35 items 1-8, 10) + regeneration invariants.
Run: python3 tests/engineering_test.py   (after engineering/regenerate.py has written engineering/out)"""
import csv
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'engineering'))
from engine import Catalogue, boq_lines, charging_audit, check_pv_input, commercial, design  # noqa: E402

C = Catalogue()
if not C.has_private_costs:
    sys.exit('engineering tests need engineering/private/supplier_costs.csv (private supplier costs; not in the repo)')
# Full results (with cost-based checks) stay private; the public engineering/out holds no costs.
OUT = os.path.join(ROOT, 'engineering', 'private', 'out')
results = []
def t(name, cond, detail=''):
    results.append((name, bool(cond), detail)); print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))

d = design(C, 500, 4, 'B')
t('AT01 500W backup gets ≥5kW/48V package', d['inverter_kw'] >= 5 and C.items[d['inverter_sku']]['architecture_v'] == '48' and d['battery_kwh'] >= 5.12, d['inverter_sku'])
i = C.items['HC-INV-3K24']
t('AT02 3kW/24V inverter retail-eligible, excluded from packages', i['retail_eligible'] == 'Y' and i['package_eligibility'] == 'RETAIL_ONLY')
st, msg = check_pv_input(C, 'HC-INV-5K48', 'HC-PV-630', 10)
t('AT03 5kW + 10×630W fails confirmed PV limit', st == 'FAIL', msg)
st, msg = check_pv_input(C, 'HC-INV-5K48', 'HC-PV-630', 9)
t('AT04a 5kW + 9×630W passes wattage check', st == 'PASS', msg)
d = design(C, 2000, 8, 'BS')
r10 = [f for f in d['findings'] if f['rule_id'] == 'R10_STRING_DESIGN'][0]
t('AT04b …but MPPT/string check UNVERIFIED and package not PASS', r10['status'] == 'UNVERIFIED' and d['engineering_status'] != 'PASS')
d = design(C, 1000, 8, 'B')
t('AT05 1kW × 8h not given a single 5.12kWh battery', d['battery_kwh'] >= 1 * 8 / 0.72 and not (d['battery_sku'] == 'HC-BAT-512-48' and d['battery_qty'] == 1), f"{d['battery_qty']}× {d['battery_sku']}")
d = design(C, 4000, 24, 'B')
t('AT06 large bank with inadequate charging flagged (5kW rejected on charge power)', 'charge power' in d['inverter_reason'] and d['inverter_sku'] != 'HC-INV-5K48', d['inverter_reason'][:90])
a0, a1 = charging_audit(C.P, 5.04, 0, 10), charging_audit(C.P, 5.04, 8, 10)
t('AT07 daytime consumption deducted before battery replenishment', a1['available_for_battery_kwh'] < a0['available_for_battery_kwh'] and a1['shortfall_kwh'] > 0, f"{a0['available_for_battery_kwh']} → {a1['available_for_battery_kwh']} kWh")
d = design(C, 1000, 24, 'BS')
t('AT08 24h autonomy runs full energy + charging assessment (hourly sim)', d['sim'] is not None and any(f['rule_id'] == 'R06_GRID_RECHARGE' for f in d['findings']), str(d['sim']))
d = design(C, 10000, 4, 'B'); L10 = boq_lines(C, d); cm = commercial(C, d, L10)
t('AT10a owner price 12kW GHS15,000 clears the 15% markup on its supplier cost', cm['commercial_status'] != 'MARGIN_BELOW_MIN', cm['commercial_flags'] or 'no flags')
C.owner_prices['HC-INV-12K48'] = dict(C.owner_prices['HC-INV-12K48'], selling_price_ghs='12000')
cm = commercial(C, d, boq_lines(C, d)); C.owner_prices['HC-INV-12K48']['selling_price_ghs'] = '15000'
t('AT10b selling price below cost x 1.15 raises MARGIN_BELOW_MIN', cm['commercial_status'] == 'MARGIN_BELOW_MIN', cm['commercial_flags'][:90])
t('C02 standard markup: cost x 1.25 sets price where no owner price', C.price('HC-BAT-1024-48') == 20625 and C.price_basis('HC-BAT-1024-48') == 'STANDARD_MARKUP_ON_COST' and C.price('HC-PRO-ATS') == 313)
t('C03 owner-confirmed price wins over standard markup', C.price('HC-INV-12K48') == 15000 and C.price_basis('HC-INV-12K48') == 'OWNER_CONFIRMED')
t('C04 no cost -> historical reference kept', C.price('HC-INV-10K48') == 15000 and C.price_basis('HC-INV-10K48') == 'HISTORICAL_REF_UNCONFIRMED')
from engine import retail_check
r = retail_check(C, ['HC-INV-3K24', 'HC-BAT-1024-48'])
t('R21 retail order exempt from package minimums but warns on 24V inverter + 48V battery', r['exempt_from_package_minimums'] and r['status'] == 'CONDITIONAL', r['warnings'][0][:80])
t('R21 retail 24V pair passes', retail_check(C, ['HC-INV-3K24', 'HC-BAT-720-24'])['status'] == 'PASS')
d = design(C, 500, 4, 'B')
ids = {f['rule_id'] for f in d['findings']}
t('R18-R24 rules present in every design', {'R18_PACKAGE_MINIMUM_INVERTER', 'R19_PACKAGE_BATTERY_ARCHITECTURE', 'R20_PACKAGE_MINIMUM_BATTERY', 'R22_CHARGER_DRIVEN_INVERTER_SELECTION', 'R23_EXPANSION_READINESS', 'R24_SPECIFICATION_PROVENANCE'} <= ids)

rows = list(csv.DictReader(open(os.path.join(OUT, 'packages_v2.csv'))))
t('INV01 168 packages regenerated', len(rows) == 168)
import openpyxl
wb = openpyxl.load_workbook(os.path.join(ROOT, 'engineering/source/Hover_Consult_168_Package_BoQ_Approved_v1_HISTORICAL.xlsx'), read_only=True)
v1 = [r[0] for r in wb['Packages'].iter_rows(min_row=2, values_only=True) if r[0]]
t('INV02 package IDs identical to v1', [r['package_id'] for r in rows] == v1)
t('INV03 no package below 5kW / 48V / 5.12kWh', all(float(r['inverter_kw']) >= 5 and float(r['battery_nominal_kwh']) >= 5.12 and '24' not in r['inverter'].split('K')[-1] for r in rows))
t('INV04 no 24V equipment in any v2 BoQ', not any(l['sku'] in ('HC-INV-15H24', 'HC-INV-3K24', 'HC-BAT-720-24', 'HC-BAT-1440-24') for l in csv.DictReader(open(os.path.join(OUT, 'boq_v2.csv')))))
t('INV05 nothing auto-approved or publishable', all(r['engineering_status'] != 'PASS' and r['engineering_approval'] == 'NOT_APPROVED' and r['customer_publishable'] == 'NO' for r in rows))
t('INV09 no package line below 15% markup where cost is known', all(r['commercial_status'] != 'MARGIN_BELOW_MIN' for r in rows))
t('INV06 no 5kW package exceeds confirmed 6.2kW PV', all(float(r['pv_kwp']) <= 6.2 for r in rows if 'HC-INV-5K48' in r['inverter']))
t('INV07 battery autonomy never below requirement', all(float(r['battery_usable_kwh']) * 0.9 + 1e-6 >= float(r['energy_required_ac_kwh']) for r in rows))
t('INV08 v1 workbook unchanged (SHA-256)', __import__('hashlib').sha256(open(os.path.join(ROOT, 'engineering/source/Hover_Consult_168_Package_BoQ_Approved_v1_HISTORICAL.xlsx'), 'rb').read()).hexdigest() == '2517ecb6a9a1517fd9af8cabbf5e3b269177b97d9164ae0b6138779151a917cc')

fails = [r for r in results if not r[1]]
print(f'\n{len(results) - len(fails)}/{len(results)} passed')
open(os.path.join(OUT, 'test_results.txt'), 'w').write('\n'.join(('PASS ' if ok else 'FAIL ') + n + (f' — {dd}' if dd else '') for n, ok, dd in results) + f'\n\n{len(results) - len(fails)}/{len(results)} passed\n')
sys.exit(1 if fails else 0)
