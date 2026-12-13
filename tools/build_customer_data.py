#!/usr/bin/env python3
"""Build customer-safe JSON for the Solar Mall app.

Inputs (authoritative, approved):
  - Hover_Consult_168_Package_BoQ_Approved.xlsx  (Catalog, Packages, BoQ, Settings)
  - feasibility.json                              (hc.feasibility.v1 engineering audit)

Outputs:
  - customer-app/data/catalogue.json
  - customer-app/data/packages.json

Only customer selling prices ("Recommended GHS") are exported. No supplier cost,
margin, uplift, cost delta or internal data flags leave this script.

Usage: python3 tools/build_customer_data.py <BoQ.xlsx> <feasibility.json> <out_dir>
"""
import json
import re
import sys
from datetime import date

import openpyxl

CATEGORY = {
    "INV": "Inverters",
    "BAT": "Batteries",
    "PV": "Solar panels",
    "MNT": "Mounting",
    "PRO": "Protection and switchgear",
    "CAB": "Cables and accessories",
    "EARTH": "Protection and switchgear",
    "TRK": "Cables and accessories",
    "LOG": "Services",
}
# Formula / rate rows are not sellable items.
NOT_SELLABLE = {"HC-LAB-RES", "HC-LAB-INS", "HC-TAX"}
# Package-only lots that make no sense as a stand-alone purchase.
PACKAGE_ONLY = {"HC-LOG-B", "HC-LOG-BS", "HC-CAB-B", "HC-CAB-BS", "HC-TRK-B", "HC-TRK-BS"}

ROLE = {
    "INV": "inverter", "BAT": "battery", "PV": "panel", "MNT": "mounting",
    "PRO": "protection", "CAB": "cabling", "EARTH": "earthing", "TRK": "cabling", "LOG": "service",
}


def pesewas(v):
    return int(round(float(v) * 100))


def family(sku):
    return sku.split("-")[1]


def customer_notes(issues):
    """Turn engineering issue strings into short, plain customer notes."""
    out = []
    for raw in [s.strip() for s in issues.split("|") if s.strip() and s.strip() != "None"]:
        level, _, text = raw.partition(":")
        text = text.strip()
        if "max PV input" in text:
            msg = "The solar array is larger than the inverter can take in, so some panel output would be wasted."
        elif "Solar can return" in text or "Solar returns" in text:
            m = re.search(r"(\d+)%", text)
            pct = m.group(1) + "%" if m else "part"
            msg = f"On a typical day the panels refill about {pct} of the battery energy this backup uses."
        elif "strings" in text:
            msg = "The panel count needs a different wiring layout than this inverter supports."
        elif "Refilling" in text or "Recharge" in text or "refill" in text:
            msg = "Recharging the batteries from grid or generator takes most of the day."
        elif "parallel modules" in text:
            msg = "Several batteries in parallel need a bus bar, per-battery fuses and a battery communication link."
        elif "clipping" in text:
            msg = "Panels can slightly exceed inverter input at midday; a small amount of peak output is lost."
        else:
            msg = text
        item = {"level": level.strip().upper(), "text": msg}
        if item not in out:
            out.append(item)
    return out


def main(boq_path, feas_path, out_dir):
    wb = openpyxl.load_workbook(boq_path, data_only=True)
    settings = {r[0]: r[1] for r in wb["Settings"].iter_rows(min_row=2, values_only=True) if r[0]}
    catalog = {}
    for r in wb["Catalog"].iter_rows(min_row=2, values_only=True):
        if not r[0]:
            continue
        catalog[r[0]] = {"sku": r[0], "item": " ".join(str(r[1]).split()), "unit": r[2], "price": r[7]}

    items = []
    for sku, c in catalog.items():
        if sku in NOT_SELLABLE or sku in PACKAGE_ONLY:
            continue
        items.append({
            "sku": sku,
            "item": c["item"],
            "unit": c["unit"],
            "category": CATEGORY.get(family(sku), "Other"),
            "pricePesewas": pesewas(c["price"]),
        })
    order = list(dict.fromkeys(CATEGORY.values()))
    items.sort(key=lambda i: (order.index(i["category"]), i["pricePesewas"]))

    feas = {p["package_id"]: p for p in json.load(open(feas_path))["packages"]}
    boq = {}
    for r in wb["BoQ"].iter_rows(min_row=2, values_only=True):
        if r[0]:
            boq.setdefault(r[0], []).append(r)

    packages = []
    for r in wb["Packages"].iter_rows(min_row=2, values_only=True):
        if not r[0]:
            continue
        pid = r[0]
        lines = []
        for b in boq[pid]:
            c = catalog[b[1]]
            unit = pesewas(c["price"])
            lines.append({
                "sku": b[1], "item": c["item"], "unit": c["unit"], "qty": b[3],
                "role": ROLE.get(family(b[1]), "other"),
                "unitPesewas": unit, "amountPesewas": int(round(unit * b[3])),
            })
        materials = sum(l["amountPesewas"] for l in lines)
        f = feas.get(pid, {})
        status = f.get("design_status", "UNREVIEWED")
        packages.append({
            "id": pid, "load": r[1], "hours": r[2], "type": r[3],
            "inverterKw": r[4], "batteryKwh": r[5], "pvKwp": r[6],
            "lines": lines,
            "materialsPesewas": materials,
            "installation": {
                "residential": int(round(materials * settings["Installation"])),
                "institutional": int(round(materials * settings["Institutional installation"])),
            },
            "feasibility": {
                "status": status,
                "notes": customer_notes(f.get("key_issues", "")),
                "backupHoursAchievable": f.get("backup_hours_achievable"),
                "protectionToConfirm": [g.strip() for g in f.get("boq_protection_gaps", "").split(";") if g.strip() and g.strip() != "None"],
                "basis": "Typical component specifications; confirmed by an engineer before installation.",
            },
            "schematic": f"schematics/{pid}.svg",
        })

    meta = {
        "source": "Hover_Consult_168_Package_BoQ_Approved.xlsx",
        "built": date.today().isoformat(),
        "currency": "GHS",
        "moneyUnit": "pesewa",
        "taxNote": "Prices exclude taxes; your formal quotation confirms applicable tax.",
        "status": settings.get("Status", "PRELIMINARY"),
    }
    json.dump({"meta": meta, "items": items}, open(f"{out_dir}/catalogue.json", "w"), indent=1)
    json.dump({"meta": meta, "packages": packages}, open(f"{out_dir}/packages.json", "w"), separators=(",", ":"))
    counts = {}
    for p in packages:
        counts[p["feasibility"]["status"]] = counts.get(p["feasibility"]["status"], 0) + 1
    print(f"catalogue items={len(items)} packages={len(packages)} feasibility={counts}")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
