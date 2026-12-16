// Engineered-package recommendation (Route 3: "I need backup / solar").
// Port of engineering/engine.py design(): 5kW/48V/5.12kWh minimum platform, §8 bands, charger- and PV-driven
// inverter escalation (R22), confirmed 6.2kW PV limit on the 5kW unit, energy-based battery sizing, hourly
// simulation for 24h solar. Config: RecommendationConfig.gs (generated). Parity with Python: tests/recommendation.test.js.
// Output is customer-safe: no costs, no margins, no supplier data. Unknown specs never produce PASS.

const REC_ORDER_ = ['PASS', 'CONDITIONAL', 'UNVERIFIED', 'ENGINEERING_REVIEW_REQUIRED', 'FAIL'];

function recSelectBattery_(reqKwh) {
  let best = null;
  for (const b of REC_CONFIG_.batteries) {
    const n = Math.max(1, Math.ceil(reqKwh / b.kwh - 1e-9)), key = [n * b.sel, n];
    if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && key[1] < best.key[1])) best = { key, b, n };
  }
  return { battery: best.b, qty: best.n };
}

function recSelectPanels_(kwpReq, capW) {
  let best = null;
  for (const p of REC_CONFIG_.panels) {
    const n = Math.max(1, Math.ceil(kwpReq * 1000 / p.w - 1e-9));
    if (capW != null && n * p.w > capW) continue;
    const key = [n * p.sel, n];
    if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && key[1] < best.key[1])) best = { key, p, n };
  }
  return best ? { panel: best.p, qty: best.n } : null;
}

function recSimulate24h_(P, loadKw, kwp, usable) {
  const daily = kwp * P.PSH * P.PV_YIELD, shape = [];
  for (let h = 0; h < 24; h++) shape.push(h >= 6 && h < 18 ? Math.sin(Math.PI * (h - 6 + 0.5) / 12) : 0);
  const k = daily / shape.reduce((a, b) => a + b, 0), trace = [];
  let soc = usable, unmet = 0;
  for (let d = 0; d < 3; d++) for (let h = 0; h < 24; h++) {
    soc += shape[h] * k - loadKw / P.INV_EFF;
    if (soc > usable) soc = usable;
    if (soc < 0) { unmet += -soc; soc = 0; }
    trace.push(soc);
  }
  const last = trace.slice(-24), prevEnd = trace[trace.length - 25];
  return { steadyState: last[23] >= prevEnd - 0.005 * usable, unmetKwh: Math.round(unmet * 100) / 100,
           minSocPct: Math.round(Math.min(...last) / usable * 1000) / 10 };
}

function recommendDesign_(loadW, hours, type, daytimeLoadKwh) {
  const P = REC_CONFIG_.params, L = loadW / 1000, eAc = L * hours, eDc = eAc / P.INV_EFF, is24 = hours >= 24;
  const reqNom = Math.max(eAc / (P.DOD * P.INV_EFF), P.MIN_PACKAGE_BATTERY_KWH);
  const { battery, qty: bn } = recSelectBattery_(reqNom), bkwh = battery.kwh * bn, usable = bkwh * P.DOD;
  const windowH = is24 ? P.GRID_WINDOW_AFTER_24H_H : 24 - hours, gridKw = eDc / windowH;
  const dayKwh = daytimeLoadKwh != null ? daytimeLoadKwh : L * P.STD_DAYTIME_LOAD_ON_SOLAR_H;
  let kwpReq = 0;
  if (type === 'BS') kwpReq = (is24 ? L * 24 / P.INV_EFF : eDc + dayKwh / P.INV_EFF) / (P.PSH * P.PV_YIELD);
  let solarKw = type === 'BS' ? eDc / P.PSH : 0;
  if (type === 'BS' && is24) solarKw = Math.max(0, kwpReq * P.PV_YIELD - L / P.INV_EFF);
  const chargeKw = Math.max(gridKw, solarKw), F = [], add = (id, s, m) => F.push({ rule: id, status: s, message: m });

  const ladder = REC_CONFIG_.inverters, bandRow = P.INVERTER_BANDS_W.find(b => loadW <= b[0]), band = bandRow ? bandRow[1] : null;
  const start = band ? ladder.findIndex(i => i.sku === band) : ladder.length - 1;
  let chosen = null, envelopeOk = false; const reasons = [];
  if (!band) reasons.push(`Load ${loadW}W above 9,600W band`);
  for (const inv of ladder.slice(start)) {
    const rated = inv.ratedW / 1000, why = [];
    if (chargeKw > rated * P.CHARGE_SCREEN_FRACTION_OF_RATED) why.push(`charge power ${chargeKw.toFixed(1)}kW > ${rated}kW`);
    if (type === 'BS') {
      if (inv.pvMaxW != null) { if (!recSelectPanels_(kwpReq, inv.pvMaxW)) why.push(`PV ${kwpReq.toFixed(2)}kWp > ${inv.pvMaxW / 1000}kW limit`); }
      else if (kwpReq > rated * P.PV_DCAC_REVIEW_RATIO) why.push(`PV ${kwpReq.toFixed(1)}kWp > ${P.PV_DCAC_REVIEW_RATIO}x AC rating`);
    }
    chosen = inv;
    if (band && !why.length) { envelopeOk = true; break; }
    if (why.length) reasons.push(`${inv.sku} rejected: ${why.join('; ')}`);
  }
  const rated = chosen.ratedW / 1000;
  let panel = null, pn = 0, kwp = 0;
  if (type === 'BS') {
    const s = recSelectPanels_(kwpReq, chosen.pvMaxW != null && envelopeOk ? chosen.pvMaxW : null) || recSelectPanels_(kwpReq, null);
    panel = s.panel; pn = s.qty; kwp = panel.w * pn / 1000;
  }
  // Rules (same IDs as engineering/rules.json)
  add('R18_PACKAGE_MINIMUM_INVERTER', rated * 1000 >= P.MIN_PACKAGE_INVERTER_W ? 'PASS' : 'FAIL', `${rated}kW inverter`);
  add('R19_PACKAGE_BATTERY_ARCHITECTURE', chosen.v === 48 && battery.v === 48 ? 'PASS' : 'FAIL', '48V class');
  add('R20_PACKAGE_MINIMUM_BATTERY', bkwh >= P.MIN_PACKAGE_BATTERY_KWH ? 'PASS' : 'FAIL', `${bkwh}kWh nominal`);
  const lr = L / rated;
  add('R02_INVERTER_LOADING', lr > 1 ? 'FAIL' : lr > P.INV_LOAD_TARGET ? 'CONDITIONAL' : 'PASS', `${Math.round(lr * 100)}% of rating`);
  add('R03_SURGE', 'UNVERIFIED', 'Inverter surge rating not yet confirmed');
  const ar = usable * P.INV_EFF / eAc;
  add('R04_AUTONOMY', ar < 1 ? 'FAIL' : battery.capacityStatus === 'CLASS_ONLY' ? 'UNVERIFIED' : 'PASS', `${(usable * P.INV_EFF).toFixed(1)}kWh available vs ${eAc.toFixed(1)}kWh`);
  add('R05_BATTERY_DISCHARGE', 'UNVERIFIED', 'Battery discharge rating not yet confirmed');
  add('R06_GRID_RECHARGE', gridKw > rated * P.CHARGE_SCREEN_FRACTION_OF_RATED ? 'ENGINEERING_REVIEW_REQUIRED' : 'UNVERIFIED', `needs ${gridKw.toFixed(1)}kW recharge in ${windowH}h`);
  add('R07_BANK_VS_CHARGER', 'UNVERIFIED', 'Charger current not yet confirmed');
  if (type === 'BS') {
    let ok;
    if (is24) { const sim = recSimulate24h_(P, L, kwp, usable); ok = sim.unmetKwh === 0 && sim.steadyState; }
    else { const gen = kwp * P.PSH * P.PV_YIELD, avail = gen - Math.min(gen, dayKwh / P.INV_EFF); ok = avail / eDc >= 1; }
    add('R08_SOLAR_REPLENISH', ok ? 'UNVERIFIED' : 'FAIL', ok ? 'solar refills the battery on a typical day' : 'solar cannot refill the battery on a typical day');
    add('R09_PV_INPUT_LIMIT', chosen.pvMaxW == null ? 'UNVERIFIED' : kwp * 1000 <= chosen.pvMaxW ? 'PASS' : 'FAIL', `${kwp.toFixed(2)}kWp`);
    add('R10_STRING_DESIGN', 'UNVERIFIED', 'String layout confirmed from datasheets');
  }
  add('R11_BATTERY_PARALLEL', bn === 1 ? 'PASS' : bn > P.BATTERY_MODULES_REVIEW ? 'ENGINEERING_REVIEW_REQUIRED' : 'UNVERIFIED', `${bn} module(s)`);
  add('R12_BMS_COMMS', 'UNVERIFIED', 'Battery communication compatibility not yet confirmed');
  add('R13_LOAD_ENVELOPE', band ? 'PASS' : 'ENGINEERING_REVIEW_REQUIRED', `${loadW}W`);
  add('R22_CHARGER_DRIVEN_INVERTER_SELECTION', !envelopeOk ? 'ENGINEERING_REVIEW_REQUIRED' : chosen.sku !== band ? 'CONDITIONAL' : 'PASS', reasons.join('; ') || 'band inverter suffices');
  add('R23_EXPANSION_READINESS', 'UNVERIFIED', chosen.pvMaxW != null ? `PV headroom ${((chosen.pvMaxW - kwp * 1000) / 1000).toFixed(2)}kW` : 'PV headroom pending datasheet');
  add('R24_SPECIFICATION_PROVENANCE', 'UNVERIFIED', 'Some mandatory specifications are not yet manufacturer-verified');
  const status = F.reduce((w, f) => REC_ORDER_.indexOf(f.status) > REC_ORDER_.indexOf(w) ? f.status : w, 'PASS');
  return {
    policy: 'ENGINEERED_PACKAGE', loadW, hours, type, status,
    inverter: { sku: chosen.sku, kw: rated }, battery: { sku: battery.sku, qty: bn, nominalKwh: Math.round(bkwh * 100) / 100, usableKwh: Math.round(usable * 100) / 100 },
    solar: panel ? { sku: panel.sku, qty: pn, kwp: Math.round(kwp * 100) / 100 } : null,
    estBackupHours: Math.round(usable * P.INV_EFF / L * 10) / 10,
    estDailySolarKwh: Math.round(kwp * P.PSH * P.PV_YIELD * 100) / 100,
    upgrade: chosen.pvMaxW != null && panel ? `Room for about ${((chosen.pvMaxW - kwp * 1000) / 1000).toFixed(1)}kW more solar on this inverter; batteries can be added within the battery maker's limit.`
      : 'Batteries and solar can be added within the equipment limits confirmed at survey.',
    findings: F,
  };
}

// Nearest standard package at or above the request (same 168 IDs as the v2 database).
function recNearestPackageId_(loadW, hours, type) {
  const loads = [500, 800, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 5000, 6000, 7000, 8000, 10000], hrs = [4, 6, 8, 10, 12, 24];
  const l = loads.find(x => x >= loadW), h = hrs.find(x => x >= hours);
  return l && h ? `HC-${l}-${h}H-${type}` : null;
}

function portalRecommend_(p) {
  const loadW = Number(p && p.loadW), hours = Number(p && p.hours), type = p && p.type;
  if (!Number.isFinite(loadW) || loadW < 100 || loadW > 50000 || !Number.isFinite(hours) || hours < 1 || hours > 24 || !['B', 'BS'].includes(type)) fail_('INVALID_INPUT');
  let day = null;
  if (p.daytimeLoadKwh !== undefined && p.daytimeLoadKwh !== null && p.daytimeLoadKwh !== '') {
    day = Number(p.daytimeLoadKwh); if (!Number.isFinite(day) || day < 0 || day > 500) fail_('INVALID_INPUT');
  }
  const d = recommendDesign_(Math.round(loadW), hours, type, day);
  const packageId = recNearestPackageId_(loadW, hours, type), live = packageId && typeof ppPackagePriceSafe_ === 'function' ? ppPackagePriceSafe_(packageId) : null;
  // Design selection stays identical to the engineering BoQ (same 168 designs), so the price below matches it.
  // customerPrice: whole GHS for the nearest standard package, only when the owner has switched package prices on
  // and every BoQ line has a selling price. Never a cost or a margin.
  return Object.assign({ packageId, customerPrice: live ? { residentialGhs: live.residential, institutionalGhs: live.institutional, packageId } : null,
    priceNote: live ? 'Estimated price for the nearest standard package, including installation, excluding tax. Confirmed in your formal quotation after an engineer checks the design.'
      : 'Your price is confirmed in a formal quotation after an engineer checks the design.' }, d,
    { findings: d.findings.filter(f => f.status === 'FAIL' || f.status === 'ENGINEERING_REVIEW_REQUIRED').map(f => f.rule) });
}
