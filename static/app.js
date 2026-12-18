/* Leadership portal - 4 tabs: Forecast Inputs, Invoices - NPF, Forecast, Summary. Viscadia colours only. */
const C = {red: "#C00000", grey: "#595959", teal: "#009999", light: "#A6A6A6", gold: "#DDB24A", blue: "#156082"};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STATUSES = ["Secured", "Probable", "Possible", "For 2027", "On-Hold", "Lost"];
let S = null, tab = "proj", ownerSel = "__all", saving = 0;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const usd = v => { v = Math.round(v || 0); return v === 0 ? "-" : v < 0 ? "-$" + Math.abs(v).toLocaleString("en-US") : "$" + v.toLocaleString("en-US"); };
const pct = v => Math.round((v || 0) * 100) + "%";
const mlabel = (m, fy) => m.startsWith(fy) ? MON[+m.slice(5) - 1] : MON[+m.slice(5) - 1] + "-" + m.slice(2, 4);
const fyOf = () => S.months[0].slice(0, 4);

function toast(msg, err) {
  const t = $("#toast"); t.textContent = msg; t.className = err ? "err" : ""; t.style.display = "block";
  clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = "none", err ? 5000 : 2200);
}
async function api(url, opts) {
  const r = await fetch(url, opts); let j = {};
  try { j = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(j.error || "Request failed");
  return j;
}
const send = (m, url, body) => api(url, {method: m, headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
const ownerLabel = o => S.owner_names[o] ? `${o} - ${S.owner_names[o]}` : o;

async function load() { S = await api("/api/state"); }

// ---------------------------------------------------------------- shell
function setActualsSelect() {
  const sel = $("#actualsSel"), fy = fyOf();
  sel.innerHTML = S.months.filter(m => m.startsWith(fy)).map(m => `<option value="${m}" ${m === S.actuals ? "selected" : ""}>${MON[+m.slice(5) - 1]} ${fy}</option>`).join("");
}
function render() {
  setActualsSelect();
  if (!S.engagements.length && !S.invoice_counts.npf) { showEmpty(); return; }
  ({inputs: renderInputs, invoices: renderInvoices, proj: renderProj, review: renderReview, sob: renderSob})[tab]();
}
function showEmpty() {
  const p = $("#tab-" + tab);
  p.innerHTML = `<div class="empty"><h3 style="color:var(--title)">No data yet</h3><p>Click <b>Upload Excel</b> (top right) and choose your Performance Report workbook.<br>The portal reads the Forecast, Invoices - NPF and Invoices - Expense sheets.</p></div>`;
}
$("#tabs").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  tab = b.dataset.tab;
  document.querySelectorAll("#tabs button").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll(".pane").forEach(x => x.classList.toggle("on", x.id === "tab-" + tab));
  render();
});
$("#actualsSel").addEventListener("change", async e => { await send("PUT", "/api/actuals", {value: e.target.value}); await load(); render(); toast("Actuals month updated"); });
$("#uploadBtn").onclick = () => $("#fileInput").click();
$("#fileInput").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const fd = new FormData(); fd.append("file", f);
  toast("Reading " + f.name + " ...");
  try {
    const r = await api("/api/upload", {method: "POST", body: fd});
    await load(); render();
    toast(`Loaded ${r.rows} engagements, ${r.invoices.npf || 0} NPF invoices, ${r.invoices.expense || 0} expense invoices`);
  } catch (err) { toast(err.message, true); }
  e.target.value = "";
};
$("#exportBtn").onclick = () => { location.href = "/api/export" + (tab === "inputs" && ownerSel !== "__all" ? "?owner=" + encodeURIComponent(ownerSel) : ""); };

// ---------------------------------------------------------------- Tab 1: Forecast Inputs
const MONEY_IN = ["sow", "te_amt", "ptc_amt", "planned"];
function inputCols() {
  return [
    {k: "client", h: "Client Name", id: 1, w: 130, sticky: 1}, {k: "cy", h: "CY", id: 1, w: 40},
    {k: "engagement", h: "Engagement Name", id: 1, w: 230}, {k: "project_type", h: "Project Type", id: 1, w: 110},
    {k: "status", h: "Status", id: 1, w: 80, sel: 1}, {k: "po", h: "PO #", id: 1, w: 100},
    {k: "sow", h: "SOW ($)", in: 1, m: 1, w: 80}, {k: "te_amt", h: "T&E ($)", in: 1, m: 1, w: 70}, {k: "ptc_amt", h: "PTC ($)", in: 1, m: 1, w: 70},
    {k: "pf", h: "PF ($)", d: 1, m: 1, w: 80},
    {k: "alloc", h: `${fyOf()}<br>Alloc %`, in: 1, p: 1, w: 56, g: "g26"}, {k: "planned", h: `${fyOf()}<br>PF`, in: 1, m: 1, w: 80, g: "g26"},
    {k: "alloc_next", h: `${+fyOf() + 1}<br>Alloc %`, d: 1, p: 1, w: 56, g: "g27"}, {k: "planned_next", h: `${+fyOf() + 1}<br>PF`, d: 1, m: 1, w: 80, g: "g27"},
    {k: "act_total", h: "Total", d: 1, m: 1, w: 80, g: "act"}, {k: "act_te", h: "T&E", d: 1, m: 1, w: 70, g: "act"}, {k: "act_pf", h: "PF", d: 1, m: 1, w: 80, g: "act"},
    {k: "remaining", h: `${fyOf()}<br>Remaining`, d: 1, m: 1, w: 80}, {k: "fy_spend", h: `${fyOf()}<br>Total`, d: 1, m: 1, w: 80}, {k: "ny_total", h: `${+fyOf() + 1}<br>Total`, d: 1, m: 1, w: 80},
  ];
}
const SUMMABLE = ["sow", "te_amt", "ptc_amt", "pf", "planned", "planned_next", "act_total", "act_te", "act_pf", "remaining", "fy_spend", "ny_total"];

function renderInputs() {
  const p = $("#tab-inputs"), owners = S.owners;
  const shown = ownerSel === "__all" ? owners : owners.filter(o => o === ownerSel);
  p.innerHTML = `<div class="bar"><h2>Forecast Inputs | Viscadia Monthly Performance Report</h2>
    <label class="lbl">Stakeholder <select id="ownerSel"><option value="__all">All stakeholders</option>${owners.map(o => `<option value="${esc(o)}" ${o === ownerSel ? "selected" : ""}>${esc(ownerLabel(o))}</option>`).join("")}</select></label>
    <button class="btn" id="namesBtn">Edit names</button><span class="sp"></span>
    <span class="note">Gold cells are inputs. White cells are calculated. Actual months come from Invoices - NPF and cannot be typed over.</span></div>
    ${shown.map((o, i) => inputBlock(o, owners.indexOf(o) + 1)).join("")}`;
  $("#ownerSel").onchange = e => { ownerSel = e.target.value; renderInputs(); };
  $("#namesBtn").onclick = openNames;
  p.querySelectorAll(".addrow").forEach(b => b.onclick = async () => {
    try { await send("POST", "/api/engagements", {owner: b.dataset.owner, status: "Possible", cy: fyOf(), client: "New client"}); await load(); renderInputs(); toast("Row added - fill in the gold cells"); } catch (e) { toast(e.message, true); }
  });
  p.onfocusin = onFocusIn; p.onfocusout = onFocusOut;
  p.onchange = onInputChange;
  p.onclick = async e => {
    const x = e.target.closest(".x"); if (!x) return;
    if (!confirm("Delete this engagement row?")) return;
    await send("DELETE", "/api/engagements/" + x.dataset.id); await load(); renderInputs(); toast("Row deleted");
  };
}
function inputBlock(owner, n) {
  const cols = inputCols(), fy = fyOf(), rows = S.engagements.filter(e => e.owner === owner);
  const mcols = S.months.map(m => ({m, h: mlabel(m, fy), nx: !m.startsWith(fy)}));
  const grp = [["", 6], ["", 4], [fy, 2, "g26"], [+fy + 1, 2, "g27"], ["Act", 3], ["", 3], ["", S.months.filter(m => m.startsWith(fy)).length], ["", S.months.length - S.months.filter(m => m.startsWith(fy)).length]];
  const head = `<tr class="grp">${grp.map(([t, s, c]) => `<th colspan="${s}" class="${c || ""}">${t}</th>`).join("")}<th></th></tr>
    <tr>${cols.map(c => `<th class="${c.sticky ? "sticky" : ""}" style="min-width:${c.w}px">${c.h}</th>`).join("")}${mcols.map(c => `<th class="${c.nx ? "m27" : ""}" style="min-width:68px">${c.h}</th>`).join("")}<th></th></tr>`;
  const body = rows.map(e => inputRow(e, cols, mcols)).join("");
  return `<div class="block" data-owner="${esc(owner)}"><h3>${n}) ${esc(ownerLabel(owner))} &nbsp;<button class="btn sm addrow" data-owner="${esc(owner)}">+ Add engagement</button></h3>
   <div class="scroll"><table class="xl"><thead>${head}</thead><tbody>${body}${totalRow(rows, cols, mcols)}</tbody></table></div></div>`;
}
function inputRow(e, cols, mcols) {
  const cells = cols.map(c => {
    const v = e[c.k], st = c.sticky ? " sticky" : "";
    if (c.d) return `<td class="d${v < 0 ? " neg" : ""}" data-d="${c.k}">${c.p ? pct(v) : usd(v)}</td>`;
    if (c.sel) return `<td class="id st-${esc(e.status).replace(/ /g, "")}${st}"><select data-k="status">${[...new Set([...STATUSES, e.status])].map(s => `<option ${s === e.status ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></td>`;
    const cls = c.in ? "inp" : "id";
    const shown = c.m ? usd(v) : c.p ? pct(v) : esc(v);
    return `<td class="${cls}${c.m || c.p ? " num" : ""}${st}"><input class="${c.m || c.p ? "n" : ""}" data-k="${c.k}" data-t="${c.m ? "m" : c.p ? "p" : "s"}" value="${shown}"></td>`;
  }).join("");
  const mc = mcols.map(c => {
    const locked = (e.locked || []).includes(c.m), v = e.months[c.m] || 0;
    return locked ? `<td class="ro" data-d="m:${c.m}" title="Actual - comes from Invoices - NPF">${usd(v)}</td>`
      : `<td class="inp num"><input class="n" data-m="${c.m}" data-t="m" value="${usd(v)}"></td>`;
  }).join("");
  return `<tr data-id="${e.id}">${cells}${mc}<td><button class="x" data-id="${e.id}" title="Delete row">&times;</button></td></tr>`;
}
function totalRow(rows, cols, mcols) {
  const t = {}; SUMMABLE.forEach(k => t[k] = rows.reduce((a, e) => a + (e[k] || 0), 0));
  const cells = cols.map((c, i) => `<td data-t="${c.k}" class="${c.d || c.m ? "num" : ""}">${i === 0 ? "Total" : SUMMABLE.includes(c.k) ? usd(t[c.k]) : ""}</td>`).join("");
  const mc = mcols.map(c => `<td class="num" data-t="m:${c.m}">${usd(rows.reduce((a, e) => a + (e.months[c.m] || 0), 0))}</td>`).join("");
  return `<tr class="tot">${cells}${mc}<td></td></tr>`;
}
function onFocusIn(e) {
  const i = e.target; if (i.tagName !== "INPUT" || !i.dataset.t || i.dataset.t === "s") return;
  const eid = i.closest("tr")?.dataset.id; if (!eid) return;
  const en = S.engagements.find(x => x.id == eid), v = i.dataset.m ? en.months[i.dataset.m] : en[i.dataset.k];
  i.value = i.dataset.t === "p" ? Math.round((v || 0) * 100) : (v || 0); i.select();
}
function onFocusOut(e) {
  const i = e.target; if (i.tagName !== "INPUT" || !i.dataset.t || i.dataset.t === "s") return;
  const eid = i.closest("tr")?.dataset.id; if (!eid) return;
  const en = S.engagements.find(x => x.id == eid);
  setTimeout(() => { const v = i.dataset.m ? en.months[i.dataset.m] : en[i.dataset.k]; i.value = i.dataset.t === "p" ? pct(v) : usd(v); });
}
async function onInputChange(e) {
  const i = e.target, tr = i.closest("tr"); if (!tr || !tr.dataset.id || !(i.dataset.k || i.dataset.m)) return;
  const id = +tr.dataset.id, en = S.engagements.find(x => x.id === id); let v = i.value;
  const patch = {};
  if (i.dataset.t === "m" || i.dataset.t === "p") {
    v = parseFloat(String(v).replace(/[$,%\s]/g, "")); if (isNaN(v)) v = 0;
    if (i.dataset.t === "p") v = v > 1 ? v / 100 : v;
  }
  if (i.dataset.m) patch.months = {[i.dataset.m]: v}; else patch[i.dataset.k] = v;
  try {
    await send("PUT", "/api/engagements/" + id, patch);
    if (i.dataset.m) en.months[i.dataset.m] = v; else en[i.dataset.k] = v;
    const fresh = await api("/api/state"); S = fresh;
    refreshBlockCells(tr.closest(".block"));
    if (i.dataset.k === "status") i.closest("td").className = "id st-" + String(v).replace(/ /g, "");
    toast("Saved");
  } catch (err) { toast(err.message, true); }
}
function refreshBlockCells(block) {
  const owner = block.dataset.owner, rows = S.engagements.filter(e => e.owner === owner), cols = inputCols();
  block.querySelectorAll("tbody tr[data-id]").forEach(tr => {
    const e = S.engagements.find(x => x.id == tr.dataset.id); if (!e) return;
    tr.querySelectorAll("[data-d]").forEach(td => {
      const k = td.dataset.d, v = k.startsWith("m:") ? e.months[k.slice(2)] : e[k], c = cols.find(x => x.k === k);
      td.textContent = c && c.p ? pct(v) : usd(v); td.classList.toggle("neg", v < 0);
    });
  });
  block.querySelectorAll("tr.tot [data-t]").forEach(td => {
    const k = td.dataset.t; if (k.startsWith("m:")) td.textContent = usd(rows.reduce((a, e) => a + (e.months[k.slice(2)] || 0), 0));
    else if (SUMMABLE.includes(k)) td.textContent = usd(rows.reduce((a, e) => a + (e[k] || 0), 0));
  });
}
function openNames() {
  $("#namesBody").innerHTML = S.owners.map(o => `<div class="row"><b>${esc(o)}</b><input data-o="${esc(o)}" value="${esc(S.owner_names[o] || "")}" placeholder="Full name"></div>`).join("");
  $("#namesDlg").showModal();
}
$("#namesSave").onclick = async () => {
  const names = {}; document.querySelectorAll("#namesBody input").forEach(i => { if (i.value.trim()) names[i.dataset.o] = i.value.trim(); });
  await send("PUT", "/api/owner_names", names); await load(); render(); toast("Names saved");
};

// ---------------------------------------------------------------- Tab 2: Invoices - NPF
const inv = {kind: "npf", year: "2026", q: "", page: 1, data: null};
const ICOLS = [
  ["invoice", "Invoice", 80, "s"], ["date", "Date", 108, "d"], ["client", "Client", 160, "s"], ["po", "P.O. Number", 110, "s"],
  ["description", "Description", 260, "s"], ["amount", "Net Professional ($)", 110, "m"], ["terms", "Terms", 70, "s"], ["due_date", "Due Date", 108, "d"],
  ["sp_status", "SP Status", 120, "s"], ["reconciliation", "Reconciliation", 100, "s"], ["flags", "Flags", 90, "s"], ["project_type", "Project Type", 110, "s"],
  ["allocation", "Allocation", 70, "i"], ["month", "Month", 80, "mo"], ["quarter", "Quarter", 56, "r"], ["month_no", "#Month", 56, "r"],
];
async function renderInvoices() {
  const p = $("#tab-invoices");
  const q = new URLSearchParams({kind: inv.kind, year: inv.year, q: inv.q, page: inv.page, per: 200});
  inv.data = await api("/api/invoices?" + q);
  const d = inv.data, pages = Math.max(1, Math.ceil(d.total / d.per));
  const years = ["all", ...d.years.map(String)];
  if (!years.includes(inv.year)) inv.year = "all";
  const hdrAmt = inv.kind === "npf" ? "Net Professional ($)" : "T&E ($)";
  p.innerHTML = `<div class="bar"><h2>${inv.kind === "npf" ? "Invoices - NPF" : "Invoices - Expense"}</h2>
    <label class="lbl">Sheet <select id="ikind"><option value="npf" ${inv.kind === "npf" ? "selected" : ""}>Invoices - NPF</option><option value="expense" ${inv.kind === "expense" ? "selected" : ""}>Invoices - Expense</option></select></label>
    <label class="lbl">Allocation year <select id="iyear">${years.map(y => `<option value="${y}" ${y === inv.year ? "selected" : ""}>${y === "all" ? "All years" : y}</option>`).join("")}</select></label>
    <input id="isearch" placeholder="Search invoice, client, PO..." value="${esc(inv.q)}" style="padding:4px 6px;border:1px solid var(--line);width:210px">
    <button class="btn" id="iadd">+ Add invoice</button><span class="sp"></span>
    <span class="note"><b>${d.total.toLocaleString()}</b> invoices &nbsp;|&nbsp; ${hdrAmt}: <b>${usd(d.amount)}</b></span>
    <span class="pager"><button class="btn sm" id="iprev" ${inv.page <= 1 ? "disabled" : ""}>&lsaquo; Prev</button> Page ${inv.page} of ${pages} <button class="btn sm" id="inext" ${inv.page >= pages ? "disabled" : ""}>Next &rsaquo;</button></span></div>
    <div class="note" style="margin-bottom:6px">Edits here flow straight into the actual months of Forecast Inputs and Forecast (matched on P.O. Number, month and allocation year).</div>
    <div class="scroll"><table class="xl"><thead><tr>${ICOLS.map(c => `<th style="min-width:${c[2]}px">${c[0] === "amount" ? hdrAmt : c[1]}</th>`).join("")}<th></th></tr></thead>
    <tbody>${d.rows.map(r => invRow(r)).join("") || `<tr><td colspan="${ICOLS.length + 1}" style="padding:20px;text-align:center">No invoices match.</td></tr>`}</tbody></table></div>`;
  $("#ikind").onchange = e => { inv.kind = e.target.value; inv.page = 1; inv.year = inv.kind === "npf" ? "2026" : "all"; renderInvoices(); };
  $("#iyear").onchange = e => { inv.year = e.target.value; inv.page = 1; renderInvoices(); };
  let t; $("#isearch").oninput = e => { clearTimeout(t); t = setTimeout(() => { inv.q = e.target.value; inv.page = 1; renderInvoices().then(() => { const s = $("#isearch"); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }); }, 350); };
  $("#iprev").onclick = () => { inv.page--; renderInvoices(); }; $("#inext").onclick = () => { inv.page++; renderInvoices(); };
  $("#iadd").onclick = async () => {
    const today = new Date().toISOString().slice(0, 10);
    try { await send("POST", "/api/invoices", {kind: inv.kind, date: today, allocation: +today.slice(0, 4)}); inv.page = 1; inv.q = ""; inv.year = today.slice(0, 4); await renderInvoices(); toast("Invoice added at the top - fill it in"); } catch (e) { toast(e.message, true); }
  };
  const tb = p.querySelector("tbody");
  tb.onchange = async e => {
    const i = e.target, tr = i.closest("tr"); if (!i.dataset.k) return;
    let v = i.value;
    if (i.dataset.t === "m") v = parseFloat(String(v).replace(/[$,\s]/g, "")) || 0;
    try {
      const row = await send("PUT", "/api/invoices/" + tr.dataset.id, {[i.dataset.k]: v});
      tr.outerHTML = invRow(row); load(); toast("Saved");
    } catch (err) { toast(err.message, true); }
  };
  tb.onclick = async e => {
    const x = e.target.closest(".x"); if (!x || !confirm("Delete this invoice?")) return;
    await send("DELETE", "/api/invoices/" + x.dataset.id); await load(); renderInvoices(); toast("Invoice deleted");
  };
}
function invRow(r) {
  const cells = ICOLS.map(([k, , , t]) => {
    const v = r[k] ?? "";
    if (t === "r") return `<td class="ro" style="text-align:left">${esc(v)}</td>`;
    if (t === "d") return `<td class="gold"><input type="date" data-k="${k}" value="${esc(v)}"></td>`;
    if (t === "m") return `<td class="gold num"><input class="n" data-k="${k}" data-t="m" value="${v === "" ? "" : Number(v).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}"></td>`;
    if (t === "mo") return `<td class="gold"><input data-k="${k}" value="${esc(v)}" placeholder="YYYY-MM"></td>`;
    return `<td class="gold"><input data-k="${k}" value="${esc(v)}"></td>`;
  }).join("");
  return `<tr data-id="${r.id}">${cells}<td><button class="x" data-id="${r.id}" title="Delete invoice">&times;</button></td></tr>`;
}

// ---------------------------------------------------------------- Tab 3: Monthly Projections
const P = {probable: false, possible: false, from: null, to: null, owner: "__all", plan: true, py: false, sel: null, by: "client"};
const PCOL = {actual: C.grey, secured: C.red, probable: C.teal, possible: C.gold};
const kfmt = v => { v = Math.round((v || 0) / 1000); return v === 0 ? "-" : (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US") + "K"; };
const mm = v => "$" + ((v || 0) / 1e6).toFixed(2) + "M";
const mlab = m => MON[+m.slice(5) - 1] + "-" + m.slice(2, 4);
const isAct = m => !!S.actuals && m <= S.actuals;

/* amount of one engagement in one month, split into actual / secured / probable / possible under the current toggles */
function cell(e, m) {
  const v = e.months[m] || 0, o = {actual: 0, secured: 0, probable: 0, possible: 0};
  if (!v) return o;
  if (isAct(m)) o.actual = v;
  else if (e.status === "Secured") o.secured = v;
  else if (e.status === "Probable" && P.probable) o.probable = v;
  else if (e.status === "Possible" && P.possible) o.possible = v;
  return o;
}
function projRows() { return S.engagements.filter(e => P.owner === "__all" || e.owner === P.owner); }
function projSeries(months) {
  const rows = projRows();
  return months.map(m => {
    const t = {m, actual: 0, secured: 0, probable: 0, possible: 0};
    rows.forEach(e => { const c = cell(e, m); t.actual += c.actual; t.secured += c.secured; t.probable += c.probable; t.possible += c.possible; });
    t.total = t.actual + t.secured + t.probable + t.possible;
    return t;
  });
}
function rangeMonths() {
  let a = S.months.indexOf(P.from), b = S.months.indexOf(P.to);
  if (a > b) [a, b] = [b, a];
  return S.months.slice(a, b + 1);
}
function renderProj() {
  const p = $("#tab-proj"), fy = fyOf();
  if (!P.from || !S.months.includes(P.from)) { P.from = S.months[0]; P.to = S.months.filter(m => m.startsWith(fy)).pop(); P.sel = null; }
  const months = rangeMonths();
  if (!P.sel || !months.includes(P.sel)) P.sel = months.find(m => !isAct(m)) || months[months.length - 1];
  const ser = projSeries(months), hasPlan = Object.keys(S.plan || {}).length > 0, allOwners = P.owner === "__all";
  const sumK = k => ser.reduce((a, x) => a + x[k], 0);
  // full-year (CY) numbers do not depend on the date range
  const fyMonths = S.months.filter(m => m.startsWith(fy)), fser = projSeries(fyMonths);
  const fyAct = fser.reduce((a, x) => a + x.actual, 0), fyTot = fser.reduce((a, x) => a + x.total, 0);
  const planTot = fyMonths.reduce((a, m) => a + (S.plan[m] || 0), 0);
  const ytdMonths = fyMonths.filter(isAct);
  const pyYtd = ytdMonths.reduce((a, m) => a + (S.prior_year[(fy - 1) + m.slice(4)] || 0), 0), ytd = fyAct;
  const inc = ["Secured", P.probable && "Probable", P.possible && "Possible"].filter(Boolean).join(" + ");
  const opts = sel => S.months.map(m => `<option value="${m}" ${m === sel ? "selected" : ""}>${mlab(m)}</option>`).join("");
  const kpi = (h, v, sub) => `<td><div class="kh">${h}</div><div class="kv">${v}</div><div class="ks">${sub || "&nbsp;"}</div></td>`;
  const canPlan = hasPlan && allOwners;
  p.innerHTML = `<div class="bar"><h2>Monthly Projections: Actuals and Forecast</h2><span class="sp"></span><span class="note">Actuals through ${mlab(S.actuals)} come from Invoice Data. Months after that are the forecast.</span></div>
  <div class="ctl">
    <div><b>Include in forecast</b>
      <label><input type="checkbox" checked disabled> Secured</label>
      <label><input type="checkbox" id="pProb" ${P.probable ? "checked" : ""}> Probable</label>
      <label><input type="checkbox" id="pPoss" ${P.possible ? "checked" : ""}> Possible</label></div>
    <div><b>Date range</b> <select id="pFrom">${opts(P.from)}</select> to <select id="pTo">${opts(P.to)}</select>
      <button class="btn sm" id="pFy">CY${fy}</button><button class="btn sm" id="pAll">All months</button></div>
    <div><b>Stakeholder</b> <select id="pOwn"><option value="__all">All</option>${S.owners.map(o => `<option value="${esc(o)}" ${o === P.owner ? "selected" : ""}>${esc(ownerLabel(o))}</option>`).join("")}</select></div>
    <div><b>Overlay</b> <label><input type="checkbox" id="pPlan" ${P.plan ? "checked" : ""} ${canPlan ? "" : "disabled"}> CY${fy} Plan</label>
      <label><input type="checkbox" id="pPy" ${P.py ? "checked" : ""}> CY${fy - 1} actuals</label></div>
  </div>
  <table class="kpi"><tr>
    ${kpi("Selected range (" + mlab(months[0]) + " to " + mlab(months[months.length - 1]) + ")", mm(sumK("total")), `Actuals ${mm(sumK("actual"))} | Forecast ${mm(sumK("total") - sumK("actual"))}`)}
    ${kpi(`CY${fy} Latest Estimate`, mm(fyTot), `Actuals + ${inc}`)}
    ${kpi("% of CY" + fy + " Plan", canPlan && planTot ? Math.round(fyTot / planTot * 100) + "%" : "n/a", canPlan ? "Plan " + mm(planTot) : "Plan not loaded")}
    ${kpi("Gap to Plan", canPlan ? mm(Math.max(planTot - fyTot, 0)) : "n/a", canPlan ? (fyTot >= planTot ? "LE is above plan" : "Plan minus LE") : "")}
    ${kpi(`YTD (${mlab(S.actuals)}) vs CY${fy - 1}`, pyYtd ? (ytd / pyYtd - 1 >= 0 ? "+" : "") + Math.round((ytd / pyYtd - 1) * 1000) / 10 + "%" : "n/a", `${mm(ytd)} vs ${mm(pyYtd)}`)}
  </tr></table>
  <div class="chartbox"><h3>Monthly invoiced professional fees ($K)</h3>
    <div class="legend"><span><i style="background:${PCOL.actual}"></i>Actuals</span><span><i style="background:${PCOL.secured}"></i>Secured</span>
      ${P.probable ? `<span><i style="background:${PCOL.probable}"></i>Probable</span>` : ""}${P.possible ? `<span><i style="background:${PCOL.possible}"></i>Possible</span>` : ""}
      ${P.plan && canPlan ? `<span><i class="ln" style="border-color:#000"></i>CY${fy} Plan</span>` : ""}${P.py ? `<span><i class="ln" style="border-color:${C.light}"></i>CY${fy - 1} actuals</span>` : ""}
      <span class="note">Click a bar to see the breakup for that month</span></div>
    ${projChart(ser, canPlan)}</div>
  <div id="pDetail"></div>
  <div class="two"><div id="pBridge"></div><div id="pTable"></div></div>`;
  $("#pProb").onchange = e => { P.probable = e.target.checked; renderProj(); };
  $("#pPoss").onchange = e => { P.possible = e.target.checked; renderProj(); };
  $("#pFrom").onchange = e => { P.from = e.target.value; renderProj(); };
  $("#pTo").onchange = e => { P.to = e.target.value; renderProj(); };
  $("#pFy").onclick = () => { P.from = fyMonths[0]; P.to = fyMonths[fyMonths.length - 1]; renderProj(); };
  $("#pAll").onclick = () => { P.from = S.months[0]; P.to = S.months[S.months.length - 1]; renderProj(); };
  $("#pOwn").onchange = e => { P.owner = e.target.value; renderProj(); };
  $("#pPlan").onchange = e => { P.plan = e.target.checked; renderProj(); };
  $("#pPy").onchange = e => { P.py = e.target.checked; renderProj(); };
  p.querySelectorAll(".hit").forEach(r => r.onclick = () => { P.sel = r.dataset.m; renderProj(); });
  drawDetail(); drawBridge(fser, planTot, canPlan); drawProjTable(ser, canPlan);
}
function projChart(ser, canPlan) {
  const fy = fyOf(), n = ser.length, W = Math.max(900, n * 56 + 100), H = 380, ml = 62, mr = 16, mt = 26, mb = 44, pw = W - ml - mr, ph = H - mt - mb;
  const planV = m => canPlan && P.plan ? (S.plan[m] || null) : null, pyV = m => P.py ? (S.prior_year[(fy - 1) + m.slice(4)] || null) : null;
  const max = Math.max(1, ...ser.map(x => x.total), ...ser.map(x => planV(x.m) || 0), ...ser.map(x => pyV(x.m) || 0));
  const step = niceStep(max / 5), top = Math.ceil(max / step) * step, band = pw / n, bw = Math.min(46, band * 0.66);
  const y = v => mt + ph - ph * v / top;
  let g = "";
  for (let t = 0; t <= top + 1e-6; t += step) g += `<line x1="${ml}" x2="${ml + pw}" y1="${y(t)}" y2="${y(t)}" stroke="#D9D9D9"/><text x="${ml - 8}" y="${y(t) + 4}" font-size="11" fill="#595959" text-anchor="end">${Math.round(t / 1000).toLocaleString()}</text>`;
  const lineTo = f => { const pts = ser.map((x, i) => [ml + band * i + band / 2, f(x.m)]).filter(q => q[1] != null); return pts.length ? pts : null; };
  ser.forEach((x, i) => {
    const cx = ml + band * i + band / 2, sel = x.m === P.sel;
    if (sel) g += `<rect x="${cx - band / 2 + 2}" y="${mt - 8}" width="${band - 4}" height="${ph + 8}" fill="#F2F2F2"/>`;
  });
  ser.forEach((x, i) => {
    const cx = ml + band * i + band / 2; let acc = 0;
    ["actual", "secured", "probable", "possible"].forEach(k => {
      const v = x[k]; if (!v) return;
      const h = ph * v / top;
      g += `<rect x="${cx - bw / 2}" y="${y(acc + v)}" width="${bw}" height="${h}" fill="${PCOL[k]}"><title>${mlab(x.m)} ${k}: ${usd(v)}</title></rect>`;
      acc += v;
    });
    g += `<text x="${cx}" y="${y(x.total) - 5}" font-size="10.5" text-anchor="middle" fill="#000">${x.total ? Math.round(x.total / 1000).toLocaleString() : ""}</text>`;
    g += `<text x="${cx}" y="${mt + ph + 17}" font-size="11" text-anchor="middle" fill="${x.m === P.sel ? C.red : "#595959"}" font-weight="${x.m === P.sel ? 700 : 400}">${mlab(x.m)}</text>`;
    g += `<text x="${cx}" y="${mt + ph + 31}" font-size="9" text-anchor="middle" fill="#7F7F7F">${isAct(x.m) ? "Actual" : "Forecast"}</text>`;
    g += `<rect class="hit" data-m="${x.m}" x="${cx - band / 2}" y="${mt - 8}" width="${band}" height="${ph + 50}" fill="transparent" style="cursor:pointer"><title>${mlab(x.m)} total: ${usd(x.total)}</title></rect>`;
  });
  const drawLine = (pts, col, dash) => { if (pts) g += `<polyline fill="none" stroke="${col}" stroke-width="2" ${dash ? 'stroke-dasharray="5 3"' : ""} points="${pts.map(q => q[0] + "," + y(q[1])).join(" ")}"/>` + pts.map(q => `<circle cx="${q[0]}" cy="${y(q[1])}" r="2.5" fill="${col}"/>`).join(""); };
  drawLine(lineTo(planV), "#000", true); drawLine(lineTo(pyV), C.light, false);
  g += `<line x1="${ml}" x2="${ml + pw}" y1="${mt + ph}" y2="${mt + ph}" stroke="#A6A6A6"/>`;
  return `<div style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" width="${W}" style="max-width:none;min-width:100%" role="img" aria-label="Monthly projections">${g}</svg></div>`;
}
/* month breakup: by client / project / stakeholder / project type / status */
const BY = {client: "Client", project: "Project", owner: "Stakeholder", ptype: "Project type", status: "Status"};
function drawDetail() {
  const m = P.sel, rows = projRows(), box = $("#pDetail"), act = isAct(m);
  const keyOf = e => P.by === "client" ? e.client : P.by === "project" ? (e.engagement || "(no name)") : P.by === "owner" ? ownerLabel(e.owner) : P.by === "ptype" ? (e.project_type || "(blank)") : e.status;
  const g = {};
  rows.forEach(e => {
    const c = cell(e, m), t = c.actual + c.secured + c.probable + c.possible; if (!t) return;
    const k = keyOf(e) + (P.by === "project" ? "\u0001" + e.client + "\u0001" + e.po : "");
    const o = g[k] || (g[k] = {name: keyOf(e), client: e.client, po: e.po, actual: 0, secured: 0, probable: 0, possible: 0, total: 0});
    o.actual += c.actual; o.secured += c.secured; o.probable += c.probable; o.possible += c.possible; o.total += t;
  });
  const list = Object.values(g).sort((a, b) => b.total - a.total), tot = list.reduce((a, x) => a + x.total, 0);
  const cats = act ? ["actual"] : ["secured", ...(P.probable ? ["probable"] : []), ...(P.possible ? ["possible"] : [])];
  const max = Math.max(1, ...list.map(x => x.total));
  const label = {actual: "Actual", secured: "Secured", probable: "Probable", possible: "Possible"};
  box.innerHTML = `<div class="chartbox" style="margin-top:14px"><div class="bar" style="margin-bottom:6px"><h3 style="margin:0">Breakup for ${mlab(m)}: ${usd(tot)} ${act ? "(actual)" : "(forecast)"}</h3>
    <label class="lbl">View by <select id="pBy">${Object.entries(BY).map(([k, v]) => `<option value="${k}" ${k === P.by ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    <span class="sp"></span><span class="note">${list.length} ${BY[P.by].toLowerCase()}${list.length === 1 ? "" : "s"}</span></div>
    <div class="scroll" style="max-height:420px"><table class="xl"><thead><tr><th style="text-align:left;min-width:${P.by === "project" ? 320 : 220}px">${BY[P.by]}</th>${P.by === "project" ? "<th>Client</th><th>PO #</th>" : ""}<th style="min-width:200px">Share of month</th>${cats.map(c => `<th>${label[c]}</th>`).join("")}<th>Total</th><th>% of month</th></tr></thead><tbody>
    ${list.map(x => `<tr><td class="id">${esc(x.name)}</td>${P.by === "project" ? `<td>${esc(x.client)}</td><td>${esc(x.po)}</td>` : ""}
      <td><div class="mini">${cats.map(c => `<span style="width:${x[c] / max * 100}%;background:${PCOL[c]}"></span>`).join("")}</div></td>
      ${cats.map(c => `<td class="num">${usd(x[c])}</td>`).join("")}<td class="num"><b>${usd(x.total)}</b></td><td class="num">${tot ? (x.total / tot * 100).toFixed(1) + "%" : ""}</td></tr>`).join("")}
    <tr class="tot"><td>Total</td>${P.by === "project" ? "<td></td><td></td>" : ""}<td></td>${cats.map(c => `<td class="num">${usd(list.reduce((a, x) => a + x[c], 0))}</td>`).join("")}<td class="num">${usd(tot)}</td><td class="num">100%</td></tr>
    </tbody></table></div></div>`;
  $("#pBy").onchange = e => { P.by = e.target.value; drawDetail(); };
}
/* full-year view like the deck: Plan vs Actuals + Secured + Probable + Possible + Gap */
function drawBridge(fser, planTot, canPlan) {
  const fy = fyOf(), k = ["actual", "secured", "probable", "possible"], v = {};
  k.forEach(x => v[x] = fser.reduce((a, r) => a + r[x], 0));
  const tot = k.reduce((a, x) => a + v[x], 0), gap = canPlan ? Math.max(planTot - tot, 0) : 0;
  const max = Math.max(planTot || 0, tot + gap, 1), W = 420, H = 330, ml = 50, mt = 24, mb = 36, ph = H - mt - mb, y = x => mt + ph - ph * x / (Math.ceil(max / 1e6) * 1e6);
  const top = Math.ceil(max / 1e6) * 1e6; let g = "";
  for (let t = 0; t <= top; t += top / 4) g += `<line x1="${ml}" x2="${W - 10}" y1="${y(t)}" y2="${y(t)}" stroke="#D9D9D9"/><text x="${ml - 6}" y="${y(t) + 4}" font-size="10.5" text-anchor="end" fill="#595959">${(t / 1e6).toFixed(1)}</text>`;
  const bar = (cx, parts, lab) => { let acc = 0; parts.forEach(([val, col, ttl, dash]) => { if (!val) return; const h = ph * val / top; g += `<rect x="${cx - 40}" y="${y(acc + val)}" width="80" height="${h}" fill="${dash ? "#fff" : col}" ${dash ? `stroke="${C.red}" stroke-dasharray="4 3"` : ""}><title>${ttl}: ${usd(val)}</title></rect>`; if (h > 16) g += `<text x="${cx}" y="${y(acc + val) + h / 2 + 4}" font-size="10.5" text-anchor="middle" fill="${dash ? C.red : "#fff"}">${(val / 1e6).toFixed(2)}</text>`; acc += val; }); g += `<text x="${cx}" y="${y(acc) - 5}" font-size="11" font-weight="700" text-anchor="middle">${(acc / 1e6).toFixed(2)}</text><text x="${cx}" y="${H - 14}" font-size="11" text-anchor="middle" fill="#595959">${lab}</text>`; };
  if (canPlan) bar(ml + 90, [[planTot, C.light, "Plan"]], `CY${fy} Plan`);
  bar(ml + (canPlan ? 230 : 120), [[v.actual, PCOL.actual, "Actuals"], [v.secured, PCOL.secured, "Secured"], [v.probable, PCOL.probable, "Probable"], [v.possible, PCOL.possible, "Possible"], [gap, "", "Gap to plan", 1]], `CY${fy} Pipeline`);
  $("#pBridge").innerHTML = `<div class="chartbox" style="margin-top:14px"><h3>CY${fy} full year vs plan ($MM)</h3><div class="note">Actuals + selected statuses${canPlan ? "; dashed = gap to plan" : "; plan shown only for all stakeholders"}. Not affected by the date range.</div><svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px">${g}</svg></div>`;
}
function drawProjTable(ser, canPlan) {
  const fy = fyOf(); let cum = 0, cumP = 0;
  const body = ser.map(x => { cum += x.total; const pl = canPlan ? (S.plan[x.m] || 0) : 0; cumP += pl;
    return `<tr class="${x.m === P.sel ? "selrow" : ""}"><td class="id">${mlab(x.m)}</td><td class="num">${usd(x.actual)}</td><td class="num">${usd(x.secured)}</td><td class="num">${P.probable ? usd(x.probable) : "n/i"}</td><td class="num">${P.possible ? usd(x.possible) : "n/i"}</td><td class="num"><b>${usd(x.total)}</b></td><td class="num">${usd(cum)}</td><td class="num">${canPlan && S.plan[x.m] ? usd(pl) : "-"}</td></tr>`; }).join("");
  const T = k => ser.reduce((a, x) => a + x[k], 0);
  $("#pTable").innerHTML = `<div class="chartbox" style="margin-top:14px"><h3>Numbers behind the chart</h3><div class="note">n/i = not included (tick the box above)</div><div class="scroll free" style="margin-top:6px"><table class="xl"><thead><tr><th style="text-align:left">Month</th><th>Actual</th><th>Secured</th><th>Probable</th><th>Possible</th><th>Total</th><th>Cumulative</th><th>Plan</th></tr></thead><tbody>${body}
  <tr class="tot"><td>Total</td><td class="num">${usd(T("actual"))}</td><td class="num">${usd(T("secured"))}</td><td class="num">${P.probable ? usd(T("probable")) : "n/i"}</td><td class="num">${P.possible ? usd(T("possible")) : "n/i"}</td><td class="num">${usd(T("total"))}</td><td></td><td class="num">${canPlan ? usd(ser.reduce((a, x) => a + (S.plan[x.m] || 0), 0)) : "-"}</td></tr></tbody></table></div></div>`;
}

// ---------------------------------------------------------------- Tab 4: Project Review (table, project level)
const RV = {onlyRange: true, q: "", mode: "range", month: null, act: true, inact: true};
const RV_STAT = [["Secured", true], ["Probable", "probable"], ["Possible", "possible"]];
function reviewMonthsInit() {
  const fy = fyOf();
  if (!P.from || !S.months.includes(P.from)) { P.from = S.months[0]; P.to = S.months.filter(m => m.startsWith(fy)).pop(); P.sel = null; }
  if (!RV.month || !S.months.includes(RV.month)) RV.month = S.actuals && S.months.includes(S.actuals) ? S.actuals : S.months[0];
}
/* active = the project still has an expected (forecast) invoice after the actuals month; inactive = nothing expected */
function isActiveProject(e) { return S.months.some(m => !isAct(m) && (e.months[m] || 0) > 0.5); }
function reviewMonths() { return RV.mode === "month" ? [RV.month] : rangeMonths(); }
function reviewData(months) {
  const q = RV.q.trim().toLowerCase(), groups = [];
  RV_STAT.forEach(([st, flag]) => {
    if (flag !== true && !P[flag]) return;
    let rows = S.engagements.filter(e => e.status === st && (P.owner === "__all" || e.owner === P.owner));
    if (q) rows = rows.filter(e => (e.client + " " + e.engagement + " " + e.po).toLowerCase().includes(q));
    rows = rows.filter(e => S.months.some(m => (e.months[m] || 0) > 0.5)).filter(e => !RV.onlyRange || months.some(m => Math.abs(e.months[m] || 0) > 0.5));
    const all = rows.map(e => ({e, active: isActiveProject(e)}));
    const nAct = all.filter(x => x.active).length, nIn = all.length - nAct;
    const shown = all.filter(x => x.active ? RV.act : RV.inact)
      .sort((a, b) => (a.e.client || "").localeCompare(b.e.client || "") || (a.e.engagement || "").localeCompare(b.e.engagement || ""));
    groups.push({st, rows: shown, nAct, nIn});
  });
  return groups;
}
function renderReview() {
  reviewMonthsInit();
  const p = $("#tab-review"), fy = fyOf(), months = reviewMonths(), groups = reviewData(months);
  const opts = (sel) => S.months.map(m => `<option value="${m}" ${m === sel ? "selected" : ""}>${mlab(m)}</option>`).join("");
  const nextM = S.months.find(m => !isAct(m));
  const sums = rows => {
    const o = {sow: 0, pf: 0, act_total: 0, act_pf: 0, m: {}}; months.forEach(m => o.m[m] = 0);
    rows.forEach(e => { o.sow += e.sow || 0; o.pf += e.pf || 0; o.act_total += e.act_total || 0; o.act_pf += e.act_pf || 0; months.forEach(m => o.m[m] += e.months[m] || 0); });
    return o;
  };
  const NC = 9 + months.length, num = v => `<td class="num">${usd(v)}</td>`;
  const totRow = (label, rows) => { const s = sums(rows); return `<tr class="tot"><td class="s1 sub-bg"></td><td class="s2 sub-bg">${label}</td><td></td><td></td><td></td>${num(s.sow)}${num(s.pf)}${num(s.act_total)}${num(s.act_pf)}${months.map(m => num(s.m[m])).join("")}</tr>`; };
  const projRow = ({e, active}) => `<tr><td class="id s1">${esc(e.cy)}</td><td class="id s2">${esc(e.client)}</td><td>${esc(e.engagement)}</td><td>${esc(e.po)}</td><td class="${active ? "tag-act" : "tag-in"}">${active ? "Active" : "Inactive"}</td>${num(e.sow)}${num(e.pf)}${num(e.act_total)}${num(e.act_pf)}${months.map(m => `<td class="num ${isAct(m) ? "" : "fm"}">${usd(e.months[m])}</td>`).join("")}</tr>`;
  let body = "", all = [];
  const counts = [];
  groups.forEach(g => {
    const rows = g.rows.map(x => x.e); all = all.concat(rows);
    counts.push(`<b>${g.st}</b>: ${g.nAct} active, ${g.nIn} inactive`);
    body += `<tr class="stband st-${g.st}"><td colspan="${NC}"><b>${g.st}</b> &nbsp; ${rows.length} projects shown</td></tr>`;
    body += g.rows.map(projRow).join("") || `<tr><td colspan="${NC}" class="note" style="padding:4px 10px">No projects</td></tr>`;
    if (rows.length) body += totRow(`${g.st} total`, rows);
  });
  body += totRow("Grand total", all);
  const single = RV.mode === "month";
  p.innerHTML = `<div class="bar"><h2>Project Review</h2><span class="sp"></span><span class="note">One row per project. Actuals through ${mlab(S.actuals)}; shaded months are forecast. On-Hold, Lost and For 2027 projects are not shown.</span></div>
  <div class="ctl">
    <div><b>Include in forecast</b><label><input type="checkbox" checked disabled> Secured</label>
      <label><input type="checkbox" id="rProb" ${P.probable ? "checked" : ""}> Probable</label><label><input type="checkbox" id="rPoss" ${P.possible ? "checked" : ""}> Possible</label></div>
    <div><b>Show</b><label><input type="checkbox" id="rAct" ${RV.act ? "checked" : ""}> Active</label><label><input type="checkbox" id="rIn" ${RV.inact ? "checked" : ""}> Inactive</label></div>
    <div><b>View</b><label><input type="radio" name="rMode" value="range" ${single ? "" : "checked"}> Date range</label><label><input type="radio" name="rMode" value="month" ${single ? "checked" : ""}> Single month</label>
      ${single ? `<button class="btn sm" id="rPrev">&lsaquo;</button><select id="rMonth">${opts(RV.month)}</select><button class="btn sm" id="rNext">&rsaquo;</button>`
               : `<select id="rFrom">${opts(P.from)}</select> to <select id="rTo">${opts(P.to)}</select><button class="btn sm" id="rFy">CY${fy}</button><button class="btn sm" id="rAll">All months</button>`}</div>
    <div><b>Stakeholder</b> <select id="rOwn"><option value="__all">All</option>${S.owners.map(o => `<option value="${esc(o)}" ${o === P.owner ? "selected" : ""}>${esc(ownerLabel(o))}</option>`).join("")}</select></div>
    <div><input id="rQ" placeholder="Search client, project, PO..." value="${esc(RV.q)}" style="padding:4px 6px;border:1px solid var(--line);width:200px">
      <label><input type="checkbox" id="rOnly" ${RV.onlyRange ? "checked" : ""}> Only projects with amounts in ${single ? "the month" : "the range"}</label>
      <button class="btn sm" id="rCsv">Download CSV</button></div>
  </div>
  <div class="note" style="margin-bottom:8px">${counts.join(" &nbsp;|&nbsp; ")} &nbsp;|&nbsp; <b>Active</b> = has an expected invoice in ${nextM ? mlab(nextM) : "a later month"} or later. <b>Inactive</b> = nothing expected after ${mlab(S.actuals)}.</div>
  <div class="scroll"><table class="xl review"><thead><tr><th class="s1" style="min-width:46px">CY</th><th class="s2" style="min-width:150px">Client</th><th style="min-width:260px">Project</th><th style="min-width:110px">PO #</th><th style="min-width:64px">Active / Inactive</th><th>SOW ($)</th><th>PF ($)</th><th>Total Actual ($)</th><th>YTD Invoiced PF ($)</th>
   ${months.map(m => `<th class="${m.startsWith(fy) ? "" : "m27"}" style="min-width:70px">${mlab(m)}<br><span style="font-weight:400;font-size:9px">${isAct(m) ? "Actual" : "Forecast"}</span></th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
  $("#rProb").onchange = e => { P.probable = e.target.checked; renderReview(); };
  $("#rPoss").onchange = e => { P.possible = e.target.checked; renderReview(); };
  $("#rAct").onchange = e => { RV.act = e.target.checked; renderReview(); };
  $("#rIn").onchange = e => { RV.inact = e.target.checked; renderReview(); };
  p.querySelectorAll('input[name="rMode"]').forEach(r => r.onchange = e => { RV.mode = e.target.value; renderReview(); });
  if (single) {
    $("#rMonth").onchange = e => { RV.month = e.target.value; renderReview(); };
    const step = d => { const i = S.months.indexOf(RV.month) + d; if (i >= 0 && i < S.months.length) { RV.month = S.months[i]; renderReview(); } };
    $("#rPrev").onclick = () => step(-1); $("#rNext").onclick = () => step(1);
  } else {
    $("#rFrom").onchange = e => { P.from = e.target.value; renderReview(); };
    $("#rTo").onchange = e => { P.to = e.target.value; renderReview(); };
    $("#rFy").onclick = () => { const f = S.months.filter(m => m.startsWith(fy)); P.from = f[0]; P.to = f[f.length - 1]; renderReview(); };
    $("#rAll").onclick = () => { P.from = S.months[0]; P.to = S.months[S.months.length - 1]; renderReview(); };
  }
  $("#rOwn").onchange = e => { P.owner = e.target.value; renderReview(); };
  $("#rOnly").onchange = e => { RV.onlyRange = e.target.checked; renderReview(); };
  let t; $("#rQ").oninput = e => { clearTimeout(t); t = setTimeout(() => { RV.q = e.target.value; renderReview(); const s = $("#rQ"); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 350); };
  $("#rCsv").onclick = () => {
    const lines = [["Status", "Active / Inactive", "CY", "Client", "Project", "PO #", "SOW", "PF", "Total Actual", "YTD Invoiced PF", ...months.map(mlab)]];
    groups.forEach(g => g.rows.forEach(({e, active}) => lines.push([g.st, active ? "Active" : "Inactive", e.cy, e.client, e.engagement, e.po, Math.round(e.sow || 0), Math.round(e.pf || 0), Math.round(e.act_total || 0), Math.round(e.act_pf || 0), ...months.map(m => Math.round(e.months[m] || 0))])));
    const csv = lines.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], {type: "text/csv"})); a.download = "Project Review.csv"; a.click();
  };
}

// ---------------------------------------------------------------- Tab 5: Source of Business
const SB = {view: "bucket", year: null, data: null};
const BCOL = {"Cycle Support": C.red, "Models": C.grey, "MR": C.teal, "Platforms": C.gold, "BD&L": C.blue, "Not yet allocated": "#D9D9D9"};
const TCOL = {"Top 50": C.red, "Spec Pharma": C.grey, "Emerging": C.teal, "Not mapped": "#D9D9D9"};
async function renderSob() {
  const p = $("#tab-sob"), fy = fyOf();
  SB.data = await api(`/api/sob?probable=${P.probable ? 1 : 0}&possible=${P.possible ? 1 : 0}`);
  const d = SB.data;
  if (!SB.year || !d.cy_years.includes(+SB.year)) SB.year = d.fy;
  const inc = ["Secured", P.probable && "Probable", P.possible && "Possible"].filter(Boolean).join(" + ");
  const noData = !d.years.length;
  p.innerHTML = `<div class="bar"><h2>Source of Business ${d.cy_years[0] === 2022 ? "2023" : d.years[0]}-${fy}</h2><span class="sp"></span>
    <span class="note">Professional fees before discounts, excluding T&E and pass-through. ${fy} = actuals through ${mlab(S.actuals)} + ${inc}.</span></div>
    <div class="ctl"><div><b>Include in ${fy}</b><label><input type="checkbox" checked disabled> Secured</label>
      <label><input type="checkbox" id="sProb" ${P.probable ? "checked" : ""}> Probable</label><label><input type="checkbox" id="sPoss" ${P.possible ? "checked" : ""}> Possible</label></div>
      <div class="pills"><button data-v="bucket" class="${SB.view === "bucket" ? "on" : ""}">4a. Type of engagement</button><button data-v="ctype" class="${SB.view === "ctype" ? "on" : ""}">4b. Top 50 / Spec Pharma / Emerging</button><button data-v="newcont" class="${SB.view === "newcont" ? "on" : ""}">4c. New vs continuing clients</button></div></div>
    ${noData ? `<div class="empty">No Source of Business data yet. Upload the workbook that contains the "SOB PO Map" and "Client Summary" sheets.</div>` : `<div id="sobBody"></div>`}`;
  $("#sProb").onchange = e => { P.probable = e.target.checked; renderSob(); };
  $("#sPoss").onchange = e => { P.possible = e.target.checked; renderSob(); };
  p.querySelectorAll(".pills button").forEach(b => b.onclick = () => { SB.view = b.dataset.v; renderSob(); });
  if (noData) return;
  ({bucket: () => sobCategory(d.buckets, d.by_bucket, BCOL, "bucket"), ctype: () => sobCategory(d.types, d.by_type, TCOL, "ctype"), newcont: sobNewCont})[SB.view]();
}
/* stacked bars by year; cfg: {labels, series:[{name,color,values}], totalLabels} ; click a year */
function stackedYears(cfg) {
  const n = cfg.labels.length, W = 760, H = 380, ml = 54, mr = 12, mt = 26, mb = 46, pw = W - ml - mr, ph = H - mt - mb;
  const tot = cfg.labels.map((_, i) => cfg.series.reduce((a, s) => a + (s.values[i] || 0), 0)), max = Math.max(1, ...tot);
  const step = niceStep(max / 5), top = Math.ceil(max / step) * step, band = pw / n, bw = Math.min(90, band * 0.6), y = v => mt + ph - ph * v / top;
  let g = "";
  for (let t = 0; t <= top + 1e-6; t += step) g += `<line x1="${ml}" x2="${ml + pw}" y1="${y(t)}" y2="${y(t)}" stroke="#D9D9D9"/><text x="${ml - 8}" y="${y(t) + 4}" font-size="11" fill="#595959" text-anchor="end">${(t / 1e6).toFixed(1)}</text>`;
  cfg.labels.forEach((lab, i) => {
    const cx = ml + band * i + band / 2, sel = String(cfg.keys[i]) === String(SB.year); let acc = 0;
    if (sel) g += `<rect x="${cx - band / 2 + 3}" y="${mt - 10}" width="${band - 6}" height="${ph + 10}" fill="#F2F2F2"/>`;
    cfg.series.forEach(s => {
      const v = s.values[i] || 0; if (v <= 0) return; const h = ph * v / top;
      g += `<rect x="${cx - bw / 2}" y="${y(acc + v)}" width="${bw}" height="${h}" fill="${s.color}"><title>${esc(lab)} - ${esc(s.name)}: ${usd(v)} (${(v / tot[i] * 100).toFixed(0)}%)</title></rect>`;
      if (h > 17) g += `<text x="${cx}" y="${y(acc + v) + h / 2 + 4}" font-size="10.5" text-anchor="middle" fill="${s.color === "#D9D9D9" || s.color === C.gold ? "#000" : "#fff"}">${(v / 1e6).toFixed(2)}</text>`;
      acc += v;
    });
    g += `<text x="${cx}" y="${y(acc) - 6}" font-size="12" font-weight="700" text-anchor="middle">$${(acc / 1e6).toFixed(2)}M</text>`;
    g += `<text x="${cx}" y="${mt + ph + 18}" font-size="11.5" text-anchor="middle" fill="${sel ? C.red : "#595959"}" font-weight="${sel ? 700 : 400}">${esc(lab)}</text>`;
    g += `<rect class="yhit" data-y="${cfg.keys[i]}" x="${cx - band / 2}" y="${mt - 10}" width="${band}" height="${ph + 50}" fill="transparent" style="cursor:pointer"/>`;
  });
  g += `<line x1="${ml}" x2="${ml + pw}" y1="${mt + ph}" y2="${mt + ph}" stroke="#A6A6A6"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px">${g}</svg>`;
}
const ylab = (y, d) => y === d.fy ? `${y} (${P.probable || P.possible ? "LE" : "Secured"})` : String(y);
function sobCategory(cats, byYear, COL, mode) {
  const d = SB.data, years = d.years, body = $("#sobBody"), fy = d.fy;
  const series = cats.map(c => ({name: c, color: COL[c], values: years.map(y => (byYear[y] || {})[c] || 0)})).filter(s => s.values.some(v => v > 0.5));
  const tot = years.map((y, i) => series.reduce((a, s) => a + s.values[i], 0));
  const title = mode === "bucket" ? "Professional fees by type of engagement ($MM)" : "Professional fees by customer type ($MM)";
  // call-outs for the latest year
  let call = "";
  const li = years.length - 1;
  if (mode === "bucket") {
    const prev = years[li - 1];
    call = series.slice().sort((a, b) => b.values[li] - a.values[li]).filter(s => s.values[li] > 0).map(s => `<li><b>${esc(s.name)}</b>: ${mm(s.values[li])} (${(s.values[li] / tot[li] * 100).toFixed(0)}%)${prev ? `, ${s.values[li - 1] ? "from " + mm(s.values[li - 1]) : "new vs " + prev}` : ""}</li>`).join("");
  } else {
    call = cats.filter(t => (d.type_clients[fy] || {})[t]?.length).map(t => `<li><b>${t}</b>: ${mm((d.by_type[fy] || {})[t])} - ${d.type_clients[fy][t].slice(0, 6).map(([c, v]) => `${esc(c)} ${mm(v)}`).join(", ")}</li>`).join("");
  }
  const mix = `<table class="xl" style="margin-top:8px"><thead><tr><th style="text-align:left">${mode === "bucket" ? "Bucket" : "Customer type"}</th>${years.map(y => `<th>${ylab(y, d)}</th>`).join("")}${years.map(y => `<th>${y} %</th>`).join("")}</tr></thead><tbody>
    ${series.map(s => `<tr><td class="id"><i style="display:inline-block;width:9px;height:9px;background:${s.color};margin-right:6px"></i>${esc(s.name)}</td>${s.values.map(v => `<td class="num">${v > 0.5 ? kfmt(v) : "-"}</td>`).join("")}${s.values.map((v, i) => `<td class="num">${v > 0.5 && tot[i] ? (v / tot[i] * 100).toFixed(0) + "%" : "-"}</td>`).join("")}</tr>`).join("")}
    <tr class="tot"><td>Total ($K)</td>${tot.map(v => `<td class="num">${kfmt(v)}</td>`).join("")}${tot.map(() => `<td class="num">100%</td>`).join("")}</tr></tbody></table>`;
  body.innerHTML = `<div class="two2"><div class="chartbox"><h3>${title}</h3><div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}<span class="note">Click a year for the engagement list</span></div>
      ${stackedYears({labels: years.map(y => ylab(y, d)), keys: years, series})}</div>
    <div class="chartbox"><h3>${fy} call-outs</h3><ul class="call">${call}</ul>${mix}</div></div>
    <div id="sobDetail"></div>${mode === "bucket" ? unmappedPanel(d) : unknownTypePanel(d)}`;
  wireSob(); sobDetail(mode);
}
function sobDetail(mode) {
  const d = SB.data, y = +SB.year, rows = d.detail.filter(r => r.year === y).sort((a, b) => b.total - a.total);
  const cats = mode === "bucket" ? d.buckets : null;
  const tot = rows.reduce((a, r) => a + r.total, 0);
  $("#sobDetail").innerHTML = `<div class="chartbox" style="margin-top:14px"><h3>Engagement to SOB mapping: ${ylab(y, d)} (${rows.length} POs, ${usd(tot)})</h3>
   <div class="scroll" style="max-height:380px"><table class="xl"><thead><tr><th style="text-align:left;min-width:150px">Client</th><th style="min-width:280px">Engagement</th><th>PO #</th><th>Customer type</th><th>SOB bucket</th><th>Total ($)</th></tr></thead><tbody>
   ${rows.map(r => `<tr><td class="id">${esc(r.client)}</td><td>${esc(r.engagement)}</td><td>${esc(r.po)}</td><td>${esc(r.ctype)}</td><td>${Object.keys(r.buckets).map(b => esc(b) + (Object.keys(r.buckets).length > 1 ? " " + Math.round(r.buckets[b] / r.total * 100) + "%" : "")).join(" / ")}</td><td class="num">${usd(r.total)}</td></tr>`).join("")}
   <tr class="tot"><td>Total</td><td></td><td></td><td></td><td></td><td class="num">${usd(tot)}</td></tr></tbody></table></div></div>`;
}
function wireSob() {
  const p = $("#tab-sob");
  p.querySelectorAll(".yhit").forEach(r => r.onclick = () => { SB.year = r.dataset.y; renderSob(); });
  p.querySelectorAll(".mapbtn").forEach(b => b.onclick = async () => {
    const sel = b.parentElement.querySelector("select").value; if (!sel) return toast("Choose a value first", true);
    try {
      if (b.dataset.kind === "po") await send("PUT", "/api/sob/po", {key: b.dataset.key, bucket: sel, client: b.dataset.client, engagement: b.dataset.eng});
      else await send("PUT", "/api/sob/client_type", {client: b.dataset.client, ctype: sel});
      toast("Mapping saved"); renderSob();
    } catch (e) { toast(e.message, true); }
  });
}
function unmappedPanel(d) {
  if (!d.unmapped.length) return `<div class="note" style="margin-top:12px">Every ${d.fy} engagement is mapped to a bucket.</div>`;
  return `<div class="chartbox" style="margin-top:14px"><h3>${d.unmapped.length} engagements in ${d.fy} are not yet allocated to a bucket (${usd(d.unmapped.reduce((a, u) => a + u.amount, 0))})</h3><div class="note">Pick a bucket and click Map. Splits across buckets can be set in the workbook's SOB PO Map sheet.</div>
   <table class="xl" style="margin-top:6px"><thead><tr><th style="text-align:left">Client</th><th>Engagement</th><th>PO #</th><th>Amount</th><th>Bucket</th></tr></thead><tbody>${d.unmapped.map(u => `<tr><td class="id">${esc(u.client)}</td><td>${esc(u.engagement)}</td><td>${esc(u.po)}</td><td class="num">${usd(u.amount)}</td>
   <td><select>${["", ...["Cycle Support", "Models", "MR", "Platforms", "BD&L"]].map(b => `<option>${b}</option>`).join("")}</select> <button class="btn sm mapbtn" data-kind="po" data-key="${esc(u.key)}" data-client="${esc(u.client)}" data-eng="${esc(u.engagement)}">Map</button></td></tr>`).join("")}</tbody></table></div>`;
}
function unknownTypePanel(d) {
  if (!d.unknown_type.length) return "";
  return `<div class="chartbox" style="margin-top:14px"><h3>Clients without a customer type (${usd(d.unknown_type.reduce((a, u) => a + u[1], 0))})</h3><div class="note">Choose the type as of 1 Jan ${d.fy}.</div>
   <table class="xl" style="margin-top:6px"><thead><tr><th style="text-align:left">Client</th><th>${d.fy} fees</th><th>Customer type</th></tr></thead><tbody>${d.unknown_type.map(([c, v]) => `<tr><td class="id">${esc(c)}</td><td class="num">${usd(v)}</td><td><select>${["", "Top 50", "Spec Pharma", "Emerging"].map(b => `<option>${b}</option>`).join("")}</select> <button class="btn sm mapbtn" data-kind="ct" data-client="${esc(c)}">Set</button></td></tr>`).join("")}</tbody></table></div>`;
}
function sobNewCont() {
  const d = SB.data, ys = d.cy_years, R = d.retention, fy = d.fy, body = $("#sobBody");
  const series = [{name: "Continuing clients", color: C.grey, values: ys.map(y => R[y].cont_fees)}, {name: "New clients", color: C.red, values: ys.map(y => R[y].new_fees)}];
  const y = +SB.year, r = R[y], pc = x => Math.round(x * 100) + "%";
  const row = (lab, f) => `<tr><td class="id">${lab}</td>${ys.map(yy => `<td class="num">${f(R[yy])}</td>`).join("")}</tr>`;
  body.innerHTML = `<div class="two2"><div class="chartbox"><h3>Professional fees: continuing vs new clients ($MM)</h3><div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join("")}<span class="note">Click a year to list its clients</span></div>
     ${stackedYears({labels: ys.map(yy => ylab(yy, d)), keys: ys, series})}</div>
    <div class="chartbox"><h3>Clients by year</h3><table class="xl" style="margin-top:6px"><thead><tr><th style="text-align:left">&nbsp;</th>${ys.map(yy => `<th>${ylab(yy, d)}</th>`).join("")}</tr></thead><tbody>
      ${row("Continuing clients (#)", x => x.continuing.length)}${row("New clients (#)", x => x.new.length)}${row("Total clients (#)", x => x.continuing.length + x.new.length)}${row("Discontinued clients (#)", x => x.discontinued.length)}
      ${row("Continuing share of fees", x => pc(x.cont_fees / ((x.cont_fees + x.new_fees) || 1)))}${row("New share of fees", x => pc(x.new_fees / ((x.cont_fees + x.new_fees) || 1)))}
      ${row("Client retention rate", x => x.prior ? pc(x.retained / x.prior) + ` (${x.retained} of ${x.prior})` : "-")}</tbody></table>
      <div class="note" style="margin-top:8px">New = first year with fees. Continuing = billed in an earlier year. Discontinued = billed last year, not this year (Seagen after the Pfizer acquisition is not counted).</div></div></div>
    <div class="chartbox" style="margin-top:14px"><h3>${ylab(y, d)} clients</h3><div class="three">
      <div><b>New (${r.new.length})</b><ul class="call">${r.new.map(c => `<li>${esc(c)}</li>`).join("") || "<li>None</li>"}</ul></div>
      <div><b>Continuing (${r.continuing.length})</b><ul class="call">${r.continuing.map(c => `<li>${esc(c)}</li>`).join("") || "<li>None</li>"}</ul></div>
      <div><b>Discontinued vs prior year (${r.discontinued.length})</b><ul class="call">${r.discontinued.map(c => `<li>${esc(c)}</li>`).join("") || "<li>None</li>"}</ul></div></div></div>`;
  wireSob();
}

function chartHtml(cfg) {
  const {labels, series, stacked, horizontal} = cfg, n = labels.length;
  const totals = labels.map((_, i) => stacked ? series.reduce((a, s) => a + s.values[i], 0) : Math.max(...series.map(s => s.values[i])));
  const max = Math.max(1, ...totals), step = niceStep(max / 5), top = Math.ceil(max / step) * step;
  const W = 900, H = horizontal ? Math.max(300, n * 34 + 60) : 400, ml = horizontal ? 190 : 70, mr = 20, mt = 16, mb = horizontal ? 30 : 60;
  const pw = W - ml - mr, ph = H - mt - mb, k = series.length;
  const short = v => v >= 1e6 ? "$" + (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "K" : "$" + Math.round(v);
  let g = "";
  for (let t = 0; t <= top + 1e-6; t += step) {
    if (horizontal) { const x = ml + pw * t / top; g += `<line x1="${x}" x2="${x}" y1="${mt}" y2="${mt + ph}" stroke="#D9D9D9"/><text x="${x}" y="${mt + ph + 16}" font-size="11" fill="#595959" text-anchor="middle">${short(t)}</text>`; }
    else { const y = mt + ph - ph * t / top; g += `<line x1="${ml}" x2="${ml + pw}" y1="${y}" y2="${y}" stroke="#D9D9D9"/><text x="${ml - 8}" y="${y + 4}" font-size="11" fill="#595959" text-anchor="end">${short(t)}</text>`; }
  }
  const band = (horizontal ? ph : pw) / n, bw = Math.min(46, band * 0.7 / (stacked ? 1 : k));
  labels.forEach((lab, i) => {
    const c = (horizontal ? mt : ml) + band * i + band / 2;
    let off = stacked ? 0 : -(bw * k) / 2, acc = 0;
    series.forEach((s, j) => {
      const v = s.values[i]; if (!v) { if (!stacked) off += bw; return; }
      const len = (horizontal ? pw : ph) * v / top;
      if (horizontal) g += `<rect x="${ml}" y="${c - bw / 2 + (stacked ? 0 : off + bw * 0.5 * 0)}" width="${len}" height="${bw}" fill="${s.color}"><title>${esc(lab)} - ${esc(s.name)}: ${usd(v)}</title></rect>`;
      else {
        const x = c - (stacked ? bw / 2 : (bw * k) / 2) + (stacked ? 0 : off + 0), y = mt + ph - len - (stacked ? (ph * acc / top) : 0);
        g += `<rect x="${stacked ? c - bw / 2 : c + off}" y="${y}" width="${bw}" height="${len}" fill="${s.color}"><title>${esc(lab)} - ${esc(s.name)}: ${usd(v)}</title></rect>`;
        if (!stacked && k === 1 && n <= 16) g += `<text x="${c}" y="${y - 4}" font-size="10.5" fill="#000" text-anchor="middle">${short(v)}</text>`;
      }
      if (stacked) acc += v; else off += bw;
    });
    if (horizontal) g += `<text x="${ml - 8}" y="${c + 4}" font-size="11.5" text-anchor="end" fill="#000">${esc(lab.length > 28 ? lab.slice(0, 27) + "..." : lab)}</text><text x="${ml + (pw * totals[i] / top) + 6}" y="${c + 4}" font-size="10.5">${short(totals[i])}</text>`;
    else g += `<text x="${c}" y="${mt + ph + 16}" font-size="11" fill="#595959" text-anchor="middle" ${n > 12 && lab.length > 5 ? `transform="rotate(-35 ${c} ${mt + ph + 16})"` : ""}>${esc(lab.length > 14 ? lab.slice(0, 13) + "." : lab)}</text>`;
  });
  g += horizontal ? `<line x1="${ml}" x2="${ml}" y1="${mt}" y2="${mt + ph}" stroke="#A6A6A6"/>` : `<line x1="${ml}" x2="${ml + pw}" y1="${mt + ph}" y2="${mt + ph}" stroke="#A6A6A6"/>`;
  const legend = series.length > 1 ? `<div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
  const table = `<details style="margin-top:12px"><summary class="note" style="cursor:pointer">Show data</summary><div class="scroll free"><table class="xl" style="margin-top:6px"><thead><tr><th style="text-align:left">&nbsp;</th>${series.map(s => `<th>${esc(s.name)}</th>`).join("")}</tr></thead><tbody>${labels.map((l, i) => `<tr><td class="id">${esc(l)}</td>${series.map(s => `<td class="num">${usd(s.values[i])}</td>`).join("")}</tr>`).join("")}<tr class="tot"><td>Total</td>${series.map(s => `<td class="num">${usd(s.values.reduce((a, b) => a + b, 0))}</td>`).join("")}</tr></tbody></table></div></details>`;
  return `<div class="chartbox"><h3>${esc(cfg.title)}</h3><div class="note">${esc(cfg.sub || "")}</div>${legend}<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(cfg.title)}">${g}</svg>${table}</div>`;
}
function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }

(async () => { try { await load(); } catch (e) { toast(e.message, true); return; } render(); })();
