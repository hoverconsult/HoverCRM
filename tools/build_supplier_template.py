"""Build the supplier bulk price-list template (xlsx + csv) from the public catalogue (names only, no prices).

Usage: python3 tools/build_supplier_template.py customer-app/data/catalogue.json customer-app/templates
"""
import csv, json, sys
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

COLUMNS = [  # must match TEMPLATE_COLUMNS in customer-app/assets/supplier-lib.mjs
    ("Your item code", 16), ("Item name", 36), ("Category", 20), ("Brand", 14), ("Model", 18),
    ("Matches Hover item (code)", 22), ("Unit", 9), ("Price to Hover Consult (GHS per unit)", 20), ("Minimum order quantity", 12),
    ("Stock status", 14), ("Quantity in stock", 12), ("Lead time (days)", 11), ("Warranty (months)", 11),
    ("Restock date (YYYY-MM-DD)", 16), ("Price valid until (YYYY-MM-DD)", 16), ("Key specs", 30), ("Notes", 30),
]
CATEGORIES = ["Inverter", "Battery", "Solar panel", "Mounting / racking", "Cable", "Protection (breakers, SPD, fuses)", "Charge controller", "Accessory", "Other"]
STOCK = ["In stock", "Low stock", "Out of stock", "On order"]
NAVY, GOLD = "071B31", "F5B91B"


def main(catalogue_path, out_dir):
    items = [i for i in json.load(open(catalogue_path))["items"] if not i["sku"].startswith(("HC-LAB", "HC-TAX"))]
    out = Path(out_dir); out.mkdir(parents=True, exist_ok=True)
    wb = Workbook()
    ws = wb.active; ws.title = "Items"
    ws.append([c for c, _ in COLUMNS])
    for i, (_, w) in enumerate(COLUMNS, start=1):
        cell = ws.cell(row=1, column=i)
        cell.font = Font(bold=True, color="FFFFFF"); cell.fill = PatternFill("solid", fgColor=NAVY)
        cell.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[cell.column_letter].width = w
    ws.row_dimensions[1].height = 45; ws.freeze_panes = "A2"
    lists = wb.create_sheet("Lists")
    for r, v in enumerate(CATEGORIES, start=1): lists.cell(row=r, column=1, value=v)
    for r, v in enumerate(STOCK, start=1): lists.cell(row=r, column=2, value=v)
    lists.sheet_state = "hidden"
    hv = wb.create_sheet("Hover items")
    hv.append(["Hover item code", "Hover item name", "Unit"])
    for c in hv[1]: c.font = Font(bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor=NAVY)
    for i in items: hv.append([i["sku"], i["item"], i["unit"]])
    hv.column_dimensions["A"].width = 20; hv.column_dimensions["B"].width = 44
    for col, ref in (("C", f"Lists!$A$1:$A${len(CATEGORIES)}"), ("J", f"Lists!$B$1:$B${len(STOCK)}"), ("F", f"'Hover items'!$A$2:$A${len(items) + 1}")):
        dv = DataValidation(type="list", formula1=ref, allow_blank=True); dv.add(f"{col}2:{col}1000"); ws.add_data_validation(dv)
    for col, lo in (("H", 0), ("I", 1), ("K", 0), ("L", 0), ("M", 0)):
        dv = DataValidation(type="decimal" if col == "H" else "whole", operator="greaterThanOrEqual", formula1=str(lo), allow_blank=True,
                            error="Numbers only", showErrorMessage=True); dv.add(f"{col}2:{col}1000"); ws.add_data_validation(dv)
    how = wb.create_sheet("How to fill", 0)
    rows = [
        ("Hover Consult supplier price list", True),
        ("Fill the 'Items' sheet: one row per component you can supply. Then upload this file on your private supplier page.", False),
        ("", False),
        ("Required for a new item: Item name, Category, Price, Stock status. Everything else helps us order faster.", False),
        ("To update an item you listed before, use the same 'Your item code' and fill only what changed (price, stock, lead time...).", False),
        ("Price: what Hover Consult pays you per unit, in Ghana cedis, as on your quotation. Numbers only, e.g. 6500 or 6500.00.", False),
        ("Stock status: In stock, Low stock, Out of stock or On order. Out of stock means quantity 0.", False),
        ("Dates: YYYY-MM-DD, e.g. 2027-01-31 (or a normal Excel date).", False),
        ("Matches Hover item (code): optional. Pick from the 'Hover items' sheet if your item is the same product. Leave blank if unsure; we will match it.", False),
        ("", False),
        ("Nothing you send is used until Hover Consult reviews it. You will see the status of each line on your supplier page.", False),
        ("Your prices are private: other suppliers and customers never see them.", False),
        ("Example row (do not copy into Items): DY-5K | Deye 5kW 48V hybrid inverter | Inverter | Deye | SUN-5K-SG04LP1 | HC-INV-5K48 | Unit | 6500 | 1 | In stock | 12 | 2 | 60 | | 2027-01-31 | 5kW, 48V, 2 MPPT | ", False),
    ]
    for r, (text, bold) in enumerate(rows, start=1):
        c = how.cell(row=r, column=1, value=text); c.alignment = Alignment(wrap_text=True, vertical="top")
        if bold: c.font = Font(bold=True, size=14, color=NAVY)
    how.column_dimensions["A"].width = 120
    how.sheet_properties.tabColor = GOLD
    wb.active = 1  # open on Items
    wb.save(out / "Hover_Supplier_Price_List_Template.xlsx")
    with open(out / "Hover_Supplier_Price_List_Template.csv", "w", newline="", encoding="utf-8-sig") as f:
        csv.writer(f).writerow([c for c, _ in COLUMNS])
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
