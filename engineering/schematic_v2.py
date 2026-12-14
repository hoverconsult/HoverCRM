"""Parametric single-line schematic per regenerated v2 package (hc.schematic.v2).
Drawn only from engineering/out/packages_v2.csv; ratings shown are engine values, unknown datasheet
values are labelled as pending. Not a construction drawing.
usage: python3 engineering/schematic_v2.py <out_dir> [--customer <dir>]
--customer also writes customer copies (no engineering status, no internal footer) for the Solar Mall."""
import sys, json, math, csv, os
import pandas as pd

OUT = sys.argv[1]; CUST = sys.argv[sys.argv.index('--customer') + 1] if '--customer' in sys.argv else None; SD = f'{OUT}/schematics'; os.makedirs(SD, exist_ok=True)
d = pd.read_csv(f'{OUT}/packages_v2.csv')
CAT = {r['sku']: r for r in csv.DictReader(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'catalogue', 'equipment_catalogue.csv')))}
rate = lambda sku: float(CAT[sku]['nominal_rating'])
STCOL = {'PASS': '#2E7D32', 'CONDITIONAL': '#F5B91B', 'UNVERIFIED': '#F5B91B', 'ENGINEERING_REVIEW_REQUIRED': '#E67E22', 'FAIL': '#C0392B'}
NAVY, BLUE, GOLD, LIGHT, GREY, RED, INK = '#071B31', '#075CAA', '#F5B91B', '#F4F7FB', '#526479', '#C0392B', '#0B1F33'
MCB = [16, 20, 25, 32, 40, 50, 63, 80, 100, 125]
def mcb(i): return next(b for b in MCB if b >= i)
esc = lambda s: str(s).replace('&', '&amp;').replace('<', '&lt;')

def box(x, y, w, h, title, sub='', fill='#FFFFFF', stroke=NAVY, tcol=NAVY, r=10, sw=2):
    s = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'
    lines = [title] + ([sub] if isinstance(sub, str) and sub else list(sub) if sub else [])
    ty = y + h / 2 - (len(lines) - 1) * 8 + 5
    for i, t in enumerate(lines):
        s += f'<text x="{x + w/2}" y="{ty + i*16}" text-anchor="middle" font-size="{13 if i == 0 else 11}" font-weight="{700 if i == 0 else 400}" fill="{tcol if i == 0 else GREY}">{esc(t)}</text>'
    return s

def wire(pts, col, dash=None, w=4):
    p = ' '.join(f'{x},{y}' for x, y in pts)
    return f'<polyline points="{p}" fill="none" stroke="{col}" stroke-width="{w}" stroke-linejoin="round"{f" stroke-dasharray={chr(34)}{dash}{chr(34)}" if dash else ""}/>'

def panels(x, y, n, maxshow=20, cols=10):
    s = ''; show = min(n, maxshow)
    for i in range(show):
        cx, cy = x + (i % cols) * 26, y + (i // cols) * 34
        s += f'<rect x="{cx}" y="{cy}" width="22" height="30" rx="2" fill="{BLUE}" stroke="{NAVY}" stroke-width="1"/>'
        s += f'<line x1="{cx+11}" y1="{cy}" x2="{cx+11}" y2="{cy+30}" stroke="#7FB2E5" stroke-width="0.8"/><line x1="{cx}" y1="{cy+15}" x2="{cx+22}" y2="{cy+15}" stroke="#7FB2E5" stroke-width="0.8"/>'
    return s, show

def batteries(x, y, n, maxshow=8):
    s = ''; show = min(n, maxshow)
    for i in range(show):
        cx = x + i * 44
        s += f'<rect x="{cx}" y="{y}" width="36" height="56" rx="4" fill="{NAVY}" stroke="{GOLD}" stroke-width="1.5"/>'
        s += f'<rect x="{cx+8}" y="{y+10}" width="20" height="30" rx="2" fill="none" stroke="{GOLD}" stroke-width="1.2"/>'
        lvl = 24; s += f'<rect x="{cx+10}" y="{y+38-lvl}" width="16" height="{lvl}" fill="{GOLD}" opacity="0.85"/>'
        s += f'<text x="{cx+18}" y="{y+52}" text-anchor="middle" font-size="7" fill="#FFFFFF">LiFePO4</text>'
    return s, show

def earth(x, y):
    return (f'<line x1="{x}" y1="{y}" x2="{x}" y2="{y+14}" stroke="#2E7D32" stroke-width="3"/>'
            + ''.join(f'<line x1="{x-w}" y1="{y+14+i*5}" x2="{x+w}" y2="{y+14+i*5}" stroke="#2E7D32" stroke-width="3"/>' for i, w in enumerate([12, 8, 4])))

def svg_for(r, customer=False):
    pid, typ = r.package_id, r.type
    inv_q, inv_sku = r.inverter.split('× '); inv_q = int(inv_q)
    bat_q, bat_sku = r.battery.split('× '); bat_q = int(bat_q)
    vbat = float(CAT[inv_sku]['architecture_v']); kw = float(r.inverter_kw)
    ibrk = mcb(kw * 1000 / 230 * 1.25)
    has_pv = typ == 'BS' and isinstance(r.pv, str) and r.pv
    W, Hh = 1200, 820
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {Hh}" width="{W}" height="{Hh}" font-family="Arial, Helvetica, sans-serif" role="img" aria-label="Single-line diagram {pid}">',
         f'<title>{pid} single-line diagram — Hover Consult</title>',
         f'<rect width="{W}" height="{Hh}" fill="{LIGHT}"/>',
         f'<rect width="{W}" height="92" fill="{NAVY}"/>',
         f'<rect y="92" width="{W}" height="5" fill="{GOLD}"/>',
         # logo mark
         f'<g transform="translate(34,18)"><circle cx="28" cy="28" r="27" fill="none" stroke="{GOLD}" stroke-width="2"/>'
         + ''.join(f'<rect x="{12+c*11}" y="{14+rr*10}" width="9" height="8" rx="1.5" fill="{BLUE}" transform="skewX(-12)"/>' for rr in range(3) for c in range(3))
         + f'<path d="M44 12 A20 20 0 0 1 16 46 A24 24 0 0 0 44 12Z" fill="{GOLD}"/></g>',
         f'<text x="100" y="46" font-size="26" font-weight="800" fill="#FFFFFF" letter-spacing="1">HOVER</text>',
         f'<text x="100" y="70" font-size="15" font-weight="700" fill="#3B8EEA" letter-spacing="4">CONSULT</text>',
         f'<text x="{W-34}" y="40" text-anchor="end" font-size="22" font-weight="700" fill="{GOLD}">{pid}</text>']
    sub = f'{kw:g}kW hybrid inverter · {r.battery_nominal_kwh:g}kWh LiFePO4' + (f' · {r.pv_kwp:g}kWp solar' if has_pv else ' · Backup only (no solar)')
    s.append(f'<text x="{W-34}" y="64" text-anchor="end" font-size="14" fill="#FFFFFF">{esc(sub)}</text>')
    s.append(f'<text x="{W-34}" y="83" text-anchor="end" font-size="12" fill="#AAB9C8">Designed for {r.load_w:g}W load · {r.backup_h:g}h backup</text>')
    if not customer:
        sc = STCOL.get(r.engineering_status, GREY)
        s.append(f'<rect x="{W-330}" y="108" width="296" height="28" rx="14" fill="{sc}"/>')
        s.append(f'<text x="{W-182}" y="127" text-anchor="middle" font-size="12" font-weight="700" fill="#FFFFFF">{esc(r.engineering_status.replace("_", " "))}</text>')
    s.append(f'<text x="34" y="128" font-size="17" font-weight="700" fill="{NAVY}">System connection diagram (single-line)</text>')

    INV = (490, 300, 240, 150)  # x,y,w,h
    ix, iy, iw, ih = INV
    # --- PV path
    if has_pv:
        pq, psku = r.pv.split('× '); pq = int(pq); pw = int(rate(psku))
        ps, show = panels(40, 160, pq)
        s.append(ps)
        rows_used = math.ceil(show / 10)
        ly = 160 + rows_used * 34 + 14
        more = f' (showing {show})' if pq > show else ''
        s.append(f'<text x="40" y="{ly}" font-size="13" font-weight="700" fill="{NAVY}">Solar array: {pq} × {pw}W = {r.pv_kwp:g}kWp</text>')
        s.append(f'<text x="40" y="{ly+16}" font-size="11" fill="{GREY}">String layout pending MPPT/panel datasheets{more}</text>')
        title = 'PV combiner box' if pq > 20 else 'PV DC isolator + SPD'
        if inv_sku == 'HC-INV-5K48':
            head = 6.2 - float(r.pv_kwp)
            s.append(f'<text x="40" y="{ly+32}" font-size="11" fill="{BLUE}">Expansion: +{head:.2f}kW PV (+{int(head*1000 // pw)} × {pw}W) to 6.2kW limit</text>')
        else:
            s.append(f'<text x="40" y="{ly+32}" font-size="11" fill="{GREY}">PV input limit pending datasheet</text>')
        s.append(box(310, 175, 150, 64, title, ['DC SPD + isolator', 'ratings per string Voc' if pq <= 20 else 'string fuses per datasheet']))
        s.append(wire([(296, 207), (310, 207)], GOLD))
        s.append(wire([(460, 207), (560, 207), (560, 300)], GOLD))
        s.append(f'<text x="566" y="260" font-size="11" fill="{GREY}">PV DC → MPPT</text>')
    else:
        s.append(box(40, 165, 260, 74, 'Solar upgrade-ready', ['add panels later: hybrid inverter', 'already has solar charging input'], fill='#FFFFFF', stroke=GOLD))
    # --- Grid / generator path
    gy = 560
    s.append(box(40, gy - 40, 150, 70, 'Grid supply (ECG)', '230V AC single-phase'))
    s.append(box(40, gy + 70, 150, 60, 'Generator', '(optional input)', fill='#FFFFFF', stroke=GREY))
    s.append(box(240, gy - 40, 130, 70, 'Changeover / ATS', f'{max(ibrk, 40)}A 2-pole'))
    s.append(wire([(190, gy - 5), (240, gy - 5)], BLUE))
    s.append(wire([(190, gy + 100), (215, gy + 100), (215, gy + 15), (240, gy + 15)], BLUE, dash='8 6'))
    s.append(box(400, gy - 40, 120, 70, 'AC input', [f'{ibrk}A MCB', 'Type 2 SPD 275V']))
    s.append(wire([(370, gy - 5), (400, gy - 5)], BLUE))
    s.append(wire([(520, gy - 5), (540, gy - 5), (540, iy + ih)], BLUE))
    s.append(f'<text x="546" y="{iy+ih+40}" font-size="11" fill="{GREY}">AC in</text>')
    # --- inverter
    s.append(f'<rect x="{ix}" y="{iy}" width="{iw}" height="{ih}" rx="14" fill="{NAVY}" stroke="{GOLD}" stroke-width="3"/>')
    s.append(f'<text x="{ix+iw/2}" y="{iy+42}" text-anchor="middle" font-size="16" font-weight="700" fill="#FFFFFF">Hybrid inverter</text>')
    s.append(f'<text x="{ix+iw/2}" y="{iy+68}" text-anchor="middle" font-size="22" font-weight="800" fill="{GOLD}">{(str(inv_q)+" × ") if inv_q > 1 else ""}{rate(inv_sku):g}kW · {vbat:.0f}V</text>')
    s.append(f'<text x="{ix+iw/2}" y="{iy+92}" text-anchor="middle" font-size="10.5" fill="#AAB9C8">{"MPPT solar charger · " if has_pv else ""}AC charger · pure sine</text>')
    s.append(f'<text x="{ix+iw/2}" y="{iy+112}" text-anchor="middle" font-size="11" fill="#AAB9C8">{inv_sku}</text>')
    s.append(wire([(ix + iw - 30, iy + ih), (ix + iw - 30, 480), (800, 480), (800, 547), (840, 547)], '#2E7D32', dash='4 4', w=2))
    s.append(earth(800, 547))
    # --- battery path
    bx = 570
    s.append(wire([(590, iy + ih), (590, 500), (bx + 70, 500), (bx + 70, 520)], RED))
    s.append(box(bx, 520, 140, 54, 'Battery DC breaker', [f'bank current ≥{int(r.req_discharge_a_48v)}A at load', 'rating per datasheet']))
    s.append(wire([(bx + 70, 574), (bx + 70, 600)], RED))
    nb = min(bat_q, 8); bw = max(nb * 44, 120)
    busx = bx + 70 - bw / 2
    s.append(f'<rect x="{busx-10}" y="600" width="{bw+20}" height="10" rx="3" fill="#B87333"/>')
    s.append(f'<text x="{busx+bw+16}" y="609" font-size="11" fill="{GREY}">{"Busbar" if bat_q > 2 else "DC link"}</text>')
    bs, shown = batteries(busx + 4, 630, bat_q)
    s.append(bs)
    for i in range(shown): s.append(wire([(busx + 22 + i * 44, 610), (busx + 22 + i * 44, 630)], RED, w=2))
    bmore = f' (showing {shown})' if bat_q > shown else ''
    bname = f'{rate(bat_sku):g}kWh'
    s.append(f'<text x="{bx+70}" y="708" text-anchor="middle" font-size="13" font-weight="700" fill="{NAVY}">Battery bank: {bat_q} × {bname} = {r.battery_nominal_kwh:g}kWh LiFePO4{bmore}</text>')
    s.append(f'<text x="{bx+70}" y="724" text-anchor="middle" font-size="11" fill="{GREY}">{vbat:.0f}V nominal · usable ≈{r.battery_nominal_kwh*0.8:.1f}kWh at 80% DoD{" · per-module fuse" if bat_q > 2 else ""}</text>')
    s.append(f'<rect x="250" y="640" width="190" height="60" rx="10" fill="none" stroke="{GOLD}" stroke-width="2" stroke-dasharray="6 5"/>')
    s.append(f'<text x="345" y="664" text-anchor="middle" font-size="12" font-weight="700" fill="{NAVY}">+ Battery expansion point</text>')
    s.append(f'<text x="345" y="682" text-anchor="middle" font-size="10.5" fill="{GREY}">same 48V module · BMS limit pending</text>')
    s.append(wire([(440, 670), (busx - 10, 670), (busx - 10, 610)], RED, dash='6 5', w=2))
    # --- AC output
    s.append(wire([(ix + iw, iy + 60), (840, iy + 60)], BLUE))
    s.append(f'<text x="{ix+iw+10}" y="{iy+52}" font-size="11" fill="{GREY}">AC out (backed-up)</text>')
    s.append(box(840, iy + 20, 150, 80, 'Distribution board', [f'{ibrk}A main · 30mA RCD', 'circuit MCBs']))
    s.append(wire([(990, iy + 60), (1030, iy + 60)], BLUE))
    # house
    hx, hy = 1030, iy + 10
    s.append(f'<path d="M{hx} {hy+40} L{hx+65} {hy} L{hx+130} {hy+40} L{hx+130} {hy+120} L{hx} {hy+120} Z" fill="#FFFFFF" stroke="{NAVY}" stroke-width="2"/>')
    s.append(f'<rect x="{hx+50}" y="{hy+78}" width="28" height="42" fill="{GOLD}"/>')
    s.append(f'<text x="{hx+65}" y="{hy+64}" text-anchor="middle" font-size="13" font-weight="700" fill="{NAVY}">Your loads</text>')
    s.append(f'<text x="{hx+65}" y="{hy+142}" text-anchor="middle" font-size="12" fill="{GREY}">up to {r.load_w:g}W</text>')
    s.append(f'<text x="{hx+65}" y="{hy+158}" text-anchor="middle" font-size="12" fill="{GREY}">for {r.backup_h:g}h</text>')
    # earthing
    s.append(box(840, 520, 150, 54, 'Earthing system', 'earth rod + bonding', stroke='#2E7D32', tcol='#2E7D32'))
    # legend
    lx, ly = 860, 640
    s.append(f'<rect x="{lx}" y="{ly}" width="320" height="100" rx="8" fill="#FFFFFF" stroke="#DCE4ED"/>')
    for i, (c, t, dsh) in enumerate([(GOLD, 'Solar DC', None), (RED, 'Battery DC', None), (BLUE, 'AC power', None), ('#2E7D32', 'Earth', '4 4')]):
        yy = ly + 22 + i * 20
        s.append(wire([(lx + 16, yy), (lx + 56, yy)], c, dash=dsh, w=4 if not dsh else 2))
        s.append(f'<text x="{lx+66}" y="{yy+4}" font-size="12" fill="{INK}">{t}</text>')
    s.append(f'<text x="{lx+170}" y="{ly+26}" font-size="11" fill="{GREY}">SPD = surge protection</text>')
    s.append(f'<text x="{lx+170}" y="{ly+46}" font-size="11" fill="{GREY}">ATS = auto changeover</text>')
    s.append(f'<text x="{lx+170}" y="{ly+66}" font-size="11" fill="{GREY}">MCB/RCD = AC breakers</text>')
    s.append(f'<text x="{lx+170}" y="{ly+86}" font-size="11" fill="{GREY}">MPPT = solar charger</text>')
    # footer
    s.append(f'<rect y="{Hh-44}" width="{W}" height="44" fill="{NAVY}"/>')
    if customer:
        s.append(f'<text x="34" y="{Hh-17}" font-size="11" fill="#AAB9C8">Preliminary connection diagram. Our engineer confirms the final design after a site survey. © Hover Consult</text>')
    else:
        s.append(f'<text x="34" y="{Hh-17}" font-size="11" fill="#AAB9C8">INTERNAL — engineering status: {r.engineering_status}. Not for construction or customer release until engineering approval. © Hover Consult</text>')
    s.append(f'<text x="{W-34}" y="{Hh-17}" text-anchor="end" font-size="11" fill="{GOLD}">hc.schematic.v2 · design v2-2026-12-13</text>')
    s.append('</svg>')
    return '\n'.join(s)

manifest = []
for _, r in d.iterrows():
    fn = f'{r.package_id}.svg'
    open(f'{SD}/{fn}', 'w').write(svg_for(r))
    manifest.append({'package_id': r.package_id, 'file': f'schematics/{fn}', 'format': 'svg', 'source': 'parametric', 'version': 'hc.schematic.v2', 'engineering_status': r.engineering_status})
    if CUST:
        os.makedirs(CUST, exist_ok=True); open(f'{CUST}/{fn}', 'w').write(svg_for(r, customer=True))
json.dump(manifest, open(f'{SD}/manifest.json', 'w'), indent=1)
print(len(manifest))
