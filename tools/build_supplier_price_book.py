"""Build the supplier price book: every hardware SKU the 168 v2 packages use, pre-listed and waiting for
the supplier's quantity and price. Loads straight into the supplier portal (sheet "Items", row 1 = the
column names that customer-app/assets/supplier-lib.mjs TEMPLATE_COLUMNS matches). No prices are written.

Usage: python3 tools/build_supplier_price_book.py OUT.xlsx
Reads engineering/catalogue/equipment_catalogue.csv, engineering/out/boq_v2.csv and customer-app/data/catalogue.json.
"""
import csv, json, sys
from collections import Counter
from pathlib import Path
from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule

ROOT = Path(__file__).resolve().parent.parent
NAVY, BLUE, GOLD, PALE, GREY, WHITE = "071B31", "075CAA", "F5B91B", "FFF6DA", "EEF1F5", "FFFFFF"
FONT = "Arial"
EXTRA_ROWS = 15  # blank rows for items the supplier offers that are not pre-listed

# Price-book group -> portal category label (must be one the portal recognises) and catalogue classes.
GROUPS = [
    ("Batteries", {"battery": "Battery"}),
    ("Inverters", {"inverter": "Inverter"}),
    ("Solar Panels", {"panel": "Solar panel"}),
    ("Protection & BOS", {"protection": "Protection (breakers, SPD, fuses)", "earthing": "Protection (breakers, SPD, fuses)", "cabling": "Cable"}),
    ("Accessories", {"mounting": "Mounting / racking", "containment": "Accessory"}),
]
SKIP_CLASSES = {"logistics", "rate"}  # transport allowances, labour and tax are not bought from suppliers

# Specification shown to the supplier. Ratings come from the catalogue; nothing here is a price.
BOS_SPEC = {
    "HC-MNT-PRO": "PV mounting profile, priced per length",
    "HC-MNT-RAIL": "Panel mounting rail set",
    "HC-MNT-CLAMP": "Mid/end clamps and lockers, lot for 4 panels",
    "HC-MNT-FAST": "Roof fasteners, lot for 4 panels",
    "HC-PRO-DC": "PV DC combiner box (used above 20 panels)",
    "HC-PRO-AC": "AC breaker board, 1 per inverter",
    "HC-EARTH": "Earthing system, 1 set per installation",
    "HC-PRO-BATDC": "DC breaker or fuse rated to the 48V battery bank current. State rating in Notes",
    "HC-PRO-SPD-AC": "Type 2 AC surge protection device",
    "HC-PRO-SPD-DC": "PV DC surge protection device. State voltage rating in Notes",
    "HC-PRO-PVISO": "PV DC isolator. State voltage and current rating in Notes",
    "HC-PRO-ATS": "Automatic changeover switch (ATS). State current rating in Notes",
    "HC-PRO-BUSBAR": "Battery busbar for 3 or more battery modules. State current rating in Notes",
    "HC-CAB-PV": "DC solar cable, 1 coil per installation. State size (mm²) and length in Notes",
    "HC-CAB-MC4": "MC4 connector pairs, lot (4 per 6 panels)",
    "HC-CAB-BAT": "Battery cables and lugs, 1 lot per battery",
    "HC-CAB-B": "Cabling and accessories bundle, backup-only system",
    "HC-CAB-BS": "Cabling and accessories bundle, full solar system",
    "HC-TRK-B": "Trunking / conduit lot, backup-only system",
    "HC-TRK-BS": "Trunking / conduit lot, full solar system",
}

# Items sheet. Column A is "Hover ref", not "Hover SKU": the portal matches headers loosely and "hoversku"
# would be read as the mapping column. Header text of portal columns must equal supplier-lib.mjs TEMPLATE_COLUMNS labels.
# (header, width, kind) kind: ref = pre-filled by Hover, in = supplier input, calc = formula
COLS = [
    ("Hover ref", 15, "ref"), ("Item name", 34, "ref"), ("Category", 20, "ref"), ("Key specs", 44, "ref"), ("Unit", 8, "ref"),
    ("Quantity in stock", 11, "in"), ("Price to Hover Consult (GHS per unit)", 16, "in"), ("Line total (GHS)", 15, "calc"),
    ("Stock status", 13, "in"), ("Lead time (days)", 10, "in"), ("Price valid until (YYYY-MM-DD)", 14, "in"),
    ("Your item code", 14, "in"), ("Brand", 14, "in"), ("Model", 18, "in"), ("Minimum order quantity", 11, "in"),
    ("Warranty (months)", 10, "in"), ("Restock date (YYYY-MM-DD)", 14, "in"), ("Notes", 34, "in"),
    ("Matches Hover item (code)", 17, "ref"), ("Used in packages (of 168)", 12, "ref"), ("Price book group", 17, "ref"),
]
C = {h: i + 1 for i, (h, _, _) in enumerate(COLS)}
L = {h: chr(64 + i) for h, i in C.items()}

DETAILS = [  # label, help text, number format / validation key
    ("Supplier name", "Registered business name", None),
    ("Contact person", "Who Hover Consult procurement should call", None),
    ("Phone / WhatsApp", "e.g. 024 000 0000", None),
    ("Email", "Where we send orders and price confirmations", None),
    ("Business location / warehouse", "Town and area for collection or delivery", None),
    ("GRA TIN (Ghana Card / TIN)", "For tax invoices", None),
    ("Date submitted", "YYYY-MM-DD", "date"),
    ("Prices valid until", "YYYY-MM-DD. Copied to every line you price", "date"),
    ("Payment terms", "e.g. 100% on order, 50/50, 30 days credit", "terms"),
    ("Delivery lead time (days)", "Usual days from order to delivery. Copied to every line you price", "int"),
    ("Prices include VAT/NHIL/GETFund?", "Yes or No", "yesno"),
    ("Delivery included in prices?", "Yes, No, or Within Accra only", "delivery"),
    ("Notes", "Discounts, bulk terms, brands you specialise in", None),
]
D_ROW0 = 5  # first details row on the Supplier details sheet; value column C
D = {label: f"'Supplier details'!$C${D_ROW0 + i}" for i, (label, _, _) in enumerate(DETAILS)}


def font(**k):
    return Font(name=FONT, **k)


def load_items():
    live = {i["sku"] for i in json.load(open(ROOT / "customer-app/data/catalogue.json"))["items"]}
    uses = Counter()
    with open(ROOT / "engineering/out/boq_v2.csv") as f:
        rd = csv.DictReader(f)
        pkg_col, sku_col = rd.fieldnames[0], next(c for c in rd.fieldnames if c.lower() in ("sku", "item_sku", "line_sku"))
        seen = set()
        for r in rd:
            key = (r[pkg_col], r[sku_col])
            if key not in seen:
                seen.add(key); uses[r[sku_col]] += 1
    cat = [r for r in csv.DictReader(open(ROOT / "engineering/catalogue/equipment_catalogue.csv")) if r["equipment_class"] not in SKIP_CLASSES]
    out = []
    for group, classes in GROUPS:
        rows = [r for r in cat if r["equipment_class"] in classes]
        rows.sort(key=lambda r: (r["architecture_v"] or "", float(r["nominal_rating"] or 0), r["sku"]))
        for r in rows:
            out.append(dict(sku=r["sku"], name=" ".join(r["item"].split()), category=classes[r["equipment_class"]], spec=spec(r), unit=r["unit"],
                            hover=r["sku"] if r["sku"] in live else "", uses=uses.get(r["sku"], 0), group=group))
    unknown = [r["sku"] for r in cat if not any(r["equipment_class"] in g[1] for g in GROUPS)]
    if unknown: raise SystemExit(f"unmapped catalogue classes for {unknown}")
    return out


def spec(r):
    v, n, cls = r["architecture_v"], r["nominal_rating"], r["equipment_class"]
    if cls == "inverter":
        s = f"{v}V hybrid inverter, {float(n):g}kW rated AC output"
        return s + ", PV input at least 6,200W" if r["sku"] == "HC-INV-5K48" else s
    if cls == "battery":
        return f"LiFePO4 battery, {v}V nominal, {float(n):g}kWh"
    if cls == "panel":
        return f"{float(n):g}W solar PV module"
    return BOS_SPEC.get(r["sku"], r["item"])


def thin():
    s = Side(style="thin", color="C9D1DB"); return Border(left=s, right=s, top=s, bottom=s)


def build(out_path):
    items = load_items()
    wb = Workbook()

    # ---------- Instructions ----------
    ins = wb.active; ins.title = "Instructions"; ins.sheet_properties.tabColor = GOLD; ins.sheet_view.showGridLines = False
    ins.column_dimensions["A"].width = 4; ins.column_dimensions["B"].width = 110
    ins["B2"] = "Hover Consult — Supplier Price Book"; ins["B2"].font = font(bold=True, size=18, color=NAVY)
    ins["B3"] = "How to fill in and return this file (one page)"; ins["B3"].font = font(size=11, color=BLUE, italic=True)
    steps = [
        ("1. Your details", "Open the 'Supplier details' tab and fill in every yellow cell. Your price validity date and delivery lead time are copied to each line you price, so you only type them once."),
        ("2. Your prices", f"Open the 'Items' tab. All {len(items)} components used in Hover Consult's solar packages are already listed. For each one you supply, type: Quantity in stock and Price to Hover Consult (GHS per unit). The Line total fills itself."),
        ("", "Stock status fills itself as 'In stock' when quantity is above 0. Change it to Low stock, Out of stock or On order if that is more accurate."),
        ("", "Optional but helpful: your own item code, brand, model, minimum order quantity, warranty (months) and restock date. If a line is out of stock, set quantity to 0."),
        ("3. Leave our columns as they are", "Do not change the grey columns (Hover ref, Item name, Category, Key specs, Unit, Matches Hover item). Do not rename the tabs or the column titles: the system reads them to load your prices."),
        ("4. Items you do not stock", "Leave the whole line blank (your lead time and validity date may still show on it). Lines without a quantity, price or stock status are ignored."),
        ("5. Items not on our list", f"Use the blank rows at the bottom of 'Items' ({EXTRA_ROWS} rows). Fill Item name, Category, Key specs, Quantity, Price and Stock status. Example: a 560W panel, or a breaker in a rating we did not list."),
        ("6. Check the Summary", "The 'Summary' tab totals your prices by group (Batteries, Inverters, Solar Panels, Protection & BOS, Accessories). Check that the number of priced lines looks right."),
        ("7. Updating prices later", "Use the same file again: change the quantities and prices and upload it. Lines are matched to what you sent before, so they update instead of duplicating. If you add your own item code, keep it the same each time."),
        ("8. Return the file", "Save as Excel (.xlsx). Open your private supplier link from Hover Consult, go to 'List many items at once (Excel or CSV)', choose this file, check the preview and press Send to Hover Consult. Or email it back to your Hover Consult contact who will upload it for you."),
        ("What happens next", "Every line arrives as PENDING. Nothing is used until Hover Consult reviews and approves it. You can see the status of each line on your supplier page."),
        ("Privacy", "Your prices are private. Customers and other suppliers never see them."),
    ]
    r = 5
    for head, text in steps:
        if head:
            ins.cell(row=r, column=2, value=head).font = font(bold=True, size=11, color=NAVY); r += 1
        c = ins.cell(row=r, column=2, value=text); c.font = font(size=10); c.alignment = Alignment(wrap_text=True, vertical="top")
        ins.row_dimensions[r].height = 28; r += 1
    r += 1
    ins.cell(row=r, column=2, value="Example of a filled line (do not copy this into Items)").font = font(bold=True, size=11, color=NAVY); r += 1
    ex = [("Hover ref", "HC-INV-5K48"), ("Quantity in stock", "12"), ("Price to Hover Consult (GHS per unit)", "6500.00"), ("Line total (GHS)", "78,000.00 (automatic)"),
          ("Stock status", "In stock"), ("Lead time (days)", "2"), ("Price valid until", "2027-01-31"), ("Your item code / Brand / Model", "DY-5K / Deye / SUN-5K-SG04LP1"),
          ("Warranty (months)", "60")]
    for k, v in ex:
        ins.cell(row=r, column=2, value=f"{k}:  {v}").font = font(size=10, color=BLUE); r += 1
    r += 1
    ins.cell(row=r, column=2, value="Colour key").font = font(bold=True, size=11, color=NAVY); r += 1
    for fill, text in ((PALE, "Yellow = you type here"), (GREY, "Grey = filled by Hover Consult, leave as is"), (WHITE, "White with formula = calculated, do not type")):
        c = ins.cell(row=r, column=2, value=text); c.fill = PatternFill("solid", fgColor=fill); c.font = font(size=10); c.border = thin(); r += 1

    # ---------- Supplier details ----------
    sd = wb.create_sheet("Supplier details"); sd.sheet_properties.tabColor = BLUE; sd.sheet_view.showGridLines = False
    for col, w in (("A", 4), ("B", 34), ("C", 40), ("D", 52)): sd.column_dimensions[col].width = w
    sd["B2"] = "Hover Consult — Supplier details"; sd["B2"].font = font(bold=True, size=16, color=NAVY)
    sd["B3"] = "For procurement. Fill every yellow cell."; sd["B3"].font = font(size=10, italic=True, color=BLUE)
    for j, h in enumerate(("Field", "Your answer", "Guidance"), start=2):
        c = sd.cell(row=D_ROW0 - 1, column=j, value=h); c.font = font(bold=True, color=WHITE); c.fill = PatternFill("solid", fgColor=NAVY)
    lists = {"terms": ["100% on order", "50% on order, 50% on delivery", "Cash on delivery", "7 days credit", "14 days credit", "30 days credit", "Other (see Notes)"],
             "yesno": ["Yes", "No"], "delivery": ["Yes", "No", "Within Accra only", "Other (see Notes)"]}
    for i, (label, help_, kind) in enumerate(DETAILS):
        row = D_ROW0 + i
        sd.cell(row=row, column=2, value=label).font = font(bold=True, size=10)
        v = sd.cell(row=row, column=3); v.fill = PatternFill("solid", fgColor=PALE); v.font = font(size=10, color=BLUE); v.border = thin()
        g = sd.cell(row=row, column=4, value=help_); g.font = font(size=9, italic=True, color="5A6B7F")
        for c in (sd.cell(row=row, column=2), g): c.border = thin()
        if kind == "date":
            v.number_format = "yyyy-mm-dd"
            dv = DataValidation(type="date", operator="greaterThan", formula1="44927", allow_blank=True, showErrorMessage=True, error="Enter a date, e.g. 2027-01-31")
            dv.add(v.coordinate); sd.add_data_validation(dv)
        elif kind == "int":
            dv = DataValidation(type="whole", operator="between", formula1="0", formula2="365", allow_blank=True, showErrorMessage=True, error="Whole number of days, 0 to 365")
            dv.add(v.coordinate); sd.add_data_validation(dv)
        elif kind in lists:
            dv = DataValidation(type="list", formula1='"' + ",".join(x.replace(",", "") for x in lists[kind]) + '"', allow_blank=True, showErrorMessage=False)
            dv.add(v.coordinate); sd.add_data_validation(dv)
        if label == "Notes": sd.row_dimensions[row].height = 45; v.alignment = Alignment(wrap_text=True, vertical="top")
    sd.cell(row=D_ROW0 + len(DETAILS) + 1, column=2, value="For Hover Consult use").font = font(bold=True, size=10, color=NAVY)
    for k, label in enumerate(("Received by", "Uploaded to portal on", "Portal batch reference")):
        row = D_ROW0 + len(DETAILS) + 2 + k
        sd.cell(row=row, column=2, value=label).font = font(size=10); c = sd.cell(row=row, column=3); c.border = thin(); c.fill = PatternFill("solid", fgColor=GREY)

    # ---------- Items (the sheet the portal loads) ----------
    ws = wb.create_sheet("Items"); ws.sheet_properties.tabColor = NAVY
    for (h, w, kind) in COLS:
        c = ws.cell(row=1, column=C[h], value=h)
        c.font = font(bold=True, size=9, color=NAVY if kind == "in" else WHITE)
        c.fill = PatternFill("solid", fgColor=GOLD if kind == "in" else (BLUE if kind == "calc" else NAVY))
        c.alignment = Alignment(wrap_text=True, vertical="center", horizontal="center"); c.border = thin()
        ws.column_dimensions[c.column_letter].width = w
    ws.row_dimensions[1].height = 48
    ws.cell(row=1, column=C["Matches Hover item (code)"]).comment = Comment("Used by the system to link your line to a Hover product. Blank for components Hover is adding to its catalogue; staff link those on approval.", "Hover Consult")
    ws.cell(row=1, column=C["Quantity in stock"]).comment = Comment("Units you have available now. 0 if out of stock.", "Hover Consult")
    last_listed = len(items) + 1
    last = last_listed + EXTRA_ROWS
    qty, price, total, stock = (L[h] for h in ("Quantity in stock", "Price to Hover Consult (GHS per unit)", "Line total (GHS)", "Stock status"))
    for n, it in enumerate(items, start=2):
        vals = {"Hover ref": it["sku"], "Item name": it["name"], "Category": it["category"], "Key specs": it["spec"], "Unit": it["unit"],
                "Matches Hover item (code)": it["hover"] or None, "Used in packages (of 168)": it["uses"], "Price book group": it["group"],
                "Stock status": f'=IF(AND(ISNUMBER({qty}{n}),{qty}{n}>0),"In stock","")',
                "Lead time (days)": f'=IF({D["Delivery lead time (days)"]}="","",{D["Delivery lead time (days)"]})',
                "Price valid until (YYYY-MM-DD)": f'=IF({D["Prices valid until"]}="","",{D["Prices valid until"]})'}
        for (h, _, kind) in COLS:
            c = ws.cell(row=n, column=C[h], value=vals.get(h)); c.border = thin(); c.font = font(size=9, color=BLUE if kind == "in" else "1E2A38")
            c.fill = PatternFill("solid", fgColor=GREY if kind == "ref" else (PALE if kind == "in" else WHITE))
    for n in range(last_listed + 1, last + 1):  # extra rows: everything typed by the supplier, no defaults (a lone default would look like a half-filled line)
        for (h, _, kind) in COLS:
            c = ws.cell(row=n, column=C[h]); c.border = thin(); c.font = font(size=9, color=BLUE)
            if h in ("Hover ref", "Matches Hover item (code)", "Used in packages (of 168)"): c.fill = PatternFill("solid", fgColor=GREY)
            elif h == "Price book group": c.fill = PatternFill("solid", fgColor=GREY)  # left empty: any value would make the portal read the row as an item
            elif kind != "calc": c.fill = PatternFill("solid", fgColor=PALE)
    for n in range(2, last + 1):
        ws[f"{total}{n}"] = f'=IF(AND(ISNUMBER({qty}{n}),ISNUMBER({price}{n})),{qty}{n}*{price}{n},"")'
        ws[f"{total}{n}"].font = font(size=9, bold=True, color="000000")
        for h, fmt in (("Price to Hover Consult (GHS per unit)", "#,##0.00"), ("Line total (GHS)", "#,##0.00;(#,##0.00);\"-\""), ("Quantity in stock", "#,##0"),
                       ("Price valid until (YYYY-MM-DD)", "yyyy-mm-dd"), ("Restock date (YYYY-MM-DD)", "yyyy-mm-dd")):
            ws[f"{L[h]}{n}"].number_format = fmt
        for h in ("Item name", "Key specs", "Notes"): ws[f"{L[h]}{n}"].alignment = Alignment(wrap_text=True, vertical="top")
    # group banding: navy left border on first row of each group
    prev = None
    for n, it in enumerate(items, start=2):
        if it["group"] != prev:
            for col in range(1, len(COLS) + 1):
                cell = ws.cell(row=n, column=col); b = cell.border
                cell.border = Border(left=b.left, right=b.right, bottom=b.bottom, top=Side(style="medium", color=NAVY))
            prev = it["group"]
    ws.freeze_panes = "C2"; ws.auto_filter.ref = f"A1:{chr(64 + len(COLS))}{last}"
    ws.page_setup.orientation = "landscape"; ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0; ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = "1:1"
    # validations
    lst = wb.create_sheet("Lists")
    cats = ["Inverter", "Battery", "Solar panel", "Mounting / racking", "Cable", "Protection (breakers, SPD, fuses)", "Charge controller", "Accessory", "Other"]
    stocks = ["In stock", "Low stock", "Out of stock", "On order"]
    hover = sorted({it["hover"] for it in items if it["hover"]})
    for i, v in enumerate(cats, 1): lst.cell(row=i, column=1, value=v)
    for i, v in enumerate(stocks, 1): lst.cell(row=i, column=2, value=v)
    for i, v in enumerate(hover, 1): lst.cell(row=i, column=3, value=v)
    lst.sheet_state = "hidden"
    rng = lambda h, a=2: f"{L[h]}{a}:{L[h]}{last}"
    for h, f in (("Category", f"Lists!$A$1:$A${len(cats)}"), ("Stock status", f"Lists!$B$1:$B${len(stocks)}"), ("Matches Hover item (code)", f"Lists!$C$1:$C${len(hover)}")):
        dv = DataValidation(type="list", formula1=f, allow_blank=True); dv.add(rng(h)); ws.add_data_validation(dv)
    for h, typ, lo, hi, msg in (("Price to Hover Consult (GHS per unit)", "decimal", "1", "100000000", "Price in GHS per unit, e.g. 6500 or 6500.00"),
                                ("Quantity in stock", "whole", "0", "1000000", "Whole number of units, 0 if out of stock"),
                                ("Lead time (days)", "whole", "0", "365", "Whole number of days"), ("Minimum order quantity", "whole", "1", "100000", "Whole number"),
                                ("Warranty (months)", "whole", "0", "360", "Whole number of months")):
        dv = DataValidation(type=typ, operator="between", formula1=lo, formula2=hi, allow_blank=True, showErrorMessage=True, error=msg); dv.add(rng(h)); ws.add_data_validation(dv)
    # highlight a priced line with no stock status (the portal would reject it)
    ws.conditional_formatting.add(f"{stock}2:{stock}{last}", FormulaRule(formula=[f'AND(ISNUMBER({price}2),{stock}2="")'], fill=PatternFill("solid", fgColor="F8C9C9")))

    # ---------- Summary ----------
    sm = wb.create_sheet("Summary"); sm.sheet_properties.tabColor = GOLD; sm.sheet_view.showGridLines = False
    for col, w in (("A", 4), ("B", 26), ("C", 14), ("D", 14), ("E", 16), ("F", 20)): sm.column_dimensions[col].width = w
    sm["B2"] = "Hover Consult — Price Book Summary"; sm["B2"].font = font(bold=True, size=16, color=NAVY)
    sm["B3"] = f'=IF({D["Supplier name"]}="","Supplier: (fill in Supplier details)","Supplier: "&{D["Supplier name"]})'; sm["B3"].font = font(size=11, color=BLUE)
    sm["B4"] = f'=IF({D["Prices valid until"]}="","Prices valid until: (not given)","Prices valid until: "&TEXT({D["Prices valid until"]},"yyyy-mm-dd"))'; sm["B4"].font = font(size=10, color="5A6B7F")
    hdr = ("Group", "Lines listed", "Lines priced", "Total quantity", "Total value (GHS)")
    for j, h in enumerate(hdr, start=2):
        c = sm.cell(row=6, column=j, value=h); c.font = font(bold=True, color=WHITE, size=10); c.fill = PatternFill("solid", fgColor=NAVY); c.border = thin()
        c.alignment = Alignment(horizontal="center", wrap_text=True)
    G, Q, P, T = (f"Items!${L[h]}$2:${L[h]}${last}" for h in ("Price book group", "Quantity in stock", "Price to Hover Consult (GHS per unit)", "Line total (GHS)"))
    N = f"Items!${L['Item name']}$2:${L['Item name']}${last}"
    names = [g for g, _ in GROUPS] + ["Additional items"]
    first, add = 7, 7 + len(GROUPS)
    for i, g in enumerate(names):
        row = first + i
        sm.cell(row=row, column=2, value=g)
        if g == "Additional items":  # rows below the pre-listed SKUs have no group; take whole-sheet totals minus the groups
            rest = lambda whole, col: f"={whole}-SUM({col}{first}:{col}{add - 1})"
            vals = (rest(f'COUNTIFS({N},"<>")', "C"), rest(f'COUNTIFS({P},">0")', "D"), rest(f"SUM({Q})", "E"), rest(f"SUM({T})", "F"))
        else:
            vals = (f'=COUNTIFS({G},B{row},{N},"<>")', f'=COUNTIFS({G},B{row},{P},">0")', f"=SUMIFS({Q},{G},B{row})", f"=SUMIFS({T},{G},B{row})")
        for j, v in enumerate(vals, start=3): sm.cell(row=row, column=j, value=v)
        for j in range(2, 7):
            c = sm.cell(row=row, column=j); c.border = thin(); c.font = font(size=10)
            c.number_format = "#,##0.00" if j == 6 else "#,##0"
    tot = 7 + len(names)
    sm.cell(row=tot, column=2, value="Total")
    for j, col in ((3, "C"), (4, "D"), (5, "E"), (6, "F")):
        sm.cell(row=tot, column=j, value=f"=SUM({col}7:{col}{tot - 1})")
    for j in range(2, 7):
        c = sm.cell(row=tot, column=j); c.font = font(bold=True, size=10, color=NAVY); c.fill = PatternFill("solid", fgColor=PALE); c.border = thin()
        c.number_format = "#,##0.00" if j == 6 else "#,##0"
    sm.cell(row=tot + 2, column=2, value="Total value = Quantity in stock × Price per unit, summed per group. Lines left blank are not counted.").font = font(size=9, italic=True, color="5A6B7F")
    sm.cell(row=tot + 3, column=2, value=f'=IF(COUNTIFS({P},">0",Items!${stock}$2:${stock}${last},"")>0,"Check: "&COUNTIFS({P},">0",Items!${stock}$2:${stock}${last},"")&" priced line(s) have no stock status (red on Items).","Check: every priced line has a stock status.")').font = font(size=10, bold=True, color=BLUE)

    for sh in (ins, sd, sm):  # print each guide sheet on one page width
        sh.page_setup.orientation = "portrait"; sh.page_setup.fitToWidth = 1; sh.page_setup.fitToHeight = 0; sh.sheet_properties.pageSetUpPr.fitToPage = True
    wb.move_sheet("Lists", offset=1)  # Instructions, Supplier details, Items, Summary, Lists (hidden)
    wb.active = wb.sheetnames.index("Instructions")
    out = Path(out_path); out.parent.mkdir(parents=True, exist_ok=True); wb.save(out)
    print(f"wrote {out}: {len(items)} SKUs, {EXTRA_ROWS} extra rows")


if __name__ == "__main__":
    build(sys.argv[1])
