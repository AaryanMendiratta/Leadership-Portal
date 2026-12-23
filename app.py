"""Leadership Performance Portal - backend (Flask + SQL database).

Local use: SQLite file (portal.db). AWS use: set DATABASE_URL to an RDS PostgreSQL URL.
"""
import datetime as dt
import hmac
import io
import json
import os
import re
from collections import defaultdict

from flask import Flask, Response, g, jsonify, request, send_file, send_from_directory
from sqlalchemy import (Column, Float, ForeignKey, Integer, MetaData, String, Table, Text, UniqueConstraint,
                        create_engine, delete, func, insert, select, update)

from excel_io import build_workbook, parse_workbook

BASE = os.path.dirname(os.path.abspath(__file__))
DB_URL = os.environ.get("DATABASE_URL", f"sqlite:///{os.path.join(BASE, 'portal.db')}")
if DB_URL.startswith("postgres://"):
    DB_URL = DB_URL.replace("postgres://", "postgresql://", 1)
if DB_URL.startswith("postgresql://"):          # newer SQLAlchemy defaults to psycopg 3; we install psycopg2
    DB_URL = DB_URL.replace("postgresql://", "postgresql+psycopg2://", 1)
DB_URL = DB_URL.replace("&channel_binding=require", "").replace("channel_binding=require&", "")
UPLOAD_DIR = os.environ.get("UPLOAD_DIR", os.path.join(BASE, "uploads"))
S3_BUCKET = os.environ.get("S3_BUCKET")
try:   # default leader names for the owner codes; names typed on the portal override these
    with open(os.path.join(BASE, "owner_names.json"), encoding="utf-8") as _fh:
        DEFAULT_NAMES = json.load(_fh)
except (OSError, ValueError):
    DEFAULT_NAMES = {}
DEFAULT_MONTHS = [f"{y}-{m:02d}" for y in (2026, 2027) for m in range(1, 13)]

engine = create_engine(DB_URL, pool_pre_ping=True)
md = MetaData()
engagements = Table(
    "engagements", md,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("client", String(200)), Column("owner", String(120), index=True),
    Column("cy", String(10)), Column("po", String(40)),
    Column("engagement", String(300)), Column("project_type", String(100)),
    Column("status", String(40)), Column("sow", Float, default=0), Column("planned", Float, default=0),
    Column("start_date", String(10)), Column("end_date", String(10)),
    Column("te_flag", String(10)), Column("ptc_flag", String(10)),
    Column("te_amt", Float, default=0), Column("ptc_amt", Float, default=0), Column("alloc", Float, default=0))
month_values = Table(
    "month_values", md,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("engagement_id", Integer, ForeignKey("engagements.id", ondelete="CASCADE"), index=True),
    Column("ym", String(7)), Column("amount", Float, default=0),
    UniqueConstraint("engagement_id", "ym"))
invoices = Table(
    "invoices", md,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("kind", String(10), index=True),                       # 'npf' or 'expense'
    Column("invoice", String(40)), Column("date", String(10)), Column("client", String(200)),
    Column("po", String(60), index=True), Column("description", String(400)), Column("amount", Float, default=0),
    Column("terms", String(60)), Column("due_date", String(10)), Column("email", String(200)),
    Column("sp_status", String(200)), Column("reconciliation", String(100)), Column("flags", String(200)),
    Column("approval_date", String(10)), Column("project_type", String(100)),
    Column("allocation", Integer, index=True), Column("month", String(7)), Column("quarter", String(4)),
    Column("month_no", Integer), Column("dup_flag", String(20)), Column("po_mapped", String(60)),
    Column("discount_adj", Float, default=0), Column("sob_note", String(400)))
sob_po = Table(
    "sob_po", md,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("year", Integer, index=True), Column("po", String(80), index=True), Column("engagement", String(300)),
    Column("client", String(200)), Column("total", Float, default=0),
    Column("p_bdl", Float, default=0), Column("p_models", Float, default=0), Column("p_cycle", Float, default=0),
    Column("p_mr", Float, default=0), Column("p_plat", Float, default=0), Column("ctype", String(30)))
client_type = Table(
    "client_type", md,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("client", String(200), index=True), Column("year", Integer), Column("ctype", String(30)))
client_year = Table(
    "client_year", md,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("client", String(200), index=True), Column("year", Integer), Column("amount", Float, default=0))
settings = Table("settings", md, Column("key", String(50), primary_key=True), Column("value", Text))
audit_log = Table(
    "audit_log", md,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("ts", String(30)), Column("action", String(40)), Column("detail", Text))
md.create_all(engine)

INV_FIELDS = ["invoice", "date", "client", "po", "description", "amount", "terms", "due_date", "email", "sp_status",
              "reconciliation", "flags", "approval_date", "project_type", "allocation", "month", "quarter", "month_no",
              "dup_flag", "po_mapped", "discount_adj", "sob_note"]
INV_TEXT = ["invoice", "client", "po", "description", "terms", "email", "sp_status", "reconciliation", "flags",
            "project_type", "quarter", "dup_flag", "po_mapped", "sob_note"]
INV_DATES = ["date", "due_date", "approval_date"]


def _migrate():
    """Adds columns that older copies of the database do not have yet."""
    from sqlalchemy import inspect
    insp = inspect(engine)
    for table in (engagements, invoices):
        have = {c["name"] for c in insp.get_columns(table.name)}
        with engine.begin() as conn:
            for col in table.columns:
                if col.name not in have:
                    kind = "FLOAT" if isinstance(col.type, Float) else "INTEGER" if isinstance(col.type, Integer) else f"VARCHAR({col.type.length or 100})"
                    conn.exec_driver_sql(f'ALTER TABLE {table.name} ADD COLUMN "{col.name}" {kind}')


_migrate()

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024


# ------------------------------------------------------------- login (admin + view-only)
import hashlib
from flask import session

_ADMIN = lambda: (os.environ.get("BASIC_AUTH_USER"), os.environ.get("BASIC_AUTH_PASS"))
_VIEWER = lambda: (os.environ.get("VIEWER_USER"), os.environ.get("VIEWER_PASS"))
app.secret_key = os.environ.get("SECRET_KEY") or hashlib.sha256(
    ("lp|" + "|".join(x or "" for x in (*_ADMIN(), *_VIEWER()))).encode()).hexdigest()
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
                  SESSION_COOKIE_SECURE=bool(os.environ.get("VERCEL")),
                  PERMANENT_SESSION_LIFETIME=dt.timedelta(hours=12))


def _match(u, p, pair):
    return bool(pair[0] and pair[1]) and hmac.compare_digest(u or "", pair[0]) and hmac.compare_digest(p or "", pair[1])


def _login_role(u, p):
    if _match(u, p, _ADMIN()):
        return "admin"
    if _match(u, p, _VIEWER()):
        return "viewer"
    return None


def _role():
    """Role of the current request: admin (full), viewer (read-only) or None (not signed in).
    A signed login cookie is used first; HTTP Basic credentials still work for scripts.
    If no admin login is configured the site is open (local use)."""
    if not (_ADMIN()[0] and _ADMIN()[1]):
        return "admin"
    r = session.get("role")
    if r in ("admin", "viewer"):
        return r
    a = request.authorization
    return _login_role(a.username, a.password) if a else None


@app.before_request
def _gate():
    if request.path in ("/healthz", "/api/login", "/api/logout"):
        return None
    role = _role()
    g.role = role
    if role is None:
        if request.path == "/":
            return None                                   # index() shows the login page
        return jsonify(error="Please sign in."), 401
    if role == "viewer" and (request.method not in ("GET", "HEAD") or request.path.startswith("/api/export")):
        return jsonify(error="View-only login: you cannot upload, edit or export. Ask an admin."), 403


@app.post("/api/login")
def api_login():
    d = request.get_json(silent=True) or {}
    role = _login_role(str(d.get("username", "")).strip(), str(d.get("password", "")))
    if not role:
        import time
        time.sleep(0.8)                                   # slows down password guessing
        return jsonify(error="Wrong username or password."), 401
    session.clear()
    session.permanent = True
    session["role"], session["user"] = role, str(d.get("username", "")).strip()
    return jsonify(role=role, user=session["user"])


@app.post("/api/logout")
def api_logout():
    session.clear()
    return jsonify(ok=True)


@app.after_request
def _no_cache(resp):          # always serve the newest pages and data
    if request.path.startswith(("/api/", "/static/")) or request.path == "/":
        resp.headers["Cache-Control"] = "no-store"
    return resp


# ------------------------------------------------------------- helpers
def _now():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _log(conn, action, detail):
    conn.execute(insert(audit_log).values(ts=_now(), action=action, detail=detail[:2000]))


def _get_setting(conn, key, default=None):
    row = conn.execute(select(settings.c.value).where(settings.c.key == key)).first()
    return json.loads(row[0]) if row else default


def _set_setting(conn, key, value):
    conn.execute(delete(settings).where(settings.c.key == key))
    conn.execute(insert(settings).values(key=key, value=json.dumps(value)))


def _inv_index(conn):
    """Invoice totals used by the model: by (PO, allocation year, month number) for NPF, and by PO for NPF + expenses."""
    by_month, by_po, has_npf = defaultdict(float), defaultdict(float), False
    for po, alloc, mno, amt in conn.execute(select(invoices.c.po, invoices.c.allocation, invoices.c.month_no, invoices.c.amount)
                                            .where(invoices.c.kind == "npf")):
        has_npf = True
        if po:
            by_month[(po, alloc, mno)] += amt or 0
            by_po[po] += amt or 0
    for po, amt in conn.execute(select(invoices.c.po, invoices.c.amount).where(invoices.c.kind == "expense")):
        if po:
            by_po[po] += amt or 0
    return by_month, by_po, has_npf


def _locked_months(months, actuals, fy):
    return [m for m in months if m.startswith(str(fy)) and actuals and m <= actuals]


def _load(conn):
    months = _get_setting(conn, "months", DEFAULT_MONTHS)
    actuals = _get_setting(conn, "actuals", None)
    rows = [dict(r._mapping) for r in conn.execute(select(engagements).order_by(engagements.c.owner, engagements.c.id))]
    mv = {}
    for r in conn.execute(select(month_values)):
        mv.setdefault(r.engagement_id, {})[r.ym] = r.amount or 0
    by_month, by_po, has_npf = _inv_index(conn)
    fy = int(months[0][:4])
    locked = _locked_months(months, actuals, fy)
    for e in rows:
        e["months"] = {m: mv.get(e["id"], {}).get(m, 0) for m in months}
        e["linked"] = bool(has_npf and e["po"])
        e["locked"] = locked if e["linked"] else []
        if e["linked"]:                       # actual months come from the invoices, like the Excel model
            for m in locked:
                e["months"][m] = by_month.get((e["po"], fy, int(m[5:])), 0.0)
        e["_act_total"] = by_po.get(e["po"], 0.0) if e["po"] else 0.0
    return months, actuals, rows


def _derive(e, months, actuals):
    fy = months[0][:4]
    ny = str(int(fy) + 1)
    spend = sum(e["months"][m] for m in months if m.startswith(fy))
    invoiced = sum(e["months"][m] for m in months if m.startswith(fy) and actuals and m <= actuals)
    sow, te, ptc, alloc = e["sow"] or 0, e["te_amt"] or 0, e["ptc_amt"] or 0, e["alloc"] or 0
    e["fy_spend"] = spend
    e["leftover"] = spend - (e["planned"] or 0)           # same as the tracker: Sum minus Planned
    e["invoiced_ytd"] = invoiced
    e["ny_total"] = sum(e["months"][m] for m in months if m.startswith(ny))
    e["pf"] = sow - te - ptc
    e["alloc_next"] = 1 - alloc
    e["planned_next"] = (sow - te - ptc) * (1 - alloc)
    e["act_total"] = e.pop("_act_total", 0.0)
    e["act_pf"] = invoiced
    e["act_te"] = e["act_total"] - invoiced
    e["remaining"] = (e["planned"] or 0) - invoiced
    return e


def _owner_order(conn, rows):
    order = list(_get_setting(conn, "owner_order", []))
    for e in rows:
        if e["owner"] not in order:
            order.append(e["owner"])
    return order


def _clean(payload):
    out = {}
    for k in ("client", "owner", "cy", "po", "engagement", "project_type", "status",
              "start_date", "end_date", "te_flag", "ptc_flag"):
        if k in payload:
            out[k] = str(payload[k] or "").strip()[:300]
    for k in ("sow", "planned", "te_amt", "ptc_amt", "alloc"):
        if k in payload:
            try:
                out[k] = float(payload[k] or 0)
            except (TypeError, ValueError):
                raise ValueError(f"{k} must be a number")
    months = {}
    for ym, v in (payload.get("months") or {}).items():
        if not re.fullmatch(r"\d{4}-\d{2}", ym):
            raise ValueError("bad month key")
        try:
            months[ym] = float(v or 0)
        except (TypeError, ValueError):
            raise ValueError(f"{ym} must be a number")
    return out, months


def _save_upload_copy(data, filename):
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", filename)
    name = f"{dt.datetime.now().strftime('%Y%m%d-%H%M%S')}_{safe}"
    if S3_BUCKET:
        import boto3
        boto3.client("s3", region_name=os.environ.get("AWS_REGION")).put_object(
            Bucket=S3_BUCKET, Key=f"uploads/{name}", Body=data, ServerSideEncryption="AES256")
        return f"s3://{S3_BUCKET}/uploads/{name}"
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    path = os.path.join(UPLOAD_DIR, name)
    with open(path, "wb") as fh:
        fh.write(data)
    return path


# ------------------------------------------------------------- pages and state
@app.get("/")
def index():
    if g.role is None:
        return send_from_directory(app.static_folder, "login.html")
    return send_from_directory(app.static_folder, "index.html")


@app.get("/api/state")
def state():
    with engine.connect() as conn:
        months, actuals, rows = _load(conn)
        rows = [_derive(e, months, actuals) for e in rows]
        names = {**DEFAULT_NAMES, **_get_setting(conn, "owner_names", {})}
        owners = _owner_order(conn, rows)
        counts = {k: conn.execute(select(func.count()).select_from(invoices).where(invoices.c.kind == k)).scalar()
                  for k in ("npf", "expense")}
        fy = int(months[0][:4])
        py = {f"{fy - 1}-{r[0]:02d}": r[1] or 0 for r in conn.execute(
            select(invoices.c.month_no, func.sum(invoices.c.amount)).where((invoices.c.kind == "npf") & (invoices.c.allocation == fy - 1))
            .group_by(invoices.c.month_no)) if r[0]}
        plan = _get_setting(conn, "plan", {})
        hist = _history(conn, rows, months, fy)
    return jsonify({"role": getattr(g, "role", "admin"), "auth": bool(_ADMIN()[0] and _ADMIN()[1]), "user": session.get("user", ""), "has_viewer": bool(_VIEWER()[0] and _VIEWER()[1]), "months": months, "actuals": actuals, "engagements": rows, "owner_names": names,
                    "owners": owners, "invoice_counts": counts, "plan": plan, "prior_year": py,
                    "history": hist["rows"], "hist_months": hist["months"], "inv_lite": hist["inv"], "exp_lite": hist["exp"]})


def _canon_map(conn):
    m = {}
    for (c,) in conn.execute(select(client_year.c.client).distinct()):
        m[_norm(c)] = c
    return m


def _history(conn, rows, months, fy):
    """Prior-year (e.g. 2025) projects built from the invoices, plus a light invoice list for the drill-downs.
    Projects are keyed by 'PO # (mapped)' (the PO column is blank on most 2025 invoices)."""
    hy = fy - 1
    canon = _canon_map(conn)
    for e in rows:                                   # one display name per client across years (DSI = Daiichi Sankyo)
        e["cname"] = _canon(e["client"], canon) or e["client"]
    q = conn.execute(select(invoices).where((invoices.c.kind == "npf") & (invoices.c.allocation == hy)))
    groups = {}
    for r in q:
        key = (r.po_mapped or r.po or "").strip()
        if not key:
            continue
        g = groups.setdefault(key, {"months": {}, "client": r.client or "", "desc": r.description or ""})
        ym = f"{hy}-{(r.month_no or 0):02d}"
        g["months"][ym] = g["months"].get(ym, 0) + (r.amount or 0)
    names = {r.po: (r.engagement, r.client) for r in conn.execute(select(sob_po).where(sob_po.c.year == hy))}
    eng_by_po = {(e["po"] or "").strip(): e for e in rows if (e["po"] or "").strip()}
    all_time = defaultdict(float)
    for po, amt in conn.execute(select(invoices.c.po_mapped, invoices.c.amount).where(invoices.c.kind == "npf")):
        if po:
            all_time[po.strip()] += amt or 0
    hist = []
    for key, g in groups.items():
        if key in eng_by_po:                         # a project that continues into the current year: add its 2025 months
            eng_by_po[key]["months"].update(g["months"])
            continue
        nm, cl = names.get(key, (None, None))
        client = cl or g["client"]
        hist.append({"id": "h:" + key, "hist": True, "client": client, "cname": _canon(client, canon) or client,
                     "owner": "", "cy": str(hy), "po": key, "engagement": nm or g["desc"] or key, "project_type": "", "status": "Secured",
                     "sow": 0, "pf": 0, "planned": 0, "months": g["months"], "act_total": all_time.get(key, 0.0), "act_pf": 0, "invoiced_ytd": 0,
                     "linked": False, "locked": []})
    hist.sort(key=lambda h: (h["cname"], h["engagement"]))
    hm = [f"{hy}-{i:02d}" for i in range(1, 13)] if groups else []
    inv, exp = [], []
    for r in conn.execute(select(invoices).where(invoices.c.allocation.in_([hy, fy]))):
        key = ((r.po_mapped or r.po or "") if r.allocation == hy else (r.po or r.po_mapped or "")).strip()
        if r.kind == "npf":
            if r.month_no:
                inv.append({"n": r.invoice, "po": key, "ym": f"{r.allocation}-{r.month_no:02d}", "a": r.amount or 0, "d": r.date or "", "c": r.client or ""})
        elif r.month and re.fullmatch(r"\d{4}-\d{2}", r.month) and r.allocation and r.allocation >= 2000:
            exp.append({"n": r.invoice, "po": (r.po or "").strip(), "ym": r.month, "a": r.amount or 0, "d": r.date or "", "c": r.client or ""})
    return {"rows": hist, "months": hm, "inv": inv, "exp": exp}


@app.post("/api/upload")
def upload():
    f = request.files.get("file")
    if not f or not f.filename.lower().endswith((".xlsx", ".xlsm")):
        return jsonify({"error": "Please choose an .xlsx file."}), 400
    data = f.read()
    try:
        parsed = parse_workbook(io.BytesIO(data))
    except Exception as exc:  # parsing problems are user-facing
        return jsonify({"error": f"Could not read the file: {exc}"}), 400
    try:
        saved = _save_upload_copy(data, f.filename)
    except OSError:          # read-only file system (e.g. Vercel): the data is still saved in the database
        saved = "not stored (read-only disk)"
    with engine.begin() as conn:
        conn.execute(delete(month_values))
        conn.execute(delete(engagements))
        for row in parsed["rows"]:
            eid = conn.execute(insert(engagements).values(
                **{k: row[k] for k in ("client", "owner", "cy", "po", "engagement", "project_type", "status", "sow", "planned",
                                       "start_date", "end_date", "te_flag", "ptc_flag", "te_amt", "ptc_amt", "alloc")}
            )).inserted_primary_key[0]
            conn.execute(insert(month_values), [{"engagement_id": eid, "ym": ym, "amount": v} for ym, v in row["months"].items()])
        for kind, rows in parsed["invoices"].items():
            conn.execute(delete(invoices).where(invoices.c.kind == kind))
            for i in range(0, len(rows), 500):
                conn.execute(insert(invoices), [{**r, "kind": kind} for r in rows[i:i + 500]])
        order = parsed["owner_order"] or []
        for r in parsed["rows"]:
            if r["owner"] not in order:
                order.append(r["owner"])
        _set_setting(conn, "owner_order", order)
        sob = parsed.get("sob") or {}
        if sob.get("po"):
            conn.execute(delete(sob_po))
            conn.execute(insert(sob_po), [dict(year=r["year"], po=r["po"], engagement=r["engagement"][:300], client=r["client"], total=r["total"],
                                                p_bdl=r["pct"][0], p_models=r["pct"][1], p_cycle=r["pct"][2], p_mr=r["pct"][3], p_plat=r["pct"][4],
                                                ctype=r["ctype"]) for r in sob["po"]])
            conn.execute(delete(client_type))
            if sob.get("ctype"):
                conn.execute(insert(client_type), sob["ctype"])
        if sob.get("clients"):
            conn.execute(delete(client_year))
            for i in range(0, len(sob["clients"]), 500):
                conn.execute(insert(client_year), sob["clients"][i:i + 500])
        if parsed.get("plan"):
            _set_setting(conn, "plan", parsed["plan"])
        _set_setting(conn, "months", parsed["months"])
        _set_setting(conn, "actuals", parsed["actuals"] or parsed["months"][0])
        _log(conn, "upload", f"{f.filename} (sheet {parsed['sheet']}): {len(parsed['rows'])} rows, "
                             f"invoices {({k: len(v) for k, v in parsed['invoices'].items()})}, stored at {saved}")
    return jsonify({"rows": len(parsed["rows"]), "sheet": parsed["sheet"],
                    "invoices": {k: len(v) for k, v in parsed["invoices"].items()}, "warnings": parsed["warnings"][:20]})


# ------------------------------------------------------------- engagements (Forecast Inputs)
@app.post("/api/engagements")
def create():
    try:
        fields, months = _clean(request.get_json(force=True))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    if not fields.get("owner"):
        return jsonify({"error": "Owner is required."}), 400
    fields.setdefault("client", "New client")
    with engine.begin() as conn:
        eid = conn.execute(insert(engagements).values(**fields)).inserted_primary_key[0]
        if months:
            conn.execute(insert(month_values), [{"engagement_id": eid, "ym": k, "amount": v} for k, v in months.items()])
        _log(conn, "create", f"engagement {eid}: {fields.get('client')} / {fields.get('engagement')}")
    return jsonify({"id": eid})


@app.put("/api/engagements/<int:eid>")
def edit(eid):
    try:
        fields, months = _clean(request.get_json(force=True))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    with engine.begin() as conn:
        cur = conn.execute(select(engagements.c.po).where(engagements.c.id == eid)).first()
        if cur is None:
            return jsonify({"error": "Not found"}), 404
        actuals = _get_setting(conn, "actuals", None)
        ms = _get_setting(conn, "months", DEFAULT_MONTHS)
        _, _, has_npf = _inv_index(conn)
        po_after = fields.get("po", cur[0])
        locked = set(_locked_months(ms, actuals, int(ms[0][:4]))) if (has_npf and po_after) else set()
        months = {k: v for k, v in months.items() if k not in locked}        # actual months come from invoices
        if fields:
            conn.execute(update(engagements).where(engagements.c.id == eid).values(**fields))
        for ym, v in months.items():
            res = conn.execute(update(month_values).where(
                (month_values.c.engagement_id == eid) & (month_values.c.ym == ym)).values(amount=v))
            if res.rowcount == 0:
                conn.execute(insert(month_values).values(engagement_id=eid, ym=ym, amount=v))
        _log(conn, "update", f"engagement {eid}: {json.dumps({**fields, 'months_changed': len(months)})}")
    return jsonify({"ok": True})


@app.delete("/api/engagements/<int:eid>")
def remove(eid):
    with engine.begin() as conn:
        conn.execute(delete(month_values).where(month_values.c.engagement_id == eid))
        conn.execute(delete(engagements).where(engagements.c.id == eid))
        _log(conn, "delete", f"engagement {eid}")
    return jsonify({"ok": True})


@app.put("/api/actuals")
def set_actuals():
    ym = (request.get_json(force=True) or {}).get("value", "")
    if not re.fullmatch(r"\d{4}-\d{2}", ym):
        return jsonify({"error": "bad month"}), 400
    with engine.begin() as conn:
        _set_setting(conn, "actuals", ym)
        _log(conn, "actuals", ym)
    return jsonify({"ok": True})


@app.put("/api/plan")
def set_plan():
    data = request.get_json(force=True) or {}
    plan = {}
    for k, v in data.items():
        if re.fullmatch(r"\d{4}-\d{2}", k):
            try:
                plan[k] = float(v or 0)
            except (TypeError, ValueError):
                return jsonify({"error": "plan values must be numbers"}), 400
    with engine.begin() as conn:
        _set_setting(conn, "plan", plan)
        _log(conn, "plan", f"{len(plan)} months")
    return jsonify({"ok": True})


@app.put("/api/owner_names")
def set_owner_names():
    data = request.get_json(force=True) or {}
    names = {str(k)[:60]: str(v).strip()[:80] for k, v in data.items() if str(v).strip()}
    with engine.begin() as conn:
        _set_setting(conn, "owner_names", names)
        _log(conn, "owner_names", json.dumps(names))
    return jsonify({"ok": True})


# ------------------------------------------------------------- invoices
def _clean_invoice(payload, existing=None):
    out = {}
    for k in INV_TEXT:
        if k in payload:
            out[k] = str(payload[k] or "").strip()[:400]
    for k in INV_DATES:
        if k in payload:
            v = str(payload[k] or "").strip()
            if v and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
                raise ValueError(f"{k} must be a date")
            out[k] = v
    for k in ("amount", "discount_adj"):
        if k in payload:
            try:
                out[k] = float(str(payload[k] or 0).replace(",", "").replace("$", ""))
            except ValueError:
                raise ValueError(f"{k} must be a number")
    for k in ("allocation", "month_no"):
        if k in payload:
            try:
                out[k] = int(float(payload[k])) if str(payload[k]).strip() != "" else None
            except ValueError:
                raise ValueError(f"{k} must be a whole number")
    if "month" in payload:
        v = str(payload["month"] or "").strip()[:7]
        if v and not re.fullmatch(r"\d{4}-\d{2}", v):
            raise ValueError("month must look like 2026-05")
        out["month"] = v
        if v:   # month drives quarter and month number, as in the model
            out["quarter"] = f"Q{(int(v[5:]) - 1) // 3 + 1}"
            out["month_no"] = int(v[5:])
    cur = existing or {}
    d = out.get("date", cur.get("date"))
    if d and "date" in out:                                  # new date: fill month / allocation when they are empty
        if not out.get("month", cur.get("month")):
            out["month"] = d[:7]
            out["quarter"] = f"Q{(int(d[5:7]) - 1) // 3 + 1}"
            out["month_no"] = int(d[5:7])
        if out.get("allocation", cur.get("allocation")) in (None, 0):
            out["allocation"] = int(d[:4])
    return out


@app.get("/api/invoices")
def list_invoices():
    kind = "expense" if request.args.get("kind") == "expense" else "npf"
    year = request.args.get("year", "")
    q = (request.args.get("q") or "").strip().lower()
    page = max(int(request.args.get("page", 1) or 1), 1)
    per = min(max(int(request.args.get("per", 200) or 200), 10), 1000)
    cond = [invoices.c.kind == kind]
    if year and year != "all":
        cond.append(invoices.c.allocation == int(year))
    if q:
        like = f"%{q}%"
        cond.append(func.lower(func.coalesce(invoices.c.invoice, "") + " " + func.coalesce(invoices.c.client, "") + " "
                               + func.coalesce(invoices.c.po, "") + " " + func.coalesce(invoices.c.description, "")).like(like))
    with engine.connect() as conn:
        total = conn.execute(select(func.count()).select_from(invoices).where(*cond)).scalar()
        amount = conn.execute(select(func.coalesce(func.sum(invoices.c.amount), 0)).where(*cond)).scalar()
        rows = [dict(r._mapping) for r in conn.execute(
            select(invoices).where(*cond).order_by(invoices.c.date.desc(), invoices.c.id.desc()).limit(per).offset((page - 1) * per))]
        years = [r[0] for r in conn.execute(select(invoices.c.allocation).where(invoices.c.kind == kind).distinct())
                 if r[0] and r[0] >= 2000]
    return jsonify({"rows": rows, "total": total, "amount": amount, "page": page, "per": per, "years": sorted(years, reverse=True)})


@app.post("/api/invoices")
def create_invoice():
    payload = request.get_json(force=True) or {}
    try:
        fields = _clean_invoice(payload)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    kind = "expense" if payload.get("kind") == "expense" else "npf"
    with engine.begin() as conn:
        iid = conn.execute(insert(invoices).values(kind=kind, **fields)).inserted_primary_key[0]
        _log(conn, "invoice_create", f"{kind} {iid}")
        row = dict(conn.execute(select(invoices).where(invoices.c.id == iid)).first()._mapping)
    return jsonify(row)


@app.put("/api/invoices/<int:iid>")
def edit_invoice(iid):
    with engine.begin() as conn:
        cur = conn.execute(select(invoices).where(invoices.c.id == iid)).first()
        if cur is None:
            return jsonify({"error": "Not found"}), 404
        try:
            fields = _clean_invoice(request.get_json(force=True) or {}, dict(cur._mapping))
        except ValueError as exc:
            return jsonify({"error": str(exc)}), 400
        if fields:
            conn.execute(update(invoices).where(invoices.c.id == iid).values(**fields))
        _log(conn, "invoice_update", f"{iid}: {json.dumps(fields)[:500]}")
        row = dict(conn.execute(select(invoices).where(invoices.c.id == iid)).first()._mapping)
    return jsonify(row)


@app.delete("/api/invoices/<int:iid>")
def delete_invoice(iid):
    with engine.begin() as conn:
        conn.execute(delete(invoices).where(invoices.c.id == iid))
        _log(conn, "invoice_delete", str(iid))
    return jsonify({"ok": True})


# ------------------------------------------------------------- summary (invoice based charts)
@app.get("/api/summary")
def summary():
    with engine.connect() as conn:
        months = _get_setting(conn, "months", DEFAULT_MONTHS)
        fy = int(months[0][:4])
        by_year = defaultdict(float)
        for alloc, amt in conn.execute(select(invoices.c.allocation, invoices.c.amount).where(invoices.c.kind == "npf")):
            if alloc and alloc >= 2000:
                by_year[alloc] += amt or 0
        exp_month, exp_owner = defaultdict(float), defaultdict(float)
        po_owner = {po: o for po, o in conn.execute(select(engagements.c.po, engagements.c.owner)) if po}
        for po, month, alloc, amt in conn.execute(select(invoices.c.po, invoices.c.month, invoices.c.allocation, invoices.c.amount)
                                                  .where(invoices.c.kind == "expense")):
            if alloc == fy or (month or "").startswith(str(fy)):
                if month and month.startswith(str(fy)):
                    exp_month[month] += amt or 0
                exp_owner[po_owner.get(po, "Unmapped")] += amt or 0
    return jsonify({"fy": fy, "revenue_by_year": [{"year": y, "amount": by_year[y]} for y in sorted(by_year)],
                    "expenses_by_month": dict(exp_month), "expenses_by_owner": dict(exp_owner)})


# ------------------------------------------------------------- source of business
BUCKETS = ["BD&L", "Models", "Cycle Support", "MR", "Platforms"]
BUCKET_COLS = ["p_bdl", "p_models", "p_cycle", "p_mr", "p_plat"]
TYPES = ["Top 50", "Spec Pharma", "Emerging"]
NOISE = {"inc", "gmbh", "pharmaceutical", "pharmaceuticals", "pharma", "oncology", "global", "us", "switzerland", "therapeutics", "sa", "america", "healthcare", "corp", "co", "ltd", "llc"}
ALIASES = {"dsi": "daiichisankyo", "gild": "gilead", "revmed": "revolutionmedicines", "seagenglobal": "seagen"}


def _norm(name):
    words = [w for w in re.sub(r"[^a-z0-9 ]", " ", (name or "").lower()).split() if w not in NOISE]
    k = "".join(words)
    return ALIASES.get(k, k)


def _canon(name, canon_keys):
    """Maps a client name as written on an invoice / the forecast to the name used on the Client Summary sheet."""
    k = _norm(name)
    if not k:
        return None
    if k in canon_keys:
        return canon_keys[k]
    for ck, cn in canon_keys.items():
        if len(ck) >= 4 and len(k) >= 4 and (ck.startswith(k) or k.startswith(ck)):
            return cn
    return None


def _po_key(e):
    po = (e.get("po") or "").strip()
    return f"ENG:{e['id']}" if po.upper() in ("", "NA", "N/A", "TBD") or po.upper().startswith("TEMP") else po


def sob_compute(conn, probable=False, possible=False):
    months, actuals, rows = _load(conn)
    rows = [_derive(e, months, actuals) for e in rows]
    fy = int(months[0][:4])
    pos = {}
    for r in conn.execute(select(sob_po)):
        pos[(r.year, str(r.po))] = r
    # customer type by client (normalised), per year
    ctypes = defaultdict(dict)
    for r in conn.execute(select(client_type)):
        ctypes[r.year][_norm(r.client)] = r.ctype
    cy = defaultdict(lambda: defaultdict(float))
    canon = {}
    for r in conn.execute(select(client_year)):
        cy[r.client][r.year] += r.amount or 0
        canon[_norm(r.client)] = r.client

    nxt = fy + 1 if any(m.startswith(str(fy + 1)) for m in months) else None   # next year (forecast only, e.g. Jan-Jun 2027)
    cur_years = [fy] + ([nxt] if nxt else [])

    def fy_amount(e, yr=None):
        yr = yr or fy
        tot = 0.0
        for m in months:
            if not m.startswith(str(yr)):
                continue
            v = e["months"].get(m, 0) or 0
            if actuals and m <= actuals:
                tot += v
            elif e["status"] == "Secured" or (e["status"] == "Probable" and probable) or (e["status"] == "Possible" and possible):
                tot += v
        return tot

    detail, by_bucket, by_type = [], defaultdict(lambda: defaultdict(float)), defaultdict(lambda: defaultdict(float))
    type_clients = defaultdict(lambda: defaultdict(float))
    # history years straight from the SOB PO Map
    for (y, po), r in pos.items():
        if y >= fy:
            continue
        pct = [getattr(r, c) or 0 for c in BUCKET_COLS]
        for b, p in zip(BUCKETS, pct):
            by_bucket[y][b] += (r.total or 0) * p
        by_type[y][r.ctype or "Not mapped"] += r.total or 0
        type_clients[y][(r.ctype or "Not mapped", r.client)] += r.total or 0
        detail.append({"year": y, "po": r.po, "engagement": r.engagement, "client": r.client, "ctype": r.ctype or "Not mapped",
                       "total": r.total or 0, "buckets": {b: (r.total or 0) * p for b, p in zip(BUCKETS, pct) if p}})
    # current year (and next year's forecast): engagements (actuals + selected forecast) mapped through the PO map
    unmapped, unknown_type = [], defaultdict(float)
    client_fy = defaultdict(lambda: defaultdict(float))
    for yy in cur_years:
        for e in rows:
            amt = fy_amount(e, yy)
            if not amt:
                continue
            key = _po_key(e)
            r = pos.get((yy, key)) or pos.get((yy, "ENG:%s" % e["id"])) or (pos.get((fy, key)) if yy != fy else None)
            cname = _canon(e["client"], canon) or e["client"]
            client_fy[yy][cname] += amt
            ct = (r.ctype if r and r.ctype else None) or ctypes[fy].get(_norm(e["client"])) or ctypes[fy].get(_norm(cname))
            if not ct:
                for kk, vv in ctypes[fy].items():
                    if len(kk) >= 4 and (kk.startswith(_norm(e["client"])) or _norm(e["client"]).startswith(kk)):
                        ct = vv
                        break
            if not ct and yy == fy:
                unknown_type[e["client"]] += amt
            ct = ct or "Not mapped"
            if r:
                pct = [getattr(r, c) or 0 for c in BUCKET_COLS]
                bk = {b: amt * p for b, p in zip(BUCKETS, pct) if p}
                lost = amt - sum(bk.values())
                if lost > 0.5:
                    bk["Not yet allocated"] = lost
            else:
                bk = {"Not yet allocated": amt}
                if yy == fy:
                    unmapped.append({"key": key, "po": e["po"], "client": e["client"], "engagement": e["engagement"], "status": e["status"], "amount": amt})
            for b, v in bk.items():
                by_bucket[yy][b] += v
            by_type[yy][ct] += amt
            type_clients[yy][(ct, cname)] += amt
            detail.append({"year": yy, "po": e["po"], "engagement": e["engagement"], "client": e["client"], "ctype": ct, "total": amt, "buckets": bk})
    # earlier years with no PO map (2022): client totals from the Client Summary, not allocated to buckets
    for y0 in range(2022, min(y for (y, _) in pos) if pos else fy):
        for c, vals in cy.items():
            v = vals.get(y0, 0) or 0
            if v <= 0.5:
                continue
            by_bucket[y0]["Not yet allocated"] += v
            by_type[y0]["Not mapped"] += v
            type_clients[y0][("Not mapped", c)] += v
            detail.append({"year": y0, "po": "", "engagement": "Client total (no PO-level mapping before 2023)", "client": c, "ctype": "Not mapped", "total": v, "buckets": {"Not yet allocated": v}})
    # aggregate unmapped rows by key
    um = {}
    for u in unmapped:
        o = um.setdefault(u["key"], {**u, "amount": 0.0}); o["amount"] += u["amount"]
    # new vs continuing clients
    for yy in cur_years:
        for c, v in client_fy[yy].items():
            cy[c][yy] = v
        for c in list(cy):
            if c not in client_fy[yy]:
                cy[c][yy] = 0
    years = list(range(2022, cur_years[-1] + 1))

    def billed(c, y):
        return (cy[c].get(y, 0) or 0) > 0.5
    ret = {}
    for y in years:
        cur = [c for c in cy if billed(c, y)]
        prev = [c for c in cy if billed(c, y - 1) and not (y >= 2024 and _norm(c).startswith("seagen"))]   # Seagen: acquired by Pfizer Dec-23, not a lost client
        first = {c: min((yy for yy in cy[c] if billed(c, yy)), default=None) for c in cur}
        new = [c for c in cur if first[c] == y]
        cont = [c for c in cur if c not in new]
        gone = [c for c in prev if c not in cur]
        ret[y] = {"new": sorted(new, key=lambda c: -cy[c][y]), "continuing": sorted(cont, key=lambda c: -cy[c][y]),
                  "discontinued": sorted(gone), "prior": len(prev),
                  "new_fees": sum(cy[c][y] for c in new), "cont_fees": sum(cy[c][y] for c in cont),
                  "retained": len([c for c in prev if c in cur])}
    for d_ in detail:
        d_["cname"] = _canon(d_["client"], canon) or d_["client"]
    by_client = defaultdict(lambda: defaultdict(float))
    for d_ in detail:
        by_client[d_["year"]][d_["cname"]] += d_["total"]
    tc = {y: {t: sorted(([c, v] for (tt, c), v in type_clients[y].items() if tt == t and v > 0.5), key=lambda x: -x[1]) for t in TYPES + ["Not mapped"]} for y in type_clients}
    return {"fy": fy, "next_year": nxt, "years": [y for y in sorted(by_bucket)], "cy_years": years, "buckets": BUCKETS + ["Not yet allocated"], "types": TYPES + ["Not mapped"],
            "by_bucket": {y: dict(v) for y, v in by_bucket.items()}, "by_type": {y: dict(v) for y, v in by_type.items()},
            "type_clients": tc, "retention": ret, "by_client": {y: dict(v) for y, v in by_client.items()}, "detail": detail, "unmapped": sorted(um.values(), key=lambda x: -x["amount"]),
            "unknown_type": sorted(([c, v] for c, v in unknown_type.items()), key=lambda x: -x[1]),
            "include": {"probable": probable, "possible": possible}}


@app.get("/api/sob")
def sob_api():
    with engine.connect() as conn:
        return jsonify(sob_compute(conn, request.args.get("probable") == "1", request.args.get("possible") == "1"))


@app.put("/api/sob/po")
def sob_set_po():
    d = request.get_json(force=True) or {}
    key, bucket = str(d.get("key", "")).strip(), d.get("bucket")
    if not key or bucket not in BUCKETS:
        return jsonify({"error": "choose a bucket"}), 400
    with engine.begin() as conn:
        months = _get_setting(conn, "months", DEFAULT_MONTHS)
        fy = int(months[0][:4])
        conn.execute(delete(sob_po).where((sob_po.c.year == fy) & (sob_po.c.po == key)))
        vals = {c: (1.0 if b == bucket else 0.0) for c, b in zip(BUCKET_COLS, BUCKETS)}
        conn.execute(insert(sob_po).values(year=fy, po=key, engagement=str(d.get("engagement", ""))[:300], client=str(d.get("client", ""))[:200], total=0, ctype="", **vals))
        _log(conn, "sob_po", f"{key} -> {bucket}")
    return jsonify({"ok": True})


@app.put("/api/sob/client_type")
def sob_set_client_type():
    d = request.get_json(force=True) or {}
    client, ctype = str(d.get("client", "")).strip(), d.get("ctype")
    if not client or ctype not in TYPES:
        return jsonify({"error": "choose a customer type"}), 400
    with engine.begin() as conn:
        months = _get_setting(conn, "months", DEFAULT_MONTHS)
        fy = int(months[0][:4])
        conn.execute(insert(client_type).values(client=client, year=fy, ctype=ctype))
        _log(conn, "client_type", f"{client} -> {ctype}")
    return jsonify({"ok": True})


# ------------------------------------------------------------- export
@app.get("/api/export")
def export():
    owner = request.args.get("owner")
    with engine.connect() as conn:
        months, actuals, rows = _load(conn)
        order = _owner_order(conn, rows)
        inv = {k: [{f: r._mapping[f] for f in INV_FIELDS} for r in conn.execute(
            select(invoices).where(invoices.c.kind == k).order_by(invoices.c.id))] for k in ("npf", "expense")}
    if owner:
        rows = [e for e in rows if e["owner"] == owner]
        order = [owner]
    data = build_workbook(rows, months, actuals, invoices_npf=inv["npf"], invoices_exp=inv["expense"], owner_order=order)
    name = f"Performance Tracker{' - ' + owner if owner else ''} {dt.date.today():%Y-%m-%d}.xlsx"
    return send_file(data, as_attachment=True, download_name=name,
                     mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


@app.get("/healthz")
def health():
    return "ok"


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)), debug=False)
