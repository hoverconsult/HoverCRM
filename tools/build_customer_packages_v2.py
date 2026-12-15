#!/usr/bin/env python3
"""Build Solar Mall Route 2 data (engineered 5kW/48V packages) from the v2 engineering engine.

Inputs : engineering/out/packages_v2.csv, boq_v2.csv, feasibility_findings_v2.csv,
         engineering/catalogue/equipment_catalogue.csv,
         engineering/catalogue/approved_package_prices.csv (optional; only rows the owner approved)
Outputs: customer-app/data/packages.json (replaces the v1 package list)
         customer-app/data/catalogue.json (adds a 'system' voltage class per item for the R21 retail warning)

Customer-safe by construction: no costs, margins, supplier refs, unconfirmed selling prices or rule codes.
A package shows a price only when it is in approved_package_prices.csv AND its engineering status is PASS
or CONDITIONAL. Today no package qualifies, so every package shows "price confirmed in your quotation".

Usage: python3 tools/build_customer_packages_v2.py <engineering_dir> <customer_data_dir>
"""
import csv
import json
import os
import sys
from datetime import date

ROLE = {"INV": "inverter", "BAT": "battery", "PV": "panel", "MNT": "mounting", "PRO": "protection",
        "CAB": "cabling", "EARTH": "earthing", "TRK": "cabling", "LOG": "service"}
SELLABLE_STATUSES = {"PASS", "CONDITIONAL"}


def rows(path):
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def notes_for(pkg, findings):
    """Plain-language customer notes; never rule codes or internal figures."""
    by = {f["rule_id"]: f["status"] for f in findings}
    out = []
    r22 = by.get("R22_CHARGER_DRIVEN_INVERTER_SELECTION")
    if r22 == "CONDITIONAL":
        out.append({"level": "INFO", "text": f"We use a {num(pkg['inverter_kw']):g} kW inverter, larger than the load alone needs, so it can recharge the batteries and take in all the solar."})
    if by.get("R13_LOAD_ENVELOPE") == "ENGINEERING_REVIEW_REQUIRED":
        out.append({"level": "REVIEW", "text": "Loads above 9.6 kW need a system our engineer designs for your site."})
    elif r22 == "ENGINEERING_REVIEW_REQUIRED":
        out.append({"level": "REVIEW", "text": "The charging or solar needed is beyond a single standard inverter. Our engineer designs the charging setup for you."})
    if by.get("R11_BATTERY_PARALLEL") == "ENGINEERING_REVIEW_REQUIRED":
        out.append({"level": "REVIEW", "text": "This uses more than four batteries in parallel. Our engineer confirms the battery bank, bus bar and fusing."})
    if by.get("R06_GRID_RECHARGE") == "ENGINEERING_REVIEW_REQUIRED":
        out.append({"level": "REVIEW", "text": "Recharging this much battery from the grid needs extra charging capacity, which our engineer sizes."})
    if by.get("R08_SOLAR_REPLENISH") == "FAIL":
        out.append({"level": "REVIEW", "text": "Solar alone cannot refill the batteries on a typical day for this backup time."})
    if by.get("R02_INVERTER_LOADING") == "CONDITIONAL":
        out.append({"level": "INFO", "text": "The inverter runs above 80% of its rating at full load, leaving less room to add appliances."})
    out.append({"level": "INFO", "text": "Final equipment ratings are checked against the manufacturer's datasheets before we quote."})
    return out


def main(eng, out_dir):
    pk = rows(f"{eng}/out/packages_v2.csv")
    boq = rows(f"{eng}/out/boq_v2.csv")
    fnd = rows(f"{eng}/out/feasibility_findings_v2.csv")
    cat = {r["sku"]: r for r in rows(f"{eng}/catalogue/equipment_catalogue.csv")}
    ap = f"{eng}/catalogue/approved_package_prices.csv"
    approved = {r["package_id"]: r for r in rows(ap)} if os.path.exists(ap) else {}
    packages = []
    for p in pk:
        pid, st = p["package_id"], p["engineering_status"]
        lines = [{"sku": b["sku"], "item": b["item"], "unit": b["unit"], "qty": num(b["qty"]) if num(b["qty"]) % 1 else int(num(b["qty"])),
                  "role": ROLE.get(b["sku"].split("-")[1], "other")}
                 for b in boq if b["package_id"] == pid and not b["sku"].startswith("HC-LAB")]
        to_confirm = [b["item"] for b in boq if b["package_id"] == pid and b["basis"] == "MISSING_PRICE"]
        price = None
        a = approved.get(pid)
        if a and st in SELLABLE_STATUSES and a.get("status") == "OWNER_APPROVED":
            price = {"residential": int(round(num(a["residential_ghs"]) * 100)), "institutional": int(round(num(a["institutional_ghs"]) * 100))}
        has_pv = num(p["pv_kwp"]) > 0
        upgrade = ["Built on the 5 kW / 48 V platform, so you can add batteries and solar later within the equipment limits we confirm at survey."]
        if not has_pv:
            upgrade.append("Solar-ready: the hybrid inverter already has a solar charging input.")
        if pid.split("-")[1] and num(p["inverter_kw"]) * 0.8 > num(p["load_w"]) / 1000:
            upgrade.append(f"About {num(p['inverter_kw']) * 0.8 - num(p['load_w']) / 1000:.1f} kW of extra load can be added before the inverter reaches 80% of its rating.")
        packages.append({
            "id": pid, "policy": "ENGINEERED_PACKAGE", "load": int(num(p["load_w"])), "hours": int(num(p["backup_h"])), "type": p["type"],
            "inverterKw": num(p["inverter_kw"]), "batteryKwh": num(p["battery_nominal_kwh"]), "pvKwp": num(p["pv_kwp"]),
            "estBackupHours": num(p["est_backup_h_at_load"]), "estDailySolarKwh": num(p["est_daily_generation_kwh"]),
            "lines": lines, "price": price,
            "feasibility": {"status": st, "notes": notes_for(p, [f for f in fnd if f["package_id"] == pid]), "protectionToConfirm": to_confirm},
            "upgrade": upgrade,
            "installScope": ["Site survey and load check", "Mounting and wiring of all listed equipment", "Protection, earthing and changeover as shown in the diagram",
                             "Commissioning and handover"] + (["Roof or ground mounting of the solar array"] if has_pv else []),
            "schematic": f"schematics/v2/{pid}.svg",
        })
    meta = {"source": "engineering v2 (5kW/48V platform, rules hc.feasibility.rules.v2)", "built": date.today().isoformat(), "currency": "GHS",
            "moneyUnit": "pesewa", "priceNote": "Your price is confirmed in a formal quotation after an engineer checks the design.", "status": "PRELIMINARY"}
    json.dump({"meta": meta, "packages": packages}, open(f"{out_dir}/packages.json", "w"), separators=(",", ":"))
    # Route 1: tag each retail item with its system voltage class (R21 warning in the cart).
    cpath = f"{out_dir}/catalogue.json"
    c = json.load(open(cpath))
    for i in c["items"]:
        v = cat.get(i["sku"], {}).get("architecture_v", "").strip()
        i["system"] = v + "V" if v in ("12", "24", "48") else ""
    json.dump(c, open(cpath, "w"), indent=1)
    print(f"{len(packages)} engineered packages, {sum(1 for x in packages if x['price'])} with an approved price; {sum(1 for i in c['items'] if i['system'])} catalogue items tagged")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
