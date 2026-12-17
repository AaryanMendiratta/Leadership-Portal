"""Reading the tracker Excel into rows, and writing rows back to an Excel in the same layout."""
import datetime as dt
import io
import re
from openpyxl import Workbook, load_workbook
from openpyxl.comments import Comment
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.datavalidation import DataValidation

# Header text in the Excel (lower-case, spaces collapsed) -> field name used by the portal.
# If your real file uses different header names, add them here.
HEADER_ALIASES = {
    "client name": "client", "client": "client",
    "owner": "owner",
    "cy": "cy",
    "po #": "po", "po": "po", "po#": "po",
    "engagement name": "engagement", "engagement": "engagement",
    "project type": "project_type",
    "status": "status",
    "sow ($)": "sow", "sow": "sow",
    "start date": "start_date", "end date": "end_date",
    "t&e?": "te_flag", "ptc?": "ptc_flag",
    "t&e ($)": "te_amt", "ptc ($)": "ptc_amt",
    "cy alloc %": "alloc",
    "planned": "planned",
}
REQUIRED = ("client", "owner", "engagement", "sow")
TEXT_FIELDS = ("client", "owner", "cy", "po", "engagement", "project_type", "status", "te_flag", "ptc_flag")
NUM_FIELDS = ("sow", "planned", "te_amt", "ptc_amt", "alloc")
DATE_FIELDS = ("start_date", "end_date")
MONTH_NAMES = {n: i + 1 for i, n in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}


def _norm(v):
    return " ".join(str(v).split()).lower() if isinstance(v, str) else None


def _ym(v, default_year=None):
    """Month header -> 'YYYY-MM'. Accepts real dates, 'Jan-27', 'Jan 2027', and bare 'Jan' (uses default_year)."""
    if isinstance(v, (dt.datetime, dt.date)):
        return f"{v.year:04d}-{v.month:02d}"
    if isinstance(v, str):
        t = v.strip()
        for fmt in ("%b-%y", "%b %Y", "%b-%Y", "%Y-%m", "%m/%Y"):
            try:
                d = dt.datetime.strptime(t, fmt)
                return f"{d.year:04d}-{d.month:02d}"
            except ValueError:
                pass
        if default_year and t.lower()[:3] in MONTH_NAMES and len(t) <= 9 and t.isalpha():
            return f"{default_year:04d}-{MONTH_NAMES[t.lower()[:3]]:02d}"
    return None


def _iso(v):
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime("%Y-%m-%d")
    return "" if v is None else str(v).strip()


def _num(v, warnings, where):
    if v is None or v == "":
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(str(v).replace(",", "").replace("$", "").replace("%", "").strip())
    except ValueError:
        warnings.append(f"{where}: '{v}' is not a number, treated as 0")
        return 0.0


def _find_header(rows):
    """Best header row in the first rows of a sheet: most recognised columns + month columns."""
    best = None
    for r, vals in enumerate(rows, 1):
        fields = {}
        for c, v in enumerate(vals, 1):
            n = _norm(v)
            if n in HEADER_ALIASES:
                fields.setdefault(HEADER_ALIASES[n], c)
        if not all(f in fields for f in REQUIRED):
            continue
        months = sum(1 for v in vals if _ym(v, 2000))
        score = len(fields) * 10 + months
        if best is None or score > best[0]:
            best = (score, r, fields)
    return best


def parse_workbook(stream):
    wb = load_workbook(stream, read_only=True, data_only=True)
    best = None
    for ws in wb.worksheets:
        head = [list(r)[:90] for r in ws.iter_rows(min_row=1, max_row=40, values_only=True)]
        found = _find_header(head)
        if not found:
            continue
        score = found[0] + (1000 if ws.sheet_state == "visible" else 0)
        if best is None or score > best[0]:
            best = (score, ws, found, head)
    if best is None:
        names = ", ".join(w.title for w in wb.worksheets if w.sheet_state == "visible")
        raise ValueError("Could not find a sheet with a header row containing Client Name, Owner, Engagement Name and SOW ($). "
                         f"Sheets checked: {names}")
    _, ws, (_, hdr, cols), head = best
    warnings = []

    # financial year for bare month names ("Jan", "Feb" ...): from a title like "Forecast - 2026"
    fy = None
    for vals in head[:6]:
        for v in vals:
            m = isinstance(v, str) and re.search(r"(?:forecast|fy)\D{0,4}(20\d\d)", v, re.I)
            if m:
                fy = int(m.group(1))
                break
        if fy:
            break

    actuals = None
    for vals in head[:hdr]:
        for c, v in enumerate(vals):
            if isinstance(v, str) and "latest actuals month" in v.lower():
                for v2 in vals[c + 1:c + 6]:
                    actuals = _ym(v2)
                    if actuals:
                        break
    if fy is None:
        dated = [_ym(v) for v in head[hdr - 1] if isinstance(v, (dt.datetime, dt.date))]
        fy = int((actuals or (min(dated) if dated else None) or f"{dt.date.today().year}")[:4])

    month_cols = {}
    for c, v in enumerate(head[hdr - 1], 1):
        if c in cols.values():
            continue
        ym = _ym(v, fy)
        if ym:
            month_cols[c] = ym
    if not month_cols:
        raise ValueError(f"Found the header row on sheet '{ws.title}' but no month columns (Jan-26 ... or Jan, Feb ...).")

    rows, skipped = [], 0
    for r, vals in enumerate(ws.iter_rows(min_row=hdr + 1, values_only=True), hdr + 1):
        vals = list(vals)
        def at(c):
            return vals[c - 1] if c - 1 < len(vals) else None
        client = at(cols["client"])
        if client is None or str(client).strip() == "" or str(client).startswith("#"):
            continue
        if str(client).strip().lower() == "total":
            break
        row = {f: ("" if at(cols[f]) is None else str(at(cols[f])).strip()) if f in cols else "" for f in TEXT_FIELDS}
        for f in DATE_FIELDS:
            row[f] = _iso(at(cols[f])) if f in cols else ""
        if not row["owner"] or row["owner"].startswith("#"):
            skipped += 1
            warnings.append(f"Row {r} ({row['client']}): no owner, skipped")
            continue
        for f in NUM_FIELDS:
            row[f] = _num(at(cols[f]), warnings, f"Row {r} {f}") if f in cols else 0.0
        row["months"] = {ym: _num(at(c), warnings, f"Row {r} {ym}") for c, ym in month_cols.items()}
        rows.append(row)
    months = [month_cols[c] for c in sorted(month_cols)]

    invoices = {}
    owner_order = []
    plan = {}
    sob = {}
    for w in wb.worksheets:
        n = w.title.lower()
        if n == "dashboard":
            plan = _parse_plan(w, fy)
        elif n == "sob po map":
            sob["po"], sob["ctype"] = _parse_sob_map(w)
        elif n == "client summary":
            sob["clients"] = _parse_client_summary(w)
        if n.startswith("invoices") and "npf" in n:
            invoices["npf"] = parse_invoice_sheet(w, warnings)
        elif n.startswith("invoices") and "expense" in n:
            invoices["expense"] = parse_invoice_sheet(w, warnings)
        elif n.startswith("forecast input"):
            for vals in w.iter_rows(min_row=1, max_row=400, min_col=3, max_col=3, values_only=True):
                m = isinstance(vals[0], str) and re.match(r"^\d+\)\s*(.+?)\s*$", vals[0].strip())
                if m:
                    owner_order.append(m.group(1))
    return {"months": months, "actuals": actuals, "rows": rows, "warnings": warnings, "sheet": ws.title, "skipped": skipped,
            "invoices": invoices, "owner_order": owner_order, "plan": plan, "sob": sob}


SOB_BUCKETS = ["BD&L", "Models", "Cycle Support", "MR", "Platforms"]


def _parse_sob_map(ws):
    """'SOB PO Map' sheet: one table per year (PO, client, total before discounts, bucket %, customer type)
    and the client to customer-type map (status at the start of each year)."""
    rows = list(ws.iter_rows(values_only=True))
    pos, ctype, year = [], [], None
    for r in rows:
        r = list(r) + [None] * (34 - len(r))
        head = r[2] if isinstance(r[2], str) else ""
        m = re.match(r"^\d\)\s*(20\d\d)\s*[-\u2013]", head)
        if m:
            year = int(m.group(1))
            continue
        if year and r[3] not in (None, "", "PO # (as on Invoices - NPF)") and str(r[3]).strip().lower() != "total":
            total = r[9] if isinstance(r[9], (int, float)) else 0
            pct = [float(x) if isinstance(x, (int, float)) else 0.0 for x in r[10:15]]
            pos.append({"year": year, "po": str(r[3]).strip(), "engagement": str(r[4] or "").strip(), "client": str(r[5] or "").strip(),
                        "total": float(total or 0), "pct": pct, "ctype": str(r[21] or "").strip()})
        if isinstance(r[27], str) and r[27].strip() and r[27] != "Client (as on SOB PO Map)":
            for y, v in zip((2023, 2024, 2025, 2026), r[28:32]):
                if isinstance(v, str) and v.strip():
                    ctype.append({"client": r[27].strip(), "year": y, "ctype": v.strip()})
    return pos, ctype


def _parse_client_summary(ws):
    """'Client Summary' section 1: fees by client and year (2011 onward; the last column, current year, is ignored)."""
    out, years = [], None
    for r in ws.iter_rows(min_row=1, max_row=80, values_only=True):
        r = list(r) + [None] * 24
        if r[3] == "Client" and isinstance(r[4], (int, float)):
            years = [int(x) if isinstance(x, (int, float)) else None for x in r[4:20]]
            continue
        if years and isinstance(r[3], str) and r[3].strip() and r[3].strip().lower() != "total":
            for y, v in zip(years, r[4:20]):
                if y and isinstance(v, (int, float)):
                    out.append({"client": r[3].strip(), "year": y, "amount": float(v)})
        if years and isinstance(r[2], str) and r[2].startswith("2)"):
            break
    return out


def _parse_plan(ws, fy):
    """Monthly plan from the Dashboard sheet: the row labelled 'CY26 Plan' followed by 12 monthly amounts."""
    for vals in ws.iter_rows(min_row=1, max_row=80, max_col=40, values_only=True):
        for c, v in enumerate(vals):
            if isinstance(v, str) and re.fullmatch(rf"CY\s?{str(fy)[2:]}\s+Plan", v.strip(), re.I):
                nums = [x for x in vals[c + 1:c + 13]]
                if len(nums) == 12 and all(isinstance(x, (int, float)) for x in nums):
                    return {f"{fy}-{i + 1:02d}": float(x) for i, x in enumerate(nums)}
    return {}


# ---------------------------------------------------------------- invoices
INVOICE_ALIASES = [   # (header starts with, field)
    ("invoice", "invoice"), ("date", "date"), ("client", "client"), ("p.o. number", "po"), ("description", "description"),
    ("net professional", "amount"), ("t&e", "amount"), ("terms", "terms"), ("due date", "due_date"),
    ("recipient email", "email"), ("sp status", "sp_status"), ("reconciliation", "reconciliation"), ("flags", "flags"),
    ("approval date", "approval_date"), ("project type", "project_type"), ("allocation", "allocation"), ("month", "month"),
    ("quarter", "quarter"), ("#month", "month_no"), ("duplication flag", "dup_flag"), ("po # (mapped)", "po_mapped"),
    ("discount", "discount_adj"), ("sob note", "sob_note"),
]
INVOICE_TEXT = ("invoice", "client", "po", "description", "terms", "email", "sp_status", "reconciliation", "flags",
                "project_type", "quarter", "dup_flag", "po_mapped", "sob_note")


def _inv_field(v):
    n = _norm(v)
    if not n:
        return None
    for start, field in INVOICE_ALIASES:
        if n == start or (len(start) > 4 and n.startswith(start)):
            return field
    return None


def _inv_date(v):
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime("%Y-%m-%d")
    if isinstance(v, str) and v.strip():
        t = v.strip()
        for fmt in ("%m/%d/%Y", "%m/%d/%y", "%Y-%m-%d", "%d-%b-%Y", "%b %d, %Y"):
            try:
                return dt.datetime.strptime(t, fmt).strftime("%Y-%m-%d")
            except ValueError:
                pass
        return t
    return ""


def _intval(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def parse_invoice_sheet(ws, warnings):
    rows_iter = ws.iter_rows(values_only=True)
    cols, hdr = {}, None
    buffer = []
    for r, vals in enumerate(rows_iter, 1):
        if hdr is None:
            if r > 15:
                return []
            found = {}
            for c, v in enumerate(vals, 1):
                f = _inv_field(v)
                if f and f not in found:
                    found[f] = c
            if {"invoice", "date", "client", "po", "amount"} <= set(found):
                hdr, cols = r, found
            continue
        def at(f):
            c = cols.get(f)
            return vals[c - 1] if c and c - 1 < len(vals) else None
        if all(at(f) in (None, "") for f in ("invoice", "client", "amount")):
            continue
        row = {f: ("" if at(f) is None else str(at(f)).strip()) for f in INVOICE_TEXT}
        for f in ("date", "due_date", "approval_date"):
            row[f] = _inv_date(at(f))
        row["amount"] = _num(at("amount"), warnings, f"{ws.title} row {r} amount")
        row["discount_adj"] = _num(at("discount_adj"), warnings, f"{ws.title} row {r} discount") if "discount_adj" in cols else 0.0
        row["allocation"] = _intval(at("allocation"))
        row["month_no"] = _intval(at("month_no"))
        m = _ym(at("month")) if at("month") not in (None, "") else None
        row["month"] = m or ""
        if row["month"] and not row["month_no"]:
            row["month_no"] = int(row["month"][5:])
        if row["month"] and not row["quarter"]:
            row["quarter"] = f"Q{(int(row['month'][5:]) - 1) // 3 + 1}"
        if row["allocation"] is None and row["date"][:4].isdigit():
            row["allocation"] = int(row["date"][:4])
        buffer.append(row)
    return buffer


# ---------------------------------------------------------------- export
# The export copies the look of the real "Forecast" sheet: title band, actuals-month cell, "Professional Fees" block,
# grey header row (red for next-year months), Secured / Probable subtotal rows, status colours,
# hidden detail columns (J:P) and grouped month columns.
FONT = "Aptos Narrow"
MONEY = '"$"#,##0;\\("$"#,##0\\);"-"'
USD = '"$"#,##0'
LINE = Side(style="thin", color="D9D9D9")
BOX = Border(left=LINE, right=LINE, top=LINE, bottom=LINE)
DATA_BORDER = Border(left=LINE, right=LINE, bottom=LINE)
F_GREY = PatternFill("solid", start_color="F2F2F2", end_color="F2F2F2")
F_SUB = PatternFill("solid", start_color="D9D9D9", end_color="D9D9D9")
F_HEAD = PatternFill("solid", start_color="7F7F7F", end_color="7F7F7F")
F_RED = PatternFill("solid", start_color="C00000", end_color="C00000")
F_SEL = PatternFill("solid", start_color="F8ECCC", end_color="F8ECCC")
F_GREEN = PatternFill("solid", start_color="375623", end_color="375623")
MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def _f(**k):
    return Font(name=FONT, size=k.pop("size", 9), **k)


def _date(v):
    try:
        return dt.datetime.strptime(v, "%Y-%m-%d").date() if v else None
    except (TypeError, ValueError):
        return None


def _forecast_sheet(ws, engagements, months, actuals, title=None):
    """Writes the Forecast sheet in the layout of the real one. Derived columns are formulas."""
    fy = int(months[0][:4])
    ws.title = "Forecast"
    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 100

    # B Client | C Owner | D CY | E PO | F Engagement | G Type | H Status | I SOW | J Start | K End | L T&E? | M PTC?
    # N T&E $ | O PTC $ | P CY Alloc % | Q Planned | R FY Sum | S Leftover | T Invoiced YTD | U.. months
    first_m = 21
    last_col = first_m + len(months) - 1
    fy_idx = [i for i, m in enumerate(months) if m.startswith(str(fy))]
    fy_a, fy_b = L(first_m + fy_idx[0]), L(first_m + fy_idx[-1])
    HDR, SUB1, SUB2, R0 = 8, 9, 10, 11
    R1 = max(R0 + len(engagements) - 1, R0)

    # --- title band
    ws.row_dimensions[1].height = 37.5
    for c in range(1, last_col + 1):
        ws.cell(1, c).fill = F_GREY
        ws.cell(1, c).border = Border(bottom=Side(style="thin", color="C00000"))
    t = ws.cell(1, 2, title or f"Forecast - {fy}")
    t.font = Font(name=FONT, size=14, bold=True, color="BD302B")
    t.alignment = Alignment(horizontal="left", vertical="center")

    # --- latest actuals month selector
    sel = Border(left=Side(style="thin", color="BFBFBF"), right=Side(style="thin", color="BFBFBF"),
                 top=Side(style="thin", color="BFBFBF"), bottom=Side(style="thin", color="BFBFBF"))
    ws["C3"] = "Select Latest Actuals Month:"
    ws["C3"].font, ws["C3"].alignment, ws["C3"].border = _f(bold=True), Alignment(horizontal="right", vertical="center"), sel
    if actuals:
        ws["D3"] = dt.date(int(actuals[:4]), int(actuals[5:]), 1)
    ws["D3"].number_format = "mmm-yy"
    ws["D3"].fill, ws["D3"].font, ws["D3"].border = F_SEL, _f(size=10), sel
    ws["D3"].alignment = Alignment(horizontal="center", vertical="center")
    dv = DataValidation(type="list", formula1=f"=${fy_a}$7:${fy_b}$7", allow_blank=False)
    ws.add_data_validation(dv)
    dv.add("D3")

    # --- "Professional Fees" block
    ws.merge_cells("Q3:S3")
    ws["Q3"] = "Professional Fees"
    ws["Q3"].font, ws["Q3"].alignment = _f(size=12), Alignment(horizontal="center")
    for c in (17, 18, 19):
        x = ws.cell(4, c, str(fy))
        x.fill, x.font, x.alignment = F_HEAD, _f(color="FFFFFF", bold=True), Alignment(horizontal="left")
        x.border = Border(left=LINE, right=LINE, top=LINE)
    ws.row_dimensions[4].height = 18

    # --- hidden helper row 7: real month dates (used by the formulas)
    for r in (2, 5, 6, 7):
        ws.row_dimensions[r].hidden = True
    for i, m in enumerate(months):
        c = ws.cell(7, first_m + i, dt.date(int(m[:4]), int(m[5:]), 1))
        c.number_format, c.fill, c.font = "mmm-yy", F_GREEN, _f(size=10, bold=True, color="FFFFFF")

    # --- header row
    heads = ["Client Name", "Owner", "CY", "PO #", "Engagement Name", "Project Type", "Status", "SOW ($)",
             "Start Date", "End Date", "T&E?", "PTC?", "T&E ($)", "PTC ($)", "CY Alloc %", "Planned",
             f"{fy} Sum", "Leftover", "Invoiced YTD ($)"]
    for i, h in enumerate(heads):
        ws.cell(HDR, 2 + i, h)
    for i, m in enumerate(months):
        ws.cell(HDR, first_m + i, MONTH_ABBR[int(m[5:]) - 1] if m.startswith(str(fy)) else f"{MONTH_ABBR[int(m[5:]) - 1]}-{m[2:4]}")
    for c in range(2, last_col + 1):
        x = ws.cell(HDR, c)
        is_next_year = c >= first_m and not months[c - first_m].startswith(str(fy))
        x.fill = F_RED if is_next_year else F_HEAD
        x.font = _f(bold=True, color="FFFFFF")
        x.alignment = Alignment(horizontal="left")
        x.border = Border(left=LINE, right=LINE, top=LINE)

    # --- status subtotal rows (Secured / Probable), as in the real sheet
    for r, label in ((SUB1, "Secured"), (SUB2, "Probable")):
        for c in range(2, last_col + 1):
            x = ws.cell(r, c)
            x.fill, x.font = F_SUB, _f()
            x.alignment = Alignment(horizontal="left", vertical="center")
            x.border = Border() if c in (18, 19) else BOX
        ws.cell(r, 8, label)
        for c in range(20, last_col + 1):
            x = ws.cell(r, c, f"=SUMIFS({L(c)}${R0}:{L(c)}${R1},$H${R0}:$H${R1},$H{r})")
            x.number_format = MONEY

    # --- data rows
    for i, e in enumerate(engagements):
        r = R0 + i
        vals = {2: e.get("client", ""), 3: e.get("owner", ""), 4: _int(e.get("cy")), 5: e.get("po", ""),
                6: e.get("engagement", ""), 7: e.get("project_type", ""), 8: e.get("status", ""),
                9: e.get("sow", 0), 10: _date(e.get("start_date")), 11: _date(e.get("end_date")),
                12: e.get("te_flag", ""), 13: e.get("ptc_flag", ""), 14: e.get("te_amt", 0), 15: e.get("ptc_amt", 0),
                16: e.get("alloc", 0), 17: e.get("planned", 0)}
        for c, v in vals.items():
            ws.cell(r, c, v)
        for k, m in enumerate(months):
            ws.cell(r, first_m + k, e["months"].get(m, 0) or 0)
        ws.cell(r, 18, f"=SUM({fy_a}{r}:{fy_b}{r})")
        ws.cell(r, 19, f"=R{r}-Q{r}")
        ws.cell(r, 20, f'=SUMIFS(${fy_a}{r}:${fy_b}{r},${fy_a}$7:${fy_b}$7,"<="&$D$3)')
        for c in range(2, last_col + 1):
            x = ws.cell(r, c)
            x.font = _f()
            x.alignment = Alignment(horizontal="left", vertical="center")
            x.border = Border() if c in (18, 19) else DATA_BORDER
            if c in (2, 3, 4, 18, 19):
                x.fill = F_GREY
            x.number_format = (USD if c in (9, 14, 15, 17, 20) else "mm/dd/yyyy" if c in (10, 11) else "0%" if c == 16
                               else "0" if c == 4 else MONEY if c >= 18 else "General")

    # --- conditional formats: status colours, forecast months highlighted
    for text, colour in (("Secured", "C6EFCE"), ("Probable", "FFEB9C"), ("Possible", "D6E4F0"), ("Lost", "FFC7CE")):
        ws.conditional_formatting.add(
            f"H{R0}:H{R1}",
            FormulaRule(formula=[f'NOT(ISERROR(SEARCH("{text}",H{R0})))'],
                        fill=PatternFill("solid", start_color=colour, end_color=colour)))
    ws.conditional_formatting.add(
        f"{fy_a}{R0}:{fy_b}{R1}",
        FormulaRule(formula=[f'AND({fy_a}$7>$D$3,$B{R0}<>"")'],
                    fill=PatternFill("solid", start_color="FFF2CC", end_color="FFF2CC")))

    # --- columns: widths, hidden detail columns, grouped months
    widths = {1: 9, 2: 22, 3: 7, 4: 5.8, 5: 14, 6: 40.7, 7: 20, 8: 10, 9: 11, 10: 10, 11: 9.5, 12: 5, 13: 5,
              14: 7, 15: 7, 16: 7, 17: 11, 18: 10, 19: 10, 20: 12}
    longest = max([len(str(e.get("owner", ""))) for e in engagements] + [0])
    widths[3] = max(7, min(20, longest * 0.95 + 1))      # owner codes are short, full names need more room
    widths[2] = max(22, min(34, max([len(str(e.get("client", ""))) for e in engagements] + [0]) + 2))
    for c in range(1, last_col + 1):
        ws.column_dimensions[L(c)].width = widths.get(c, 9.5)
    for c in range(10, 17):                      # Start/End, T&E, PTC, Alloc: kept in the file, hidden like the real sheet
        ws.column_dimensions[L(c)].hidden = True
    for k, i in enumerate(fy_idx):               # first half of the year's months grouped and collapsed
        if k < 6:
            d = ws.column_dimensions[L(first_m + i)]
            d.outlineLevel, d.hidden = 1, True
    if len(fy_idx) > 6:
        ws.column_dimensions[L(first_m + fy_idx[6])].collapsed = True
    for i, m in enumerate(months):               # next-year months grouped (left expanded)
        if not m.startswith(str(fy)):
            ws.column_dimensions[L(first_m + i)].outlineLevel = 1
    ws.freeze_panes = "C9"
    ws.auto_filter.ref = f"B{HDR}:{L(last_col)}{R1}"


def _int(v):
    try:
        return int(str(v).strip())
    except (TypeError, ValueError):
        return v or ""


# ---------------------------------------------------------------- Forecast Inputs sheet (one block per leader)
AF = "Arial"
def _a(**k):
    return Font(name=AF, size=k.pop("size", 9), **k)

F_INPUT = PatternFill("solid", start_color="F8ECCC", end_color="F8ECCC")
F_GOLD = PatternFill("solid", start_color="F0D995", end_color="F0D995")
F_G2026 = PatternFill("solid", start_color="7F7F7F", end_color="7F7F7F")
F_DARK = PatternFill("solid", start_color="595959", end_color="595959")
F_NEXT = PatternFill("solid", start_color="E97132", end_color="E97132")
GRID = Side(style="thin", color="D9D9D9")
MONEY_A = '"$"#,##0;\\("$"#,##0\\);"-"'


def _inputs_sheet(ws, engagements, months, actuals, owner_order):
    fy = int(months[0][:4])
    ws.title = "Forecast Inputs"
    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 100
    first_m = 27                                   # AA
    last_col = first_m + len(months) - 1
    fy_idx = [i for i, m in enumerate(months) if m.startswith(str(fy))]
    ny_idx = [i for i, m in enumerate(months) if m.startswith(str(fy + 1))]
    fa, fb = L(first_m + fy_idx[0]), L(first_m + fy_idx[-1])
    na, nb = (L(first_m + ny_idx[0]), L(first_m + ny_idx[-1])) if ny_idx else (None, None)
    last_l = L(last_col)

    ws.row_dimensions[1].height = 37.5
    for c in range(1, last_col + 1):
        ws.cell(1, c).fill = F_GREY
        ws.cell(1, c).border = Border(bottom=Side(style="thin", color="C00000"))
    t = ws.cell(1, 2, "Forecast Inputs | Viscadia Monthly Performance Report")
    t.font, t.alignment = Font(name=AF, size=14, bold=True, color="BD302B"), Alignment(horizontal="left", vertical="center")
    # helper rows: latest actuals month, which months are actuals (1) and the month dates
    ws.cell(2, 22, "Latest actuals:").font = _a(color="7F7F7F")
    if actuals:
        ws.cell(2, 23, dt.date(int(actuals[:4]), int(actuals[5:]), 1)).number_format = "mmm-yy"
    ws.cell(2, 23).font = _a(bold=True)
    for i, m in enumerate(months):
        flag = 1 if (m.startswith(str(fy)) and actuals and m <= actuals) else 0
        ws.cell(2, first_m + i, flag).font = _a(color="7F7F7F")
        c = ws.cell(3, first_m + i, dt.date(int(m[:4]), int(m[5:]), 1))
        c.number_format, c.font = "mmm-yy", _a(color="7F7F7F")

    owners = list(owner_order or [])
    for e in engagements:
        if e["owner"] not in owners:
            owners.append(e["owner"])
    heads = ["Client Name", "CY", "Engagement Name", "Project Type", "Status", "PO #", "Start Date", "End Date", "SOW ($)",
             "T&E?", "PTC?", "T&E ($)", "PTC ($)", "PF ($)", f"{fy} \nAlloc %", f"{fy} \nPF", f"{fy + 1} \nAlloc %", f"{fy + 1} \nPF",
             "Total", "T&E", "PF", f"{fy} Remaining", f"{fy} \nTotal", f"{fy + 1} \nTotal"]
    r = 5
    for n, owner in enumerate(owners, 1):
        rows = [e for e in engagements if e["owner"] == owner]
        ws.cell(r, 3, f"{n}) {owner}").font = _a(bold=True)
        for c, label, fill in ((17, str(fy), F_G2026), (19, str(fy + 1), F_NEXT), (21, "Act", None)):
            x = ws.cell(r, c, label)
            if fill:
                x.fill, x.font = fill, _a(bold=True, color="FFFFFF")
            else:
                x.font = _a(bold=True)
            x.alignment = Alignment(horizontal="left")
            if c == 21:
                ws.cell(r, 22, "Act").font = _a(bold=True)
                ws.cell(r, 23, "Act").font = _a(bold=True)
        hr = r + 1
        ws.row_dimensions[hr].height = 26
        for i, h in enumerate(heads):
            ws.cell(hr, 3 + i, h)
        for i, m in enumerate(months):
            ws.cell(hr, first_m + i, MONTH_ABBR[int(m[5:]) - 1] if m.startswith(str(fy)) else f"{MONTH_ABBR[int(m[5:]) - 1]}-{m[2:4]}")
        for c in range(3, last_col + 1):
            x = ws.cell(hr, c)
            x.fill, x.font = F_DARK, _a(bold=True, color="FFFFFF")
            x.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            x.border = Border(left=GRID, right=GRID, top=GRID, bottom=GRID)
        for k, e in enumerate(rows):
            rr = hr + 1 + k
            vals = {3: e.get("client", ""), 4: _int(e.get("cy")), 5: e.get("engagement", ""), 6: e.get("project_type", ""),
                    7: e.get("status", ""), 8: e.get("po", ""), 9: _date(e.get("start_date")), 10: _date(e.get("end_date")),
                    11: e.get("sow", 0), 12: e.get("te_flag", ""), 13: e.get("ptc_flag", ""), 14: e.get("te_amt", 0),
                    15: e.get("ptc_amt", 0), 17: e.get("alloc", 0), 18: e.get("planned", 0)}
            for c, v in vals.items():
                ws.cell(rr, c, v)
            ws.cell(rr, 16, f"=K{rr}-N{rr}-O{rr}")
            ws.cell(rr, 19, f"=1-Q{rr}")
            ws.cell(rr, 20, f"=(K{rr}-N{rr}-O{rr})*S{rr}")
            ws.cell(rr, 21, f"=IF($H{rr}=\"\",\"\",SUMIFS('Invoices - NPF'!$G:$G,'Invoices - NPF'!$E:$E,$H{rr})"
                            f"+SUMIFS('Invoices - Expense (2026)'!$G:$G,'Invoices - Expense (2026)'!$E:$E,$H{rr}))")
            ws.cell(rr, 22, f"=U{rr}-W{rr}")
            ws.cell(rr, 23, f"=SUMIFS(${fa}{rr}:${last_l}{rr},${fa}$2:${last_l}$2,1)")
            ws.cell(rr, 24, f"=R{rr}-W{rr}")
            ws.cell(rr, 25, f"=SUM({fa}{rr}:{fb}{rr})")
            ws.cell(rr, 26, f"=SUM({na}{rr}:{nb}{rr})" if na else 0)
            for i, m in enumerate(months):
                col = first_m + i
                if m.startswith(str(fy)) and actuals and m <= actuals and e.get("po"):
                    ws.cell(rr, col, f"=IF($H{rr}=\"\",\"\",SUMIFS('Invoices - NPF'!$G$3:$G$5000,'Invoices - NPF'!$E$3:$E$5000,$H{rr},"
                                     f"'Invoices - NPF'!$S$3:$S$5000,{int(m[5:])},'Invoices - NPF'!$P$3:$P$5000,{fy}))")
                else:
                    ws.cell(rr, col, e["months"].get(m, 0) or 0)
            for c in range(3, last_col + 1):
                x = ws.cell(rr, c)
                x.font = _a()
                x.border = Border(left=GRID, right=GRID, bottom=GRID)
                x.alignment = Alignment(horizontal="left", vertical="center")
                if c <= 8:
                    x.fill = F_GREY
                elif c in (9, 10):
                    x.fill = F_GOLD
                elif c in (11, 14, 15, 17, 18, 19, 20):
                    x.fill = F_INPUT
                elif c >= first_m:
                    m = months[c - first_m]
                    is_act = m.startswith(str(fy)) and actuals and m <= actuals and e.get("po")
                    if not is_act:
                        x.fill = F_INPUT
                x.number_format = ("0" if c == 4 else "mmm-yy" if c in (9, 10) else "#,##0" if c in (11, 14, 15, 16, 18)
                                   else "0%" if c in (17, 19) else MONEY_A if c >= 20 else "General")
        r = hr + len(rows) + 3                  # two blank rows before the next block

    widths = {1: 5.8, 2: 3.7, 3: 20, 4: 6, 5: 38, 6: 16, 7: 10, 8: 14, 9: 9, 10: 9, 11: 10.7, 12: 5, 13: 5, 14: 9, 15: 9,
              16: 10, 17: 9, 18: 10.7, 19: 9, 20: 10.7, 21: 11.3, 22: 10, 23: 10.7, 24: 11, 25: 10, 26: 10}
    for c in range(1, last_col + 1):
        ws.column_dimensions[L(c)].width = widths.get(c, 9 if c < first_m else 8.5)
    for c in (9, 10, 12, 13):                    # Start/End date and T&E?/PTC? flags are hidden, as in the real sheet
        ws.column_dimensions[L(c)].hidden = True


# ---------------------------------------------------------------- invoice sheets
INV_HEADERS = [  # (column number, header, field, number format)
    (2, "Invoice", "invoice", "General"), (3, "Date", "date", "mm/dd/yyyy"), (4, "Client ", "client", "General"),
    (5, "P.O. Number", "po", "General"), (6, "Description", "description", "General"), (7, "{amount}", "amount", "#,##0.00"),
    (8, "Terms", "terms", "General"), (9, "Due Date", "due_date", "mm/dd/yyyy"), (10, "Recipient Email", "email", "General"),
    (11, "SP Status", "sp_status", "General"), (12, "Reconciliation", "reconciliation", "General"), (13, "Flags", "flags", "General"),
    (14, "Approval Date", "approval_date", "mm/dd/yyyy"), (15, "Project Type", "project_type", "General"),
    (16, "Allocation", "allocation", "0"), (17, "Month", "month", "mmm-yy"), (18, "Quarter", "quarter", "General"),
    (19, "#Month", "month_no", "0"), (20, "Duplication Flag", "dup_flag", "General"),
    (30, "PO # (mapped)", "po_mapped", "General"), (31, "Discount / adj. ", "discount_adj", "#,##0.00"), (32, "SOB note", "sob_note", "General"),
]


def _invoice_sheet(ws, name, amount_header, rows):
    ws.title = name
    ws.sheet_view.showGridLines = False
    ws.row_dimensions[2].height = 26
    for col, head, field, fmt in INV_HEADERS:
        x = ws.cell(2, col, head.replace("{amount}", amount_header))
        x.fill, x.font = F_DARK, _a(bold=True, color="FFFFFF")
        x.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        x.border = Border(left=GRID, right=GRID, top=GRID, bottom=GRID)
    for k, row in enumerate(rows):
        r = 3 + k
        for col, head, field, fmt in INV_HEADERS:
            v = row.get(field)
            if field in ("date", "due_date", "approval_date"):
                v = _date(v) or (v or None)
            elif field == "month":
                v = dt.date(int(v[:4]), int(v[5:7]), 1) if v else None
            elif v == "" or (isinstance(v, str) and v.startswith("#")):
                v = None          # blank, or an Excel error text such as #N/A copied from the source
            x = ws.cell(r, col, v)
            x.font, x.number_format = _a(), fmt
    widths = {2: 9, 3: 11, 4: 24, 5: 14, 6: 36, 7: 14, 8: 11, 9: 11, 10: 22, 11: 22, 12: 14, 13: 12, 14: 11, 15: 16,
              16: 10, 17: 9, 18: 8, 19: 8, 20: 10, 30: 14, 31: 12, 32: 22}
    for c in range(1, 33):
        ws.column_dimensions[L(c)].width = widths.get(c, 3 if 21 <= c <= 29 else 9)
    ws.freeze_panes = "A3"
    ws.auto_filter.ref = f"B2:T{max(3 + len(rows) - 1, 3)}"


def build_workbook(engagements, months, actuals, title=None, invoices_npf=None, invoices_exp=None, owner_order=None):
    """Whole workbook in the layout of the real model: Forecast Inputs, Invoices - NPF, Forecast, Invoices - Expense."""
    wb = Workbook()
    ws_in = wb.active
    _inputs_sheet(ws_in, engagements, months, actuals, owner_order)
    _invoice_sheet(wb.create_sheet(), "Invoices - NPF", "Net Professional ($)", invoices_npf or [])
    _forecast_sheet(wb.create_sheet(), engagements, months, actuals, title)
    _invoice_sheet(wb.create_sheet(), "Invoices - Expense (2026)", "T&E", invoices_exp or [])
    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return out
