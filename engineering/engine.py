"""Hover Consult package sizing + feasibility engine (hc.feasibility.v2).

Pure functions; no I/O except load_catalogue(). Used by regenerate.py and tests.
Rules and parameters: engineering/rules.json. Equipment: engineering/catalogue/*.csv.
Principle: a value is used only if sourced (OWNER_CONFIRMED / CATALOGUE_*). A rule that needs a
MISSING value returns UNVERIFIED and reports the threshold the datasheet must meet.
"""
import csv
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ORDER = ['PASS', 'CONDITIONAL', 'UNVERIFIED', 'ENGINEERING_REVIEW_REQUIRED', 'FAIL']
INV_LADDER = ['HC-INV-5K48', 'HC-INV-10K48', 'HC-INV-12K48']
PROTECTION_PLACEHOLDERS = ['HC-PRO-BATDC', 'HC-PRO-SPD-AC', 'HC-PRO-ATS']


def worst(statuses):
    return max(statuses, key=ORDER.index) if statuses else 'PASS'


class Catalogue:
    def __init__(self, d=os.path.join(HERE, 'catalogue'), rules=os.path.join(HERE, 'rules.json')):
        rd = lambda f: list(csv.DictReader(open(os.path.join(d, f))))
        self.items = {r['sku']: r for r in rd('equipment_catalogue.csv')}
        self.specs = {}
        for r in rd('equipment_specifications.csv'):
            self.specs[(r['sku'], r['field'])] = r
        self.suppliers = rd('supplier_products.csv')
        # Supplier costs are private (not in the public repo). Overlay them when the private file is present.
        pc = os.environ.get('HC_SUPPLIER_COSTS') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'private', 'supplier_costs.csv')
        self.has_private_costs = os.path.exists(pc)
        costs = {r['supplier_product_id']: r['procurement_price_ghs'] for r in csv.DictReader(open(pc))} if self.has_private_costs else {}
        for s in self.suppliers:
            s['procurement_price_ghs'] = costs.get(s['supplier_product_id'], '')
        self.owner_prices = {r['sku']: r for r in rd('owner_prices.csv')} if os.path.exists(os.path.join(d, 'owner_prices.csv')) else {}
        R = json.load(open(rules))
        self.P = {k: v['value'] for k, v in R['params'].items()}
        self.rules = R

    def spec(self, sku, field):
        """(value as float or str or None, status)"""
        r = self.specs.get((sku, field))
        if not r or r['status'] == 'MISSING' or r['value'] == '':
            return None, 'MISSING'
        try:
            return float(r['value']), r['status']
        except ValueError:
            return r['value'], r['status']

    def standard_price(self, sku):
        """Supplier cost x (1 + STANDARD_MARKUP_ON_COST), rounded to the cedi; None when no supplier cost is mapped."""
        cand = self.procurement_candidate(sku)
        if not cand or 'STANDARD_MARKUP_ON_COST' not in self.P:
            return None
        return float(math.floor(float(cand['procurement_price_ghs']) * (1 + self.P['STANDARD_MARKUP_ON_COST']) + 0.5))  # half up, as Excel ROUND

    def price(self, sku):
        """Selling price used: owner-confirmed price, else supplier cost at the standard markup (owner, 15 Dec 2026),
        else the v1 historical selling reference."""
        if sku in self.owner_prices:
            return float(self.owner_prices[sku]['selling_price_ghs'])
        sp = self.standard_price(sku)
        if sp is not None:
            return sp
        v = self.items[sku]['historical_selling_ref_ghs']
        return float(v) if v not in ('', None) else None

    def price_basis(self, sku):
        if sku in self.owner_prices:
            return 'OWNER_CONFIRMED'
        if self.standard_price(sku) is not None:
            return 'STANDARD_MARKUP_ON_COST'
        return 'HISTORICAL_REF_UNCONFIRMED' if self.items[sku]['historical_selling_ref_ghs'] not in ('', None) else 'MISSING_PRICE'

    def provenance(self, status):
        """R24 provenance class of a spec status."""
        return {'DATASHEET': 'MANUFACTURER_VERIFIED', 'OWNER_CONFIRMED': 'OWNER_CONFIRMED', 'CATALOGUE_NAME': 'OWNER_CATALOGUE',
                'CATALOGUE_NOTE': 'OWNER_CATALOGUE', 'CLASS_ONLY': 'ENGINEERING_ASSUMPTION'}.get(status, 'UNKNOWN')

    def rating(self, sku):
        return float(self.items[sku]['nominal_rating'])

    def eligible(self, cls):
        return [s for s, r in self.items.items() if r['equipment_class'] == cls
                and r['package_eligibility'] in ('PACKAGE_MINIMUM', 'PACKAGE_CANDIDATE', 'PACKAGE_ELIGIBLE')]

    def procurement_candidate(self, sku):
        c = [s for s in self.suppliers if s['candidate_catalogue_sku'] == sku and s['procurement_price_ghs'] not in ('', None)]
        return c[0] if c else None


def check_pv_input(C, inv, pan, n):
    """R09: array W vs inverter max PV input. Uses only OWNER_CONFIRMED/catalogue values."""
    pvmax, _ = C.spec(inv, 'pv_max_w')
    kwp = C.rating(pan) * n / 1000
    if pvmax is None:
        return 'UNVERIFIED', f'{kwp:.2f}kWp; {inv} max PV input MISSING'
    return ('PASS' if kwp * 1000 <= pvmax else 'FAIL'), f'{n}×{int(C.rating(pan))}W = {kwp:.2f}kWp vs confirmed {pvmax / 1000:g}kW max PV'


# ----------------------------------------------------------------------------------- sizing ---
def select_battery(C, req_kwh):
    best = None
    for b in C.eligible('battery'):
        kwh = C.rating(b)
        n = max(1, math.ceil(req_kwh / kwh - 1e-9))
        key = (n * C.price(b), n)
        if best is None or key < best[0]:
            best = (key, b, n)
    return best[1], best[2]


def select_panels(C, kwp_req, cap_w=None):
    """Least historical-reference cost panel set meeting kwp_req, optionally under a confirmed W cap."""
    best = None
    for p in C.eligible('panel'):
        w = C.rating(p)
        n = max(1, math.ceil(kwp_req * 1000 / w - 1e-9))
        if cap_w is not None and n * w > cap_w:
            continue
        key = (n * C.price(p), n)
        if best is None or key < best[0]:
            best = (key, p, n)
    return (best[1], best[2]) if best else (None, None)


def simulate_24h(P, load_kw, kwp, usable_kwh, days=3):
    """Hourly energy simulation (§11) for continuous load. Half-sine PV 06:00-18:00 scaled to
    kWp × PSH × yield per day. Charger power uncapped (charge current MISSING → flagged separately)."""
    daily = kwp * P['PSH'] * P['PV_YIELD']
    shape = [math.sin(math.pi * (h - 6 + 0.5) / 12) if 6 <= h < 18 else 0 for h in range(24)]
    k = daily / sum(shape)
    soc = usable_kwh; trace = []; unmet = 0.0
    for d in range(days):
        for h in range(24):
            pv = shape[h] * k
            need_dc = load_kw / P['INV_EFF']
            net = pv - need_dc
            soc += net
            if soc > usable_kwh:
                soc = usable_kwh
            if soc < 0:
                unmet += -soc; soc = 0
            trace.append(soc)
    last, prev_end = trace[-24:], trace[-25]
    return dict(steady_state=bool(last[-1] >= prev_end - 0.005 * usable_kwh), min_soc_pct=round(min(last) / usable_kwh * 100, 1) if usable_kwh else 0,
                end_day_soc_pct=round(last[-1] / usable_kwh * 100, 1) if usable_kwh else 0,
                unmet_kwh_3d=round(unmet, 2), daily_pv_kwh=round(daily, 2),
                daily_load_dc_kwh=round(load_kw * 24 / P['INV_EFF'], 2))


def charging_audit(P, pv_kwp, daytime_load_kwh, restore_dc_kwh):
    """Daytime load is served first (through the inverter), then the remainder charges the battery (§11)."""
    gen = pv_kwp * P['PSH'] * P['PV_YIELD']
    to_load = min(gen, daytime_load_kwh / P['INV_EFF'])
    avail = gen - to_load
    return dict(daily_generation_kwh=round(gen, 2), used_by_daytime_load_kwh=round(to_load, 2),
                available_for_battery_kwh=round(avail, 2), restore_needed_kwh=round(restore_dc_kwh, 2),
                replenish_ratio=round(avail / restore_dc_kwh, 2) if restore_dc_kwh else None,
                shortfall_kwh=round(max(0.0, restore_dc_kwh - avail), 2))


def design(C, load_w, hours, typ, daytime_load_kwh=None):
    """Size and audit one engineered package. Returns dict(selection, metrics, findings, status)."""
    P = C.P
    L = load_w / 1000.0
    e_ac = L * hours
    e_dc = e_ac / P['INV_EFF']
    req_nom = max(e_ac / (P['DOD'] * P['INV_EFF']), P['MIN_PACKAGE_BATTERY_KWH'])
    bat, bn = select_battery(C, req_nom)
    bkwh = C.rating(bat) * bn
    usable = bkwh * P['DOD']
    is24 = hours >= 24
    window = P['GRID_WINDOW_AFTER_24H_H'] if is24 else 24 - hours
    grid_charge_kw = e_dc / window
    day_kwh = (daytime_load_kwh if daytime_load_kwh is not None else L * P['STD_DAYTIME_LOAD_ON_SOLAR_H'])

    # PV requirement (BS)
    kwp_req = 0.0
    if typ == 'BS':
        need = (L * 24 / P['INV_EFF']) if is24 else (e_dc + day_kwh / P['INV_EFF'])
        kwp_req = need / (P['PSH'] * P['PV_YIELD'])
    solar_charge_kw = (e_dc / P['PSH']) if typ == 'BS' else 0.0   # average over the PSH-equivalent window
    if typ == 'BS' and is24:
        solar_charge_kw = max(0.0, kwp_req * P['PV_YIELD'] - L / P['INV_EFF'])  # surplus at array peak
    charge_need_kw = max(grid_charge_kw, solar_charge_kw)

    # Inverter selection: start at load band, upsize for charging / PV (§7, §8)
    band = next((s for lim, s in P['INVERTER_BANDS_W'] if load_w <= lim), None)
    start = INV_LADDER.index(band) if band else len(INV_LADDER) - 1
    reasons, chosen, envelope_ok = [], None, False
    if band is None:
        reasons.append(f'Load {load_w}W above 9,600W band: largest catalogue inverter used provisionally')
    for inv in INV_LADDER[start:]:
        rated = C.spec(inv, 'rated_ac_w')[0] / 1000
        pvmax, pvst = C.spec(inv, 'pv_max_w')
        why = []
        if charge_need_kw > rated * P['CHARGE_SCREEN_FRACTION_OF_RATED']:
            why.append(f'required charge power {charge_need_kw:.1f}kW > {rated:g}kW rating (planning screen)')
        if typ == 'BS':
            if pvmax is not None:
                if select_panels(C, kwp_req, cap_w=pvmax)[0] is None:
                    why.append(f'required PV {kwp_req:.2f}kWp exceeds confirmed {pvmax/1000:g}kW PV input')
            elif kwp_req > rated * P['PV_DCAC_REVIEW_RATIO']:
                why.append(f'required PV {kwp_req:.1f}kWp > {P["PV_DCAC_REVIEW_RATIO"]}x AC rating (screen)')
        if band is not None and not why:
            chosen, envelope_ok = inv, True
            break
        reasons.append(f'{inv} rejected: ' + '; '.join(why) if why else f'{inv}: load above band')
        chosen = inv
    if chosen != band and envelope_ok:
        reasons.append(f'Upsized from {band} to {chosen}')
    rated = C.spec(chosen, 'rated_ac_w')[0] / 1000
    pvmax, _ = C.spec(chosen, 'pv_max_w')

    pan, pn, kwp = None, 0, 0.0
    if typ == 'BS':
        pan, pn = select_panels(C, kwp_req, cap_w=pvmax if (pvmax and envelope_ok) else None)
        if pan is None:   # never shrink the array to fit (§7): size to requirement and let R09 fail
            pan, pn = select_panels(C, kwp_req)
        kwp = C.rating(pan) * pn / 1000

    # ------------------------------------------------------------------------------- rules ---
    F = []
    add = lambda rid, st, msg: F.append(dict(rule_id=rid, status=st, message=msg))
    add('R18_PACKAGE_MINIMUM_INVERTER', 'PASS' if rated * 1000 >= P['MIN_PACKAGE_INVERTER_W'] else 'FAIL', f'{rated:g}kW inverter')
    iv, bv = C.spec(chosen, 'battery_v_class')[0], C.spec(bat, 'nominal_v')[0]
    add('R19_PACKAGE_BATTERY_ARCHITECTURE', 'PASS' if iv == 48 and bv == 48 else 'FAIL', f'inverter {iv:g}V class, battery {bv:g}V class')
    add('R20_PACKAGE_MINIMUM_BATTERY', 'PASS' if bkwh >= P['MIN_PACKAGE_BATTERY_KWH'] else 'FAIL', f'{bkwh:g}kWh nominal')
    add('R01_VOLTAGE_MATCH', 'PASS' if iv == bv else 'FAIL', 'voltage class match (exact nominal V MISSING)')
    lr = L / rated
    add('R02_INVERTER_LOADING', 'FAIL' if lr > 1 else 'CONDITIONAL' if lr > P['INV_LOAD_TARGET'] else 'PASS',
        f'{lr:.0%} of {rated:g}kW rating (target ≤{P["INV_LOAD_TARGET"]:.0%})')
    add('R03_SURGE', 'UNVERIFIED', 'Inverter surge rating MISSING; appliance starting currents come from site assessment')
    cap_status = C.spec(bat, 'nominal_kwh')[1]
    ar = usable * P['INV_EFF'] / e_ac
    if ar < 1:
        add('R04_AUTONOMY', 'FAIL', f'usable {usable * P["INV_EFF"]:.1f}kWh AC < required {e_ac:.1f}kWh')
    elif cap_status == 'CLASS_ONLY':
        add('R04_AUTONOMY', 'UNVERIFIED', f'meets {e_ac:.1f}kWh on 15kWh-class figure; exact nameplate kWh MISSING')
    else:
        add('R04_AUTONOMY', 'PASS', f'{usable * P["INV_EFF"]:.1f}kWh AC available vs {e_ac:.1f}kWh required ({ar:.2f}x)')
    i_load = load_w / (P['DC_CALC_V'] * P['INV_EFF'])
    i_rated = rated * 1000 / (P['DC_CALC_V'] * P['INV_EFF'])
    add('R05_BATTERY_DISCHARGE', 'UNVERIFIED',
        f'bank must deliver ≥{i_load:.0f}A continuous at load ({i_load / bn:.0f}A/module), {i_rated:.0f}A at inverter rating; BMS discharge A MISSING')
    a_grid = grid_charge_kw * 1000 / P['DC_CALC_V']
    if grid_charge_kw > rated * P['CHARGE_SCREEN_FRACTION_OF_RATED']:
        add('R06_GRID_RECHARGE', 'ENGINEERING_REVIEW_REQUIRED',
            f'restoring {e_dc:.1f}kWh in {window:g}h needs {grid_charge_kw:.1f}kW (~{a_grid:.0f}A) > {rated:g}kW inverter')
    else:
        add('R06_GRID_RECHARGE', 'UNVERIFIED',
            f'restoring {e_dc:.1f}kWh in {window:g}h needs ≥{a_grid:.0f}A grid charge; inverter grid-charge A MISSING')
    a_full = usable * 1000 / P['DC_CALC_V'] / 12
    add('R07_BANK_VS_CHARGER', 'UNVERIFIED',
        f'full {usable:.1f}kWh refill in 12h needs ≥{a_full:.0f}A; inverter max charge A and BMS charge A MISSING')
    sim, audit = None, None
    if typ == 'BS':
        if is24:
            sim = simulate_24h(P, L, kwp, usable)
            ok = sim['unmet_kwh_3d'] == 0 and sim['steady_state']
            add('R08_SOLAR_REPLENISH', 'UNVERIFIED' if ok else 'FAIL',
                f'hourly sim: min SOC {sim["min_soc_pct"]}%, end-of-day {sim["end_day_soc_pct"]}% (steady state: {sim["steady_state"]}), unmet {sim["unmet_kwh_3d"]}kWh/3d'
                + ('; energy-neutral but charger current MISSING' if ok else ''))
        else:
            audit = charging_audit(P, kwp, day_kwh, e_dc)
            ok = audit['replenish_ratio'] is not None and audit['replenish_ratio'] >= 1
            add('R08_SOLAR_REPLENISH', 'UNVERIFIED' if ok else 'FAIL',
                f'{audit["available_for_battery_kwh"]}kWh/day for battery after {audit["used_by_daytime_load_kwh"]}kWh daytime load vs {audit["restore_needed_kwh"]}kWh to restore'
                + ('; needs ≥{:.0f}A solar charge (MISSING)'.format(solar_charge_kw * 1000 / P['DC_CALC_V']) if ok else f'; shortfall {audit["shortfall_kwh"]}kWh'))
        add('R09_PV_INPUT_LIMIT', *check_pv_input(C, chosen, pan, pn))
        add('R10_STRING_DESIGN', 'UNVERIFIED', 'panel Voc/Isc/temp coefficient and inverter MPPT window/current/tracker count MISSING')
    if bn == 1:
        add('R11_BATTERY_PARALLEL', 'PASS', 'single module')
    elif bn > P['BATTERY_MODULES_REVIEW']:
        add('R11_BATTERY_PARALLEL', 'ENGINEERING_REVIEW_REQUIRED', f'{bn} parallel modules: busbar, per-module fusing, BMS limit MISSING')
    else:
        add('R11_BATTERY_PARALLEL', 'UNVERIFIED', f'{bn} modules; BMS parallel limit MISSING')
    add('R12_BMS_COMMS', 'UNVERIFIED', 'battery BMS protocol and inverter compatibility list MISSING')
    if not envelope_ok:
        add('R22_CHARGER_DRIVEN_INVERTER_SELECTION', 'ENGINEERING_REVIEW_REQUIRED', '; '.join(reasons) + ' → split/parallel, supplementary charging or commercial-class design')
    else:
        add('R22_CHARGER_DRIVEN_INVERTER_SELECTION', 'CONDITIONAL' if chosen != band else 'PASS',
            '; '.join(reasons) if chosen != band else f'{band} meets charge ({charge_need_kw:.1f}kW screen) and PV needs')
    add('R13_LOAD_ENVELOPE', 'ENGINEERING_REVIEW_REQUIRED' if band is None else 'PASS',
        f'load {load_w}W above 9,600W band' if band is None else f'load {load_w}W within §8 bands')
    add('R14_PROTECTION_BOQ', 'CONDITIONAL', 'battery DC breaker, AC SPD, ATS' + (', PV isolator + DC SPD' if typ == 'BS' else '')
        + ' have no approved SKU/price; site BoQ required')
    # expansion readiness
    if pvmax is not None:
        head = pvmax - kwp * 1000
        extra = int(head // C.rating(pan)) if pan else int(pvmax // 630)
        exp_msg = f'PV headroom {head / 1000:.2f}kW (+{extra} panels of same model, subject to string design)'
    else:
        exp_msg = 'PV headroom unknown (max PV input MISSING)'
    add('R23_EXPANSION_READINESS', 'UNVERIFIED', exp_msg + f'; inverter output headroom {max(0.0, rated * P["INV_LOAD_TARGET"] - L):.1f}kW to 80% loading'
        + '; battery headroom unknown (BMS parallel limit MISSING)')
    used = [(chosen, f) for f in ('rated_ac_w', 'battery_v_class', 'pv_max_w', 'surge_w', 'max_total_charge_a', 'mppt_v_max')] + \
           [(bat, f) for f in ('nominal_kwh', 'nominal_v', 'cont_discharge_a', 'max_charge_a', 'parallel_max', 'bms_protocol')] + \
           ([(pan, f) for f in ('rated_w', 'voc_v', 'isc_a', 'temp_coeff_voc_pct_c')] if pan else [])
    prov = {}
    for sku, f in used:
        k = C.provenance(C.spec(sku, f)[1]); prov[k] = prov.get(k, 0) + 1
    add('R24_SPECIFICATION_PROVENANCE', 'UNVERIFIED' if prov.get('UNKNOWN') or prov.get('ENGINEERING_ASSUMPTION') else 'PASS',
        ', '.join(f'{k} {v}' for k, v in sorted(prov.items())) + ' (mandatory inputs used by this design)')

    status = worst([f['status'] for f in F])
    blocking = [f['rule_id'] for f in F if f['status'] == status] if status != 'PASS' else []
    return dict(
        load_w=load_w, hours=hours, type=typ,
        inverter_sku=chosen, inverter_qty=1, inverter_kw=rated, inverter_band=band, inverter_reason='; '.join(reasons),
        battery_sku=bat, battery_qty=bn, battery_kwh=round(bkwh, 2), battery_required_kwh=round(req_nom, 2),
        usable_kwh=round(usable, 2), est_backup_h=round(usable * P['INV_EFF'] / L, 1),
        panel_sku=pan or '', panel_qty=pn, pv_kwp=round(kwp, 2), pv_required_kwp=round(kwp_req, 2),
        est_daily_generation_kwh=round(kwp * P['PSH'] * P['PV_YIELD'], 2),
        energy_ac_kwh=round(e_ac, 2), energy_dc_kwh=round(e_dc, 2),
        grid_window_h=window, req_grid_charge_kw=round(grid_charge_kw, 2), req_grid_charge_a=round(a_grid),
        req_solar_charge_kw=round(solar_charge_kw, 2), req_discharge_a=round(i_load),
        est_grid_recharge_h=None,  # needs charger current (MISSING)
        sim=sim, charging=audit, findings=F, engineering_status=status, blocking_rules=blocking)


# ------------------------------------------------------------------------------------ BoQ ---
def boq_lines(C, d):
    """Historical allowance rules (reproduce v1 workbook exactly) + unpriced protection placeholders."""
    L = [(d['inverter_sku'], d['inverter_qty']), (d['battery_sku'], d['battery_qty'])]
    if d['panel_sku']:
        L.append((d['panel_sku'], d['panel_qty']))
    L += [('HC-PRO-AC', d['inverter_qty']), ('HC-CAB-BAT', d['battery_qty']), ('HC-EARTH', 1)]
    n = d['panel_qty']
    if d['type'] == 'B':
        L += [('HC-CAB-B', 1), ('HC-TRK-B', 1)]
        if d['inverter_kw'] >= 10 or d['battery_kwh'] >= 10:
            L.append(('HC-LOG-B', 1))
    else:
        L += [('HC-MNT-PRO', math.ceil(n / 2)), ('HC-MNT-CLAMP', math.ceil(n / 4)), ('HC-MNT-FAST', math.ceil(n / 4)),
              ('HC-TRK-BS', 1), ('HC-LOG-BS', 1)]
        L += [('HC-CAB-BS', 1)] if n < 6 else [('HC-CAB-PV', 1), ('HC-CAB-MC4', math.ceil(n / 6))]
        if n > 20:
            L.append(('HC-PRO-DC', 1))
    ph = PROTECTION_PLACEHOLDERS + (['HC-PRO-PVISO', 'HC-PRO-SPD-DC'] if d['type'] == 'BS' else [])
    if d['battery_qty'] > 2:
        ph.append('HC-PRO-BUSBAR')
    L += [(s, 1) for s in ph]
    out = []
    for sku, q in L:
        p = C.price(sku)
        cand = C.procurement_candidate(sku)
        out.append(dict(sku=sku, item=C.items[sku]['item'], qty=q, unit=C.items[sku]['unit'],
                        unit_selling_ghs=p, amount_selling_ghs=(p * q if p is not None else None),
                        basis='PRICED_REFERENCE' if p is not None else 'MISSING_PRICE', price_basis=C.price_basis(sku),
                        qty_basis='HISTORICAL_ALLOWANCE (site survey required)' if C.items[sku]['equipment_class'] not in ('inverter', 'battery', 'panel') else 'ENGINE_SIZED',
                        procurement_ref_ghs=float(cand['procurement_price_ghs']) if cand else None,
                        procurement_ref_id=cand['supplier_product_id'] if cand else ''))
    return out


def commercial(C, d, lines):
    P = C.P
    mats = sum(l['amount_selling_ghs'] or 0 for l in lines)
    inst_rate = float(C.items['HC-LAB-RES']['historical_selling_ref_ghs'])
    inst = round(mats * inst_rate)
    hw = [l for l in lines if C.items[l['sku']]['equipment_class'] in ('inverter', 'battery', 'panel')]
    hw_sell = sum(l['amount_selling_ghs'] for l in hw)
    covered = [l for l in hw if l['procurement_ref_ghs'] is not None]
    cov_sell = sum(l['amount_selling_ghs'] for l in covered)
    cov_cost = sum(l['procurement_ref_ghs'] * l['qty'] for l in covered)
    mk = P['MIN_MARKUP_ON_COST']
    flags = []
    for l in covered:
        if l['unit_selling_ghs'] < l['procurement_ref_ghs'] * (1 + mk):
            flags.append(f'MARGIN_BELOW_MIN: {l["sku"]} selling GHS{l["unit_selling_ghs"]:,.0f} < cost GHS{l["procurement_ref_ghs"]:,.0f} x {1 + mk:.2f} ({l["procurement_ref_id"]}, if equivalent)')
    missing = [l['sku'] for l in lines if l['basis'] == 'MISSING_PRICE']
    no_cost = [l['sku'] for l in lines if l['procurement_ref_ghs'] is None and l['basis'] != 'MISSING_PRICE']
    unconfirmed = [l['sku'] for l in hw if l['price_basis'] != 'OWNER_CONFIRMED']
    status = ('MARGIN_BELOW_MIN' if flags else 'PENDING_PRICE_AND_COST_DATA')
    return dict(materials_selling_ghs=round(mats), installation_selling_ghs=inst,
                total_selling_ghs=round(mats) + inst, installation_basis=f'HISTORICAL_FORMULA {inst_rate:.0%} of materials (configurable)',
                hardware_selling_ghs=round(hw_sell),
                hardware_cost_coverage_pct=round(cov_sell / hw_sell * 100) if hw_sell else 0,
                covered_hw_procurement_ref_ghs=round(cov_cost),
                covered_hw_indicative_gm_pct=round((cov_sell - cov_cost) / cov_sell * 100, 1) if cov_sell else None,
                min_markup_on_cost=mk, unpriced_items='; '.join(missing), lines_without_cost=len(no_cost),
                hw_prices_unconfirmed='; '.join(sorted(set(unconfirmed))), commercial_flags=' | '.join(flags),
                commercial_status=status, customer_publishable='NO')


# ------------------------------------------------------------------------------- retail ---
def retail_check(C, skus):
    """R21: component retail is exempt from package minimums; flag voltage-class mixes bought together."""
    v = {C.items[s]['equipment_class']: set() for s in skus if s in C.items}
    for s in skus:
        if s in C.items and C.items[s]['architecture_v'] not in ('', None):
            v[C.items[s]['equipment_class']].add(C.items[s]['architecture_v'])
    inv, bat = v.get('inverter', set()), v.get('battery', set())
    warn = []
    if inv and bat and not (inv & bat):
        warn.append(f'Inverter ({"/".join(sorted(inv))}V) and battery ({"/".join(sorted(bat))}V) are different voltage classes and will not work together.')
    if len(inv) > 1 or len(bat) > 1:
        warn.append('Mixed voltage classes in one order: confirm which items go together.')
    return dict(policy='COMPONENT_RETAIL', rule='R21_RETAIL_POLICY_EXEMPTION', exempt_from_package_minimums=True,
                status='CONDITIONAL' if warn else 'PASS', warnings=warn)
