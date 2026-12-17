"""Creates sample/Trial Performance Tracker.xlsx (synthetic pharma data) in the same layout as the real tracker.
Run from the project folder:  python tools/make_sample.py"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from excel_io import build_workbook

rng = random.Random(11)
MONTHS = [f"{y}-{m:02d}" for y in (2026, 2027) for m in range(1, 13)][:18]      # Jan-26 .. Jun-27
A, P = "Aaryan Mendiratta", "Pulkit Goel"
# client, owner, cy, type, status, engagement, start_idx, months, total, prior (invoiced before 2026)
SPEC = [
 ("Veridian Therapeutics", A, 2026, "Forecasting", "Secured", "NSCLC Launch Forecast & Uptake Model", 0, 14, 420000, 0),
 ("Altimara Pharma", A, 2025, "Market Access", "Secured", "Payer Landscape & Pricing Corridor - Oncology", 0, 8, 260000, 90000),
 ("Corvane Biosciences", A, 2026, "Epidemiology", "Secured", "Rare Disease Patient Funnel Assessment", 1, 8, 180000, 0),
 ("Nexalis Oncology", A, 2026, "Competitive Intelligence", "Secured", "Competitive Landscape - KRAS Inhibitors", 3, 12, 310000, 0),
 ("Helioron Pharmaceuticals", A, 2026, "Commercial Analytics", "Secured", "Field Force Sizing & Targeting", 4, 9, 240000, 0),
 ("Brightwell Rx", A, 2026, "Strategy", "Probable", "Portfolio Prioritization - Immunology", 5, 10, 275000, 0),
 ("Solvane Life Sciences", A, 2027, "Real-World Evidence", "For 2027", "RWE Study Design - Cardio-Metabolic", 12, 6, 150000, 0),
 ("Targis Biopharma", A, 2026, "Forecasting", "On-Hold", "Biosimilar Erosion Forecast", 6, 3, 90000, 0),
 ("Veridian Therapeutics", P, 2026, "Market Access", "Secured", "Gene Therapy Launch Readiness", 0, 16, 480000, 0),
 ("Corvane Biosciences", P, 2025, "Forecasting", "Secured", "Hematology Franchise Long-Range Forecast", 0, 10, 200000, 70000),
 ("Altimara Pharma", P, 2026, "Commercial Analytics", "Secured", "Patient Segmentation - Respiratory", 0, 7, 150000, 0),
 ("Nexalis Oncology", P, 2026, "Strategy", "Secured", "Indication Sequencing Strategy", 2, 11, 290000, 0),
 ("Helioron Pharmaceuticals", P, 2026, "Epidemiology", "Secured", "Prevalence Modelling - Neurology", 1, 6, 120000, 0),
 ("Brightwell Rx", P, 2026, "Competitive Intelligence", "Secured", "Biosimilar Competitive Landscape", 6, 14, 330000, 0),
 ("Solvane Life Sciences", P, 2026, "Forecasting", "Probable", "Rare Disease Launch Forecast", 11, 8, 260000, 0),
 ("Targis Biopharma", P, 2026, "Market Access", "Possible", "HTA Dossier Support - EU5", 7, 9, 225000, 0),
 ("Altimara Pharma", P, 2026, "BD Strategy", "Lost", "Partnering Assessment - Respiratory", 3, 4, 120000, 0),
]

def dist(total, start, dur):
    base = total / dur
    v = [round(base * rng.uniform(0.88, 1.12), -2) for _ in range(dur)]
    v[-1] = round(total - sum(v[:-1]), -2)
    out = [0.0] * 24
    for i, x in enumerate(v):
        out[start + i] = x
    return out[:18]

rows = []
for cl, ow, cy, pt, st, eng, s, d, tot, prior in SPEC:
    vals = [0.0] * 18 if st == "Lost" else dist(tot, s, d)
    s26 = sum(vals[:12])
    te = 10000 if rng.random() < 0.3 else 0
    ptc = 20000 if rng.random() < 0.2 else 0
    sow = math.ceil((prior + sum(vals) + te + ptc) / 5000) * 5000 if st != "Lost" else tot
    if st == "On-Hold":
        sow = 200000
    nz = [i for i, v in enumerate(vals) if v]
    start = f"{MONTHS[nz[0]]}-01" if nz else f"{MONTHS[s]}-01"
    end = f"{MONTHS[nz[-1]]}-01" if nz else f"{MONTHS[min(s + d - 1, 17)]}-01"
    planned = 0 if st in ("Lost", "For 2027") else math.ceil(s26 * 1.02 / 5000) * 5000
    if st == "On-Hold":
        planned = 150000
    rows.append(dict(client=cl, owner=ow, cy=str(cy), po=f"PO-{str(cy)[2:]}-{rng.randint(1000, 9999)}", engagement=eng,
                     project_type=pt, status=st, sow=sow, start_date=start, end_date=end,
                     te_flag="Yes" if te else "No", ptc_flag="Yes" if ptc else "No", te_amt=te, ptc_amt=ptc,
                     alloc=0 if st in ("Lost", "For 2027") else 1.0, planned=planned,
                     months=dict(zip(MONTHS, vals))))

# ---- synthetic invoices: one NPF invoice per actual month (Jan-Nov 2026) + earlier-year history + some expenses
import datetime as dt
npf, exp = [], []
n = 1000
def inv(row, ym, amt, alloc, kind_list, desc):
    global n
    n += 1
    y, m = int(ym[:4]), int(ym[5:])
    d = dt.date(y, m, 28 if m != 2 else 27)
    kind_list.append(dict(invoice=f"INV-{n}", date=d.isoformat(), client=row["client"], po=row["po"], description=desc,
                          amount=float(amt), terms="Net 45", due_date=(d + dt.timedelta(days=45)).isoformat(), email="finance@example.com",
                          sp_status="Paid" if ym < "2026-10" else "Sent", reconciliation="", flags="", approval_date=d.isoformat(),
                          project_type=row["project_type"], allocation=alloc, month=ym, quarter=f"Q{(m - 1)//3 + 1}", month_no=m,
                          dup_flag="", po_mapped=row["po"], discount_adj=0.0, sob_note=""))
for r in rows:
    for ym, v in r["months"].items():
        if ym.startswith("2026") and ym <= "2026-11" and v:
            inv(r, ym, v, 2026, npf, f"{r['engagement']} - {ym}")
    if r["cy"] == "2025":
        for ym in ("2025-09", "2025-10", "2025-11", "2025-12"):
            inv(r, ym, round(rng.uniform(15000, 40000), -2), 2025, npf, f"{r['engagement']} - {ym}")
for yr in (2022, 2023, 2024):
    for r in rows[:6]:
        for k in range(3):
            inv(r, f"{yr}-{rng.randint(1, 12):02d}", round(rng.uniform(20000, 90000), -2), yr, npf, f"{r['engagement']} (history)")
for r in rows:
    if r["te_amt"]:
        ym = f"2026-{rng.randint(3, 10):02d}"
        inv(r, ym, r["te_amt"] * 0.6, 2026, exp, "Travel & expenses")
    if r["ptc_amt"]:
        inv(r, "2026-08", r["ptc_amt"] * 0.5, 2026, exp, "Pass-through cost")

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "sample", "Trial Performance Tracker.xlsx")
with open(out, "wb") as fh:
    fh.write(build_workbook(rows, MONTHS, "2026-11", invoices_npf=npf, invoices_exp=exp, owner_order=[A, P]).getvalue())
print("wrote", out, len(rows), "rows,", len(npf), "NPF invoices,", len(exp), "expense invoices")
