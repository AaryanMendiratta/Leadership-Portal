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
  if (r.status === 401) { location.reload(); throw new Error("Session expired. Please sign in again."); }
  if (!r.ok) throw new Error(j.error || "Request failed");
  return j;
}
const send = (m, url, body) => api(url, {method: m, headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
const ownerLabel = o => S.owner_names[o] ? `${o} - ${S.owner_names[o]}` : o;

/* invoice numbers for the breakup tables: taken from the state, or read from Invoice Data when the backend does not send them */
async function ensureInv() {
  if (S.inv_lite && S.inv_lite.length) return;
  try {
    const fy = +fyOf(), inv = [], exp = [];
    for (const kind of ["npf", "expense"]) {
      const r = await api(`/api/invoices?kind=${kind}&year=${fy}&per=1000`);
      (r.rows || []).forEach(x => {
        const o = {n: x.invoice, po: (x.po || x.po_mapped || "").trim(), a: x.amount || 0, d: x.date || "", c: x.client || ""};
        if (kind === "npf" && x.month_no) inv.push({...o, ym: `${x.allocation}-${String(x.month_no).padStart(2, "0")}`});
        else if (kind === "expense" && /^\d{4}-\d{2}$/.test(x.month || "")) exp.push({...o, ym: x.month});
      });
    }
    S.inv_lite = inv; if (!(S.exp_lite && S.exp_lite.length)) S.exp_lite = exp;
  } catch (e) { S.inv_lite = S.inv_lite || []; }
}
async function load() { S = await api("/api/state"); await ensureInv(); buildIdx(); applyRole(); }
let _roleObs;
function applyRole() {
  const v = S.role === "viewer"; document.body.classList.toggle("viewer", v);
  const wrap = $("#authWrap"); wrap.hidden = !S.auth;
  if (S.auth) {
    const nm = S.user ? esc(S.user) : (v ? "Viewer" : "Admin");
    $("#authMenu").innerHTML = `<div class="who"><b>${nm}</b><br><span>${v ? "View-only access" : "Admin access"}</span></div>
      ${v ? '<button id="adminLoginBtn">Admin login</button>' : ""}<button id="logoutBtn">Log out</button>`;
    $("#logoutBtn").onclick = async () => { await fetch("/api/logout", {method: "POST"}); location.reload(); };
    const ab = $("#adminLoginBtn"); if (ab) ab.onclick = () => { $("#authMenu").hidden = true; $("#lerr").textContent = ""; $("#lu").value = ""; $("#lp").value = ""; $("#loginDlg").showModal(); $("#lu").focus(); };
  }
  if (!v) { const t = $("#roleTag"); if (t) t.remove(); return; }
  $("#actualsSel").disabled = true;
  if (!$("#roleTag")) $(".tools").insertAdjacentHTML("afterbegin", '<span id="roleTag" class="roletag">View-only access</span>');
  const lock = () => {
    document.querySelectorAll("#tab-inputs input, #tab-inputs textarea, #tab-inputs select:not(#ownerSel), #tab-invoices tbody input, #tab-invoices tbody select, #tab-sob .mapbtn, #tab-sob table select").forEach(e => { if (!e.disabled) e.disabled = true; });
  };
  lock(); if (!_roleObs) { _roleObs = new MutationObserver(lock); _roleObs.observe(document.querySelector("main"), {childList: true, subtree: true}); }
}
$("#authBtn").onclick = e => { e.stopPropagation(); const m = $("#authMenu"); m.hidden = !m.hidden; };
document.addEventListener("click", e => { const m = $("#authMenu"); if (m && !m.hidden && !e.target.closest("#authWrap")) m.hidden = true; });
$("#lcancel").onclick = () => $("#loginDlg").close();
$("#loginForm").onsubmit = async e => {
  e.preventDefault(); $("#lerr").textContent = ""; $("#lgo").disabled = true;
  try { const r = await fetch("/api/login", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({username: $("#lu").value, password: $("#lp").value})}); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Could not sign in"); location.reload(); }
  catch (x) { $("#lerr").textContent = x.message; $("#lgo").disabled = false; }
};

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
    const fresh = await api("/api/state"); S = fresh; await ensureInv(); buildIdx();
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

// ---------------------------------------------------------------- Tab: Monthly Projections
const P = {probable: false, possible: false, from: null, to: null, client: "__all", project: "__all", fees: "pf", plan: true, py: false, sel: null, by: "client"};
const PCOL = {actual: "#636569", secured: C.teal, probable: "#7FD0CB", possible: C.gold};   // colours of slide 6
const kfmt = v => { v = Math.round((v || 0) / 1000); return v === 0 ? "-" : (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US") + "K"; };
const mm = v => "$" + ((v || 0) / 1e6).toFixed(2) + "M";
const mlab = m => MON[+m.slice(5) - 1] + "-" + m.slice(2, 4);
const isAct = m => !!S.actuals && m <= S.actuals;
const backendWarn = () => S.hist_months === undefined ? `<div class="warn"><b>Backend not updated.</b> 2025 data, client names and invoice numbers need the new <code>app.py</code>. Copy <code>app.py</code> from the latest zip into the project root (next to the <code>static</code> folder), then git add, commit and push, and wait for Vercel to show Ready.</div>` : "";
const allMonths = () => [...(S.hist_months || []), ...S.months];
const allRows = () => [...(S.history || []), ...S.engagements];
const feeNote = () => P.fees === "total" ? "Total fees = professional fees + T&E / pass-through (actual months: expense invoices; forecast months: remaining T&E + pass-through budget from Forecast Inputs, spread in line with professional fees)" : "Professional fees only (staff time; excludes T&E and pass-through)";
/* forecast-month uplift for total fees: remaining T&E + pass-through budget / forecast professional fees of the project */
function teRatio(e) {
  if (e._tr !== undefined) return e._tr;
  const budget = (e.te_amt || 0) + (e.ptc_amt || 0), left = Math.max(0, budget - (e.hist ? 0 : (S.expAll[e.po] || 0)));
  const pf = S.months.reduce((a, m) => a + (!isAct(m) ? (e.months[m] || 0) : 0), 0);
  return e._tr = pf > 0 ? left / pf : 0;
}

/* indexes used by the breakup tables: expenses and invoices by PO and month */
function buildIdx() {
  [...(S.engagements || []), ...(S.history || [])].forEach(e => { e.cname = e.cname || e.client || "(no client)"; });
  (S.engagements || []).forEach(e => delete e._tr);
  S.expIdx = {}; S.invIdx = {}; S.expAll = {};
  (S.exp_lite || []).forEach(x => { (S.expIdx[x.po] = S.expIdx[x.po] || {})[x.ym] = (S.expIdx[x.po][x.ym] || 0) + x.a; S.expAll[x.po] = (S.expAll[x.po] || 0) + x.a; });
  (S.inv_lite || []).forEach(x => { (S.invIdx[x.po] = S.invIdx[x.po] || {})[x.ym] = [...((S.invIdx[x.po] || {})[x.ym] || []), x]; });
}
/* amount of one project in one month, split into actual / secured / probable / possible under the current toggles */
function cell(e, m) {
  let v = e.months[m] || 0; const o = {actual: 0, secured: 0, probable: 0, possible: 0};
  if (P.fees === "total") v = isAct(m) ? v + ((S.expIdx[e.po] || {})[m] || 0) : v * (1 + teRatio(e));
  if (!v) return o;
  if (isAct(m)) o.actual = v;
  else if (e.status === "Secured") o.secured = v;
  else if (e.status === "Probable" && P.probable) o.probable = v;
  else if (e.status === "Possible" && P.possible) o.possible = v;
  return o;
}
const cellTot = (e, m) => { const c = cell(e, m); return c.actual + c.secured + c.probable + c.possible; };
function projRows() { return allRows().filter(e => (P.client === "__all" || e.cname === P.client) && (P.project === "__all" || String(e.id) === P.project)); }
const clientList = () => [...new Set(allRows().map(e => e.cname))].sort((a, b) => a.localeCompare(b));
const projectsOf = c => allRows().filter(e => e.cname === c && (e.hist || ["Secured", "Probable", "Possible"].includes(e.status)) && allMonths().some(m => (e.months[m] || 0) > 0.5)).sort((a, b) => (a.engagement || "").localeCompare(b.engagement || ""));
function projSeries(months, rows) {
  rows = rows || projRows();
  return months.map(m => {
    const t = {m, actual: 0, secured: 0, probable: 0, possible: 0};
    rows.forEach(e => { const c = cell(e, m); t.actual += c.actual; t.secured += c.secured; t.probable += c.probable; t.possible += c.possible; });
    t.total = t.actual + t.secured + t.probable + t.possible;
    return t;
  });
}
function rangeMonths() {
  const am = allMonths(); let a = am.indexOf(P.from), b = am.indexOf(P.to);
  if (a < 0) a = 0; if (b < 0) b = am.length - 1; if (a > b) [a, b] = [b, a];
  return am.slice(a, b + 1);
}
function initRange() {
  const am = allMonths(), fy = fyOf();
  if (!P.from || !am.includes(P.from) || !P.to || !am.includes(P.to)) { const f = S.months.filter(m => m.startsWith(fy)); P.from = f[0]; P.to = f[f.length - 1]; P.sel = null; }
}
/* shared control widgets (used by Monthly Projections and Project Review) */
function yearBtns() {
  const fy = +fyOf(), ny = S.months.filter(m => m.startsWith(String(fy + 1))), hy = (S.hist_months || []).length;
  return `${hy ? `<button class="btn sm" data-yr="${fy - 1}">CY${fy - 1}</button>` : ""}<button class="btn sm" data-yr="${fy}">CY${fy}</button>${ny.length ? `<button class="btn sm" data-yr="${fy + 1}">CY${fy + 1} (to ${mlab(ny[ny.length - 1])})</button>` : ""}`;
}
function wireYearBtns(root, rerender) {
  root.querySelectorAll("[data-yr]").forEach(b => b.onclick = () => {
    const ms = allMonths().filter(m => m.startsWith(b.dataset.yr)); if (!ms.length) return;
    P.from = ms[0]; P.to = ms[ms.length - 1]; P.sel = null; rerender();
  });
}
function filterControls(pre) {
  const opts = sel => allMonths().map(m => `<option value="${m}" ${m === sel ? "selected" : ""}>${mlab(m)}</option>`).join("");
  const cl = clientList(), pj = P.client === "__all" ? [] : projectsOf(P.client);
  const chips = `<div class="chips"><div><span class="chl">Client</span><button class="chip ${P.client === "__all" ? "on" : ""}" data-cl="__all">All clients</button>${cl.map(c => `<button class="chip ${c === P.client ? "on" : ""}" data-cl="${esc(c)}">${esc(c)}</button>`).join("")}</div>
    ${P.client === "__all" ? "" : `<div><span class="chl">Project</span><button class="chip ${P.project === "__all" ? "on" : ""}" data-pj="__all">All projects</button>${pj.map(e => `<button class="chip ${String(e.id) === P.project ? "on" : ""}" data-pj="${esc(e.id)}" title="${esc(e.engagement || "")}">${esc((e.engagement || "(no name)").slice(0, 46))}${e.po ? " &middot; " + esc(e.po.slice(0, 14)) : ""}</button>`).join("")}</div>`}</div>`;
  return {
    chips: "",
    include: `<div><b>Include in forecast</b><label><input type="checkbox" checked disabled> Secured</label>
      <label><input type="checkbox" id="${pre}Prob" ${P.probable ? "checked" : ""}> Probable</label><label><input type="checkbox" id="${pre}Poss" ${P.possible ? "checked" : ""}> Possible</label></div>`,
    fees: `<div title="${esc(feeNote())}"><b>Fees</b><label><input type="radio" name="${pre}Fees" value="pf" ${P.fees === "pf" ? "checked" : ""}> Professional fees</label><label><input type="radio" name="${pre}Fees" value="total" ${P.fees === "total" ? "checked" : ""}> Total fees</label></div>`,
    range: `<div><b>Date range</b> <select id="${pre}From">${opts(P.from)}</select> to <select id="${pre}To">${opts(P.to)}</select>${yearBtns()}</div>`,
    client: `<div><b>Client</b> <select id="${pre}Cl"><option value="__all">All clients</option>${cl.map(c => `<option value="${esc(c)}" ${c === P.client ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <select id="${pre}Pj" ${P.client === "__all" ? "disabled" : ""}><option value="__all">All projects</option>${pj.map(e => `<option value="${esc(e.id)}" ${String(e.id) === P.project ? "selected" : ""}>${esc((e.engagement || "(no name)").slice(0, 60))}${e.po ? " (" + esc(e.po.slice(0, 14)) + ")" : ""}</option>`).join("")}</select></div>`,
  };
}
function wireFilters(pre, rerender) {
  $("#" + pre + "Prob").onchange = e => { P.probable = e.target.checked; rerender(); };
  $("#" + pre + "Poss").onchange = e => { P.possible = e.target.checked; rerender(); };
  document.querySelectorAll(`input[name=${pre}Fees]`).forEach(r => r.onchange = e => { P.fees = e.target.value; rerender(); });
  $("#" + pre + "From").onchange = e => { P.from = e.target.value; rerender(); };
  $("#" + pre + "To").onchange = e => { P.to = e.target.value; rerender(); };
  $("#" + pre + "Cl").onchange = e => { P.client = e.target.value; P.project = "__all"; rerender(); };
  $("#" + pre + "Pj").onchange = e => { P.project = e.target.value; rerender(); };
  const root = $("#" + pre + "Cl").closest(".pane");
  root.querySelectorAll(".chip[data-cl]").forEach(b => b.onclick = () => { P.client = b.dataset.cl; P.project = "__all"; rerender(); });
  root.querySelectorAll(".chip[data-pj]").forEach(b => b.onclick = () => { P.project = b.dataset.pj; rerender(); });
}

function renderProj() {
  const p = $("#tab-proj"), fy = fyOf(), fyN = +fy;
  initRange();
  const months = rangeMonths();
  if (!P.sel || !months.includes(P.sel)) P.sel = months.find(m => !isAct(m)) || months[months.length - 1];
  const rows = projRows(), ser = projSeries(months, rows), allClients = P.client === "__all";
  const hasPlan = Object.keys(S.plan || {}).length > 0, canPlan = hasPlan && allClients && P.project === "__all";
  const sumK = k => ser.reduce((a, x) => a + x[k], 0);
  const fyMonths = S.months.filter(m => m.startsWith(fy)), fser = projSeries(fyMonths, rows);
  const ytdMonths = fyMonths.filter(isAct), lastAct = ytdMonths[ytdMonths.length - 1] || S.actuals;
  const ytd = fser.filter(x => isAct(x.m)).reduce((a, x) => a + x.actual, 0);
  const savedFees = P.fees; P.fees = "pf";
  const pfRange = projSeries(months, rows).reduce((a, x) => a + x.total, 0), pfLe = projSeries(fyMonths, rows).reduce((a, x) => a + x.total, 0);                       // year-on-year and plan comparisons are always professional fees (2025 T&E is not in the workbook)
  const pyFull = projSeries(fyMonths.map(m => (fyN - 1) + m.slice(4)), rows).reduce((a, x) => a + x.actual, 0);
  const ytdPF = projSeries(ytdMonths, rows).reduce((a, x) => a + x.actual, 0);
  const pyMonths = ytdMonths.map(m => (fyN - 1) + m.slice(4)), pyYtd = projSeries(pyMonths, rows).reduce((a, x) => a + x.actual, 0);
  P.fees = savedFees;
  const planYtd = ytdMonths.reduce((a, m) => a + (S.plan[m] || 0), 0), planFy = fyMonths.reduce((a, m) => a + (S.plan[m] || 0), 0);
  const le = fser.reduce((a, x) => a + x.total, 0), fcst = le - ytd;
  const inc = ["Secured", P.probable && "Probable", P.possible && "Possible"].filter(Boolean).join(" + ");
  const fc = fyMonths.filter(m => !isAct(m)), fcLab = fc.length ? (fc.length === 1 ? mlab(fc[0]) : mlab(fc[0]) + " to " + mlab(fc[fc.length - 1])) : "none";
  const ytdLab = ytdMonths.length ? `${MON[0]}-${MON[+lastAct.slice(5) - 1]} ${fy}` : "n/a";
  const f = filterControls("p");
  const kpi = (h, v, lines) => `<div class="k"><div class="kh">${h}</div><div class="kv">${v}</div>${lines.map(l => `<div class="ks">${l}</div>`).join("")}</div>`;
  const pctOf = (a, b) => b ? Math.round(a / b * 100) + "%" : "n/a";
  const chg = (a, b) => b ? (a / b - 1 >= 0 ? "+" : "") + (Math.round((a / b - 1) * 1000) / 10) + "%" : "n/a";
  p.innerHTML = `<div class="bar"><h2>Monthly Projections: Actuals and Forecast</h2></div>
  <div class="ctl">${f.include}${f.fees}${f.range}${f.client}
    <div><b>Overlay</b> <label><input type="checkbox" id="pPlan" ${P.plan ? "checked" : ""} ${canPlan ? "" : "disabled"}> CY${fy} Plan</label><label><input type="checkbox" id="pPy" ${P.py ? "checked" : ""}> CY${fyN - 1} actuals</label></div></div>
  ${backendWarn()}${f.chips}<div class="mpgrid">
    <div class="chartbox slcard"><h3>Monthly ${P.fees === "total" ? "Total" : "Professional"} Fees: Actuals + LE ($K)</h3>
      <div class="legend"><span><i style="background:${PCOL.actual}"></i>Actuals</span><span><i style="background:${PCOL.secured}"></i>Secured</span>
        ${P.probable ? `<span><i style="background:${PCOL.probable}"></i>Probable</span>` : ""}${P.possible ? `<span><i style="background:${PCOL.possible}"></i>Possible</span>` : ""}
        ${P.plan && canPlan ? `<span><i class="ln" style="border-color:#000"></i>CY${fy} Plan</span>` : ""}${P.py ? `<span><i class="ln" style="border-color:${C.light}"></i>CY${fyN - 1} actuals</span>` : ""}
        <span class="note">Click a bar for the breakup</span></div>${projChart(ser, canPlan)}</div>
    <div class="sumpanel"><h3>Summary</h3>
      ${kpi(`Selected range`, mm(sumK("total")), [`${mlab(months[0])} to ${mlab(months[months.length - 1])}`, `Actuals ${mm(sumK("actual"))} + Forecast ${mm(sumK("total") - sumK("actual"))}`, P.fees === "total" ? `Professional fees ${mm(pfRange)} + T&E / pass-through ${mm(sumK("total") - pfRange)}` : `Professional fees only (switch to Total fees to add T&E)`])}
      ${kpi(`YTD ${fy} invoiced`, mm(ytd), [`${ytdLab}, actuals only`, `vs YTD ${fyN - 1}: ${chg(ytdPF, pyYtd)} (${mm(pyYtd)})${P.fees === "total" ? " - professional fees basis" : ""}`, canPlan ? `vs YTD ${fy} plan: ${pctOf(ytdPF, planYtd)} of ${mm(planYtd)}` : `YTD plan shown for all clients only`])}
      ${kpi(`CY${fy} LE as % of CY${fyN - 1}`, pyFull ? pctOf(pfLe, pyFull) : "n/a", [`CY${fy} LE ${mm(pfLe)} / CY${fyN - 1} actuals ${mm(pyFull)}`, pyFull ? `Change vs CY${fyN - 1}: ${chg(pfLe, pyFull)}` : `No CY${fyN - 1} data for this selection`, `LE = YTD actuals + forecast (${inc}); professional fees`])}
      ${kpi(`CY${fy} LE as % of plan`, canPlan ? pctOf(pfLe, planFy) : "n/a", [canPlan ? `CY${fy} Latest Estimate (professional fees) ${mm(pfLe)} / full-year plan ${mm(planFy)}` : `Plan shown for all clients only`])}
    </div></div>
  <div id="pDetail"></div><div id="pOutlook"></div>`;
  wireFilters("p", renderProj);
  $("#pPlan").onchange = e => { P.plan = e.target.checked; renderProj(); };
  $("#pPy").onchange = e => { P.py = e.target.checked; renderProj(); };
  wireYearBtns(p, renderProj);
  runFit();
  drawDetail(rows); drawOutlook(rows, canPlan);
}
/* charts are drawn at the real pixel width of their card (no scrolling, no tiny text) and redrawn on resize */
const FITS = {}; let FID = 0;
function fitDiv(fn) { const id = "f" + (++FID); FITS[id] = fn; return `<div class="fit" data-fid="${id}"></div>`; }
function runFit() {
  document.querySelectorAll(".fit").forEach(el => { const fn = FITS[el.dataset.fid]; if (!fn || !el.offsetParent) return; const w = Math.floor(el.clientWidth); if (w > 100) el.innerHTML = fn(w); });
  Object.keys(FITS).forEach(k => { if (!document.querySelector(`.fit[data-fid="${k}"]`)) delete FITS[k]; });
}
let _rt; window.addEventListener("resize", () => { clearTimeout(_rt); _rt = setTimeout(runFit, 120); });
document.addEventListener("click", e => {
  const h = e.target.closest && e.target.closest(".hit"); if (h && h.dataset.m) { P.sel = h.dataset.m; renderProj(); return; }
  const y = e.target.closest && e.target.closest(".yhit"); if (y) { SB.year = y.dataset.y; SB.client = "__all"; SB.project = "__all"; drawSob(); }
});
const axisK = v => v >= 1e6 ? (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + "M" : Math.round(v / 1e3).toLocaleString() + "K";
function projChart(ser, canPlan) { return fitDiv(w => projSvg(ser, canPlan, w)); }
function projSvg(ser, canPlan, W) {
  const fy = fyOf(), n = ser.length, H = Math.round(Math.min(480, Math.max(360, W * 0.36))), ml = 62, mr = 16, mt = 28, mb = n > 18 ? 52 : 40, pw = W - ml - mr, ph = H - mt - mb;
  const planV = m => canPlan && P.plan ? (S.plan[m] || null) : null, pyV = m => P.py ? (S.prior_year[(fy - 1) + m.slice(4)] || null) : null;
  const max = Math.max(1, ...ser.map(x => x.total), ...ser.map(x => planV(x.m) || 0), ...ser.map(x => pyV(x.m) || 0));
  const step = niceStep(max / 4), top = Math.ceil(max / step) * step, band = pw / n, bw = Math.min(84, band * 0.7), y = v => mt + ph - ph * v / top;
  let g = "";
  for (let t = 0; t <= top + 1e-6; t += step) g += `<line x1="${ml}" x2="${ml + pw}" y1="${y(t)}" y2="${y(t)}" stroke="#E6E6E6"/><text x="${ml - 8}" y="${y(t) + 4}" font-size="11.5" fill="#595959" text-anchor="end">${axisK(t)}</text>`;
  g += `<text transform="translate(14 ${mt + ph / 2}) rotate(-90)" font-size="11.5" fill="#595959" text-anchor="middle">Invoiced ($)</text>`;
  ser.forEach((x, i) => { if (x.m === P.sel) g += `<rect x="${ml + band * i + 2}" y="${mt - 8}" width="${band - 4}" height="${ph + 8}" fill="#F2F2F2"/>`; });
  let lbl = "";
  const rot = band < 50;
  ser.forEach((x, i) => {
    const cx = ml + band * i + band / 2; let acc = 0;
    ["actual", "secured", "probable", "possible"].forEach(k => { const v = x[k]; if (!v) return; g += `<rect x="${cx - bw / 2}" y="${y(acc + v)}" width="${bw}" height="${ph * v / top}" fill="${PCOL[k]}"><title>${mlab(x.m)} ${k}: ${usd(v)}</title></rect>`; acc += v; });
    if (x.total) lbl += `<text x="${cx}" class="hl" y="${y(x.total) - 6}" font-size="12" font-weight="700" fill="#333" text-anchor="middle">${Math.round(x.total / 1000).toLocaleString()}</text>`;
    g += `<text x="${cx}" y="${mt + ph + 18}" font-size="11.5" text-anchor="${rot ? "end" : "middle"}" ${rot ? `transform="rotate(-40 ${cx} ${mt + ph + 18})"` : ""} fill="${x.m === P.sel ? C.red : "#595959"}" font-weight="${x.m === P.sel ? 700 : 400}">${mlab(x.m)}</text>`;
    g += `<rect class="hit" data-m="${x.m}" x="${cx - band / 2}" y="${mt - 8}" width="${band}" height="${ph + 40}" fill="transparent" style="cursor:pointer"><title>${mlab(x.m)} total: ${usd(x.total)}</title></rect>`;
  });
  const line = (f, col, dash) => { const pts = ser.map((x, i) => [ml + band * i + band / 2, f(x.m)]).filter(q => q[1] != null); if (pts.length) g += `<polyline fill="none" stroke="${col}" stroke-width="2.2" ${dash ? 'stroke-dasharray="5 3"' : ""} points="${pts.map(q => q[0] + "," + y(q[1])).join(" ")}"/>` + pts.map(q => `<circle cx="${q[0]}" cy="${y(q[1])}" r="3" fill="${col}"/>`).join(""); };
  line(planV, "#000", true); line(pyV, C.light, false); g += lbl;
  g += `<line x1="${ml}" x2="${ml + pw}" y1="${mt + ph}" y2="${mt + ph}" stroke="#7F7F7F"/><line x1="${ml}" x2="${ml}" y1="${mt}" y2="${mt + ph}" stroke="#7F7F7F"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block" role="img" aria-label="Monthly projections">${g}</svg>`;
}
/* breakup of the selected month: by client / project / invoice / status */
const BY = {client: "Client", project: "Project", invoice: "Invoice", status: "Status"};
function invoicesOf(rows, m) {
  const out = [];
  rows.forEach(e => {
    ((S.invIdx[e.po] || {})[m] || []).forEach(x => out.push({...x, kind: "PF", e}));
    if (P.fees === "total") (S.exp_lite || []).filter(x => x.po === e.po && x.ym === m).forEach(x => out.push({...x, kind: "T&E", e}));
  });
  return out;
}
const invList = arr => { const ns = [...new Set(arr.map(x => x.n).filter(Boolean))]; return ns.length ? `<span title="${esc(ns.join(", "))}">${esc(ns.slice(0, 4).join(", "))}${ns.length > 4 ? ` +${ns.length - 4} more` : ""}</span>` : "-"; };
function drawDetail(rowsIn) {
  const m = P.sel, rows = rowsIn || projRows(), box = $("#pDetail"), act = isAct(m);
  const label = {actual: "Actual", secured: "Secured", probable: "Probable", possible: "Possible"};
  const cats = act ? ["actual"] : ["secured", ...(P.probable ? ["probable"] : []), ...(P.possible ? ["possible"] : [])];
  let head = "", body = "", tot = 0, count = 0;
  if (P.by === "invoice") {
    const list = act ? invoicesOf(rows, m).sort((a, b) => b.a - a.a) : [];
    tot = list.reduce((a, x) => a + x.a, 0); count = list.length;
    head = `<th style="text-align:left">Invoice #</th><th>Date</th><th>Client</th><th style="min-width:260px">Project</th><th>PO #</th><th>Type</th><th>Amount</th><th>% of month</th>`;
    body = list.map(x => `<tr><td class="id"><b>${esc(x.n)}</b></td><td>${esc(x.d)}</td><td>${esc(x.e.cname)}</td><td>${esc(x.e.engagement)}</td><td>${esc(x.e.po)}</td><td>${x.kind}</td><td class="num">${usd(x.a)}</td><td class="num">${tot ? (x.a / tot * 100).toFixed(1) + "%" : ""}</td></tr>`).join("")
      || `<tr><td colspan="8" class="note" style="padding:8px">${act ? "No invoices in this month." : "Forecast month: nothing has been invoiced yet."}</td></tr>`;
    body += list.length ? `<tr class="tot"><td>Total</td><td></td><td></td><td></td><td></td><td></td><td class="num">${usd(tot)}</td><td class="num">100%</td></tr>` : "";
  } else {
    const keyOf = e => P.by === "client" ? e.cname : P.by === "project" ? (e.engagement || "(no name)") + "\u0001" + e.po : e.status;
    const g = {};
    rows.forEach(e => {
      const c = cell(e, m), t = c.actual + c.secured + c.probable + c.possible; if (!t) return;
      const o = g[keyOf(e)] || (g[keyOf(e)] = {name: P.by === "project" ? (e.engagement || "(no name)") : P.by === "client" ? e.cname : e.status, client: e.cname, po: e.po, rows: [], actual: 0, secured: 0, probable: 0, possible: 0, total: 0});
      o.rows.push(e); o.actual += c.actual; o.secured += c.secured; o.probable += c.probable; o.possible += c.possible; o.total += t;
    });
    const list = Object.values(g).sort((a, b) => b.total - a.total); tot = list.reduce((a, x) => a + x.total, 0); count = list.length;
    head = `<th style="text-align:left;min-width:${P.by === "project" ? 300 : 200}px">${BY[P.by]}</th>${P.by === "project" ? "<th>Client</th><th>PO #</th>" : ""}<th style="min-width:130px">Invoice #</th>${cats.map(c => `<th>${label[c]}</th>`).join("")}<th>Total</th><th>% of month</th>`;
    body = list.map(x => `<tr><td class="id">${esc(x.name)}</td>${P.by === "project" ? `<td>${esc(x.client)}</td><td>${esc(x.po)}</td>` : ""}<td>${act ? invList(invoicesOf(x.rows, m)) : "-"}</td>
      ${cats.map(c => `<td class="num">${usd(x[c])}</td>`).join("")}<td class="num"><b>${usd(x.total)}</b></td><td class="num">${tot ? (x.total / tot * 100).toFixed(1) + "%" : ""}</td></tr>`).join("");
    body += `<tr class="tot"><td>Total</td>${P.by === "project" ? "<td></td><td></td>" : ""}<td></td>${cats.map(c => `<td class="num">${usd(list.reduce((a, x) => a + x[c], 0))}</td>`).join("")}<td class="num">${usd(tot)}</td><td class="num">100%</td></tr>`;
  }
  box.innerHTML = `<div class="chartbox" style="margin-top:12px"><div class="bar" style="margin-bottom:6px"><h3 style="margin:0">Breakup for ${mlab(m)}: ${usd(tot)} ${act ? "(actual)" : "(forecast)"}</h3>
    <label class="lbl">View by <select id="pBy">${Object.entries(BY).map(([k, v]) => `<option value="${k}" ${k === P.by ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    <span class="sp"></span><span class="note">${count} ${BY[P.by].toLowerCase()}${count === 1 ? "" : "s"}</span></div>
    <div class="scroll" style="max-height:380px"><table class="xl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`;
  $("#pBy").onchange = e => { P.by = e.target.value; drawDetail(rows); };
}
/* quarterly outlook, styled like slide 6 of the deck: quarters on the left, full year on the right */
function drawOutlook(rows, canPlan) {
  const fy = fyOf(), fyN = +fy, hasPY = (S.hist_months || []).length > 0, k = ["actual", "secured", "probable", "possible"];
  const qm = q => S.months.filter(m => m.startsWith(fy) && Math.floor((+m.slice(5) - 1) / 3) === q);
  const Q = [0, 1, 2, 3].map(q => { const s = projSeries(qm(q), rows), o = {q: "Q" + (q + 1), actual: 0, secured: 0, probable: 0, possible: 0};
    s.forEach(x => k.forEach(c => o[c] += x[c]));
    o.total = k.reduce((a, c) => a + o[c], 0);
    o.plan = canPlan ? qm(q).reduce((a, m) => a + (S.plan[m] || 0), 0) : null;
    o.py = hasPY ? projSeries(qm(q).map(m => (fyN - 1) + m.slice(4)), rows).reduce((a, x) => a + x.actual, 0) : null; return o; });
  const FY = {actual: 0, secured: 0, probable: 0, possible: 0}; Q.forEach(o => k.forEach(c => FY[c] += o[c]));
  const fyTot = k.reduce((a, c) => a + FY[c], 0), planFy = canPlan ? Q.reduce((a, o) => a + o.plan, 0) : null, pyFy = hasPY ? Q.reduce((a, o) => a + o.py, 0) : null;
  const show = {actual: true, secured: true, probable: P.probable, possible: P.possible};
  const inkOn = c => c === "probable" || c === "possible" ? "#1a1a1a" : "#fff";
  const box = (x, y, t, anchor) => `<rect x="${anchor === "end" ? x - 6 - t.length * 5.6 : x - 2}" y="${y - 10}" width="${t.length * 5.6 + 8}" height="14" fill="#fff" stroke="#1a1a1a" stroke-width=".8"/><text x="${anchor === "end" ? x - 2 : x + 2}" y="${y + 1}" font-size="9.5" font-weight="700" text-anchor="${anchor}" fill="#1a1a1a">${t}</text>`;
  /* left: quarters ($K) */
  const H1 = 400, mt = 30, mb = 52, ph = H1 - mt - mb, yAx = (top, fx, x1, x2, fmt) => { let o = ""; const st = niceStep(top / 5); for (let t = 0; t <= top + 1e-6; t += st) { const yy = mt + ph - ph * t / top; o += `<line x1="${x1}" x2="${x2}" y1="${yy}" y2="${yy}" stroke="#E6E6E6"/><text x="${x1 - 8}" y="${yy + 4}" font-size="11" fill="#595959" text-anchor="end">${fmt(t)}</text>`; } return o + `<line x1="${x1}" x2="${x1}" y1="${mt}" y2="${mt + ph}" stroke="#7F7F7F"/>`; };
  const qSvg = W1 => { const x0 = 62, lw = W1 - 62 - 12, qb = lw / 4;
  const qmax = Math.max(1, ...Q.map(o => Math.max(o.total, o.plan || 0, o.py || 0))), qt = qmax * 1.12, qy = v => mt + ph - ph * v / qt;
  let a = yAx(qt, 0, x0, x0 + lw, v => Math.round(v / 1e3).toLocaleString());
  a += `<text transform="translate(14 ${mt + ph / 2}) rotate(-90)" font-size="11" fill="#595959" text-anchor="middle">Invoiced ($K)</text>`;
  const gap = 8, bw = Math.max(18, Math.min(60, (qb * 0.9 - 2 * gap) / (1 + (hasPY ? 1 : 0) + (canPlan ? 1 : 0)))), lab = (cx, y, t, w) => `<text class="hl" x="${cx}" y="${y}" font-size="${w ? 11.5 : 10.5}" font-weight="700" text-anchor="middle" fill="#333">${t}</text>`;
  Q.forEach((o, i) => {
    const gx = x0 + qb * i + qb / 2, cols = [];
    if (o.py != null) cols.push("py"); if (o.plan != null) cols.push("plan"); cols.push("le");
    const gw = cols.length * bw + (cols.length - 1) * gap;
    cols.forEach((c, j) => {
      const cx = gx - gw / 2 + j * (bw + gap) + bw / 2, K = v => Math.round(v / 1000).toLocaleString();
      if (c === "py") { a += `<rect x="${cx - bw / 2}" y="${qy(o.py)}" width="${bw}" height="${ph * o.py / qt}" fill="#D0D0D0"><title>${o.q} CY${fyN - 1} actuals: ${usd(o.py)}</title></rect>` + lab(cx, qy(o.py) - 6, K(o.py)); a += `<text x="${cx}" y="${mt + ph + 14}" font-size="9.5" text-anchor="middle" fill="#7F7F7F">CY${String(fyN - 1).slice(2)} Act.</text>`; }
      else if (c === "plan") { a += `<rect x="${cx - bw / 2 + 1}" y="${qy(o.plan)}" width="${bw - 2}" height="${ph * o.plan / qt}" fill="#FBE9E9" stroke="#C00000" stroke-width="1.6" stroke-dasharray="5 3"><title>${o.q} CY${fy} plan: ${usd(o.plan)}</title></rect>` + `<text class="hl" x="${cx}" y="${qy(o.plan) - 6}" font-size="10.5" font-weight="700" text-anchor="middle" fill="#C00000">${K(o.plan)}</text>`; a += `<text x="${cx}" y="${mt + ph + 14}" font-size="9.5" text-anchor="middle" fill="#7F7F7F">Plan</text>`; }
      else { let acc = 0;
        k.forEach(ck => { const v = o[ck]; if (!v) return; const h = ph * v / qt;
          a += `<rect x="${cx - bw / 2}" y="${qy(acc + v)}" width="${bw}" height="${h}" fill="${PCOL[ck]}"><title>${o.q} ${ck}: ${usd(v)}</title></rect>`;
          if (h > 16) a += `<text x="${cx}" y="${qy(acc + v) + h / 2 + 4}" font-size="10" font-weight="700" text-anchor="middle" fill="${inkOn(ck)}">${K(v)}</text>`; acc += v; });
        a += lab(cx, qy(o.total) - 6, K(o.total), 1) + `<text x="${cx}" y="${mt + ph + 14}" font-size="9.5" font-weight="700" text-anchor="middle" fill="#404040">CY${fy.slice(2)} LE</text>`; }
    });
    a += `<text x="${gx}" y="${mt + ph + 32}" font-size="12" font-weight="700" text-anchor="middle" fill="#404040">${o.q} ${fy}</text>`;
    if (i) a += `<line x1="${gx - qb / 2}" x2="${gx - qb / 2}" y1="${mt}" y2="${mt + ph + 36}" stroke="#E5E5E5"/>`;
  });
  a += `<line x1="${x0}" x2="${x0 + lw}" y1="${mt + ph}" y2="${mt + ph}" stroke="#7F7F7F"/>`;
  return `<svg viewBox="0 0 ${W1} ${H1}" width="${W1}" height="${H1}" style="display:block" role="img" aria-label="Quarterly invoicing">${a}</svg>`; };
  /* right: full year ($MM) */
  const fmax = Math.max(1, fyTot, planFy || 0, pyFy || 0), ft = fmax * 1.12, fyY = v => mt + ph - ph * v / ft;
  const fSvg = W2 => { const fx0 = 58, fw = Math.max(150, W2 - 58 - 96); 
  let b = yAx(ft, 0, fx0, fx0 + fw, v => (v / 1e6).toFixed(1));
  b += `<text transform="translate(14 ${mt + ph / 2}) rotate(-90)" font-size="11" fill="#595959" text-anchor="middle">Invoiced ($MM)</text>`;
  const bars = [];
  if (hasPY) bars.push({lab: `CY${fyN - 1} Actuals`, parts: [[pyFy, "#A6A6A6", "#1a1a1a", "Actuals"]]});
  if (canPlan) bars.push({lab: `CY${fy} Plan`, parts: [[planFy, "#FBE9E9", "#C00000", "Plan"]], plan: true});
  bars.push({lab: `CY${fy} Pipeline`, parts: k.filter(c => show[c]).map(c => [FY[c], PCOL[c], inkOn(c), c])});
  const fb = fw / bars.length;
  bars.forEach((r, i) => { const cx = fx0 + fb * i + fb / 2, w = Math.min(90, fb * 0.6); let acc = 0;
    r.parts.forEach(([v, col, ink, ttl]) => { if (!v) return; const h = ph * v / ft;
      b += `<rect x="${cx - w / 2}" y="${fyY(acc + v)}" width="${w}" height="${h}" fill="${col}" ${r.plan ? 'stroke="#C00000" stroke-width="1.6" stroke-dasharray="5 3"' : ""}><title>${r.lab} ${ttl}: ${usd(v)}</title></rect>`;
      if (h > 16) b += `<text x="${cx}" y="${fyY(acc + v) + h / 2 + 4}" font-size="10" font-weight="700" text-anchor="middle" fill="${ink}">$${(v / 1e6).toFixed(2)}</text>`; acc += v; });
    b += `<text class="hl" x="${cx}" y="${fyY(acc) - 7}" font-size="11.5" font-weight="700" text-anchor="middle" fill="#333">$${(acc / 1e6).toFixed(2)}M</text><line x1="${cx - fb / 2}" x2="${cx - fb / 2}" y1="${mt + ph}" y2="${mt + ph + 5}" stroke="#A6A6A6"/><text x="${cx}" y="${mt + ph + 19}" font-size="10.5" text-anchor="middle" fill="#404040">${r.lab.split(" ")[0]}<tspan x="${cx}" dy="13">${r.lab.split(" ").slice(1).join(" ")}</tspan></text>`; });
  b += `<line x1="${fx0}" x2="${fx0 + fw}" y1="${mt + ph}" y2="${mt + ph}" stroke="#7F7F7F"/>`;
  const lg = [["possible", "Possible"], ["probable", "Probable"], ["secured", "Secured"], ["actual", "Actuals"]].filter(([c]) => show[c]);
  lg.forEach(([c, t], i) => { b += `<rect x="${fx0 + fw + 16}" y="${mt + 40 + i * 20}" width="10" height="10" fill="${PCOL[c]}"/><text x="${fx0 + fw + 32}" y="${mt + 49 + i * 20}" font-size="10.5" fill="#404040">${t}</text>`; });
  return `<svg viewBox="0 0 ${W2} ${H1}" width="${W2}" height="${H1}" style="display:block" role="img" aria-label="Full year">${b}</svg>`; };
  const inc = ["Secured", P.probable && "Probable", P.possible && "Possible"].filter(Boolean).join(" + ");
  const pct = canPlan && planFy ? Math.round(fyTot / planFy * 100) + "% of plan" : "";
  $("#pOutlook").innerHTML = `<div class="two3" style="margin-top:14px">
    <div class="chartbox slcard"><h3>Quarterly Professional Fees: CY${fyN - 1} Actuals, CY${fy} Plan and CY${fy} LE ($K)</h3>
      <div class="legend"><span><i style="background:${PCOL.actual}"></i>Actuals</span><span><i style="background:${PCOL.secured}"></i>Secured</span>${P.probable ? `<span><i style="background:${PCOL.probable}"></i>Probable</span>` : ""}${P.possible ? `<span><i style="background:${PCOL.possible}"></i>Possible</span>` : ""}
        ${canPlan ? `<span><i style="background:#FBE9E9;border:1.5px dashed #C00000;width:9px;height:9px"></i>CY${fy} Plan</span>` : ""}${hasPY ? `<span><i style="background:#D0D0D0"></i>CY${fyN - 1} actuals</span>` : ""}</div>
      ${fitDiv(qSvg)}</div>
    <div class="chartbox slcard"><h3>Full Year ${fy} ($MM)</h3>
      ${fitDiv(fSvg)}
      <ul class="sl-b"><li>LE (${inc}): <b>$${(fyTot / 1e6).toFixed(2)}M</b>${pct ? " &ndash; " + pct : ""}</li>${hasPY && pyFy ? `<li>vs CY${fyN - 1} actuals ($${(pyFy / 1e6).toFixed(2)}M): <b>${(fyTot / pyFy - 1 >= 0 ? "+" : "") + ((fyTot / pyFy - 1) * 100).toFixed(1)}%</b></li>` : ""}</ul></div></div>`;
  runFit();
}

// ---------------------------------------------------------------- Tab: Project Review (table, project level)
const RV = {onlyRange: true, q: "", act: true, inact: true};
const RV_STAT = [["Secured", true], ["Probable", "probable"], ["Possible", "possible"]];
function isActiveProject(e) { return S.months.some(m => !isAct(m) && (e.months[m] || 0) > 0.5); }
const pfInvoiced = e => e.hist ? e.act_total : (e.act_total || 0) - (S.expAll[e.po] || 0);
function reviewData(months) {
  const q = RV.q.trim().toLowerCase(), groups = [], am = allMonths();
  RV_STAT.forEach(([st, flag]) => {
    if (flag !== true && !P[flag]) return;
    let rows = allRows().filter(e => e.status === st && (P.client === "__all" || e.cname === P.client) && (P.project === "__all" || String(e.id) === P.project));
    if (q) rows = rows.filter(e => (e.cname + " " + e.client + " " + e.engagement + " " + e.po).toLowerCase().includes(q));
    rows = rows.filter(e => am.some(m => cellTot(e, m) > 0.5)).filter(e => !RV.onlyRange || months.some(m => Math.abs(cellTot(e, m)) > 0.5));
    const all = rows.map(e => ({e, active: isActiveProject(e)}));
    const nAct = all.filter(x => x.active).length;
    const shown = all.filter(x => x.active ? RV.act : RV.inact).sort((a, b) => (a.e.cname || "").localeCompare(b.e.cname || "") || (a.e.engagement || "").localeCompare(b.e.engagement || ""));
    groups.push({st, rows: shown, nAct, nIn: all.length - nAct});
  });
  return groups;
}
function renderReview() {
  initRange();
  const p = $("#tab-review"), months = rangeMonths(), groups = reviewData(months), fy = fyOf(), f = filterControls("r");
  const nextM = S.months.find(m => !isAct(m));
  const sums = rows => { const o = {sow: 0, pf: 0, tot: 0, pfi: 0, m: {}}; months.forEach(m => o.m[m] = 0);
    rows.forEach(e => { o.sow += e.sow || 0; o.pf += e.pf || 0; o.tot += e.act_total || 0; o.pfi += pfInvoiced(e); months.forEach(m => o.m[m] += cellTot(e, m)); }); return o; };
  const NC = 9 + months.length, num = v => `<td class="num">${usd(v)}</td>`;
  const totRow = (label, rows) => { const s = sums(rows); return `<tr class="tot"><td class="s1 sub-bg"></td><td class="s2 sub-bg">${label}</td><td></td><td></td><td></td>${num(s.sow)}${num(s.pf)}${num(s.tot)}${num(s.pfi)}${months.map(m => num(s.m[m])).join("")}</tr>`; };
  const projRow = ({e, active}) => `<tr><td class="id s1">${esc(e.cy)}</td><td class="id s2">${esc(e.cname)}</td><td>${esc(e.engagement)}</td><td>${esc(e.po)}</td><td class="${active ? "tag-act" : "tag-in"}">${active ? "Active" : "Inactive"}</td>${num(e.sow)}${num(e.pf)}${num(e.act_total)}${num(pfInvoiced(e))}${months.map(m => `<td class="num ${isAct(m) ? "" : "fm"}">${usd(cellTot(e, m))}</td>`).join("")}</tr>`;
  let body = "", all = []; const counts = [];
  groups.forEach(g => { const rows = g.rows.map(x => x.e); all = all.concat(rows); counts.push(`<b>${g.st}</b>: ${g.nAct} active, ${g.nIn} inactive`);
    body += `<tr class="stband st-${g.st}"><td colspan="${NC}"><b>${g.st}</b> &nbsp; ${rows.length} projects shown</td></tr>`;
    body += g.rows.map(projRow).join("") || `<tr><td colspan="${NC}" class="note" style="padding:4px 10px">No projects</td></tr>`;
    if (rows.length) body += totRow(`${g.st} total`, rows); });
  body += totRow("Grand total", all);
  p.innerHTML = `<div class="bar"><h2>Project Review</h2></div>
  <div class="ctl">${f.include}
    <div><b>Show</b><label><input type="checkbox" id="rAct" ${RV.act ? "checked" : ""}> Active</label><label><input type="checkbox" id="rIn" ${RV.inact ? "checked" : ""}> Inactive</label></div>
    ${f.fees}${f.range}${f.client}
    <div><input id="rQ" placeholder="Search client, project, PO..." value="${esc(RV.q)}" style="padding:4px 6px;border:1px solid var(--line);width:190px">
      <label><input type="checkbox" id="rOnly" ${RV.onlyRange ? "checked" : ""}> Only projects with amounts in the range</label><button class="btn sm" id="rCsv">Download CSV</button></div></div>
  ${backendWarn()}${f.chips}<div class="note" style="margin-bottom:8px">${counts.join(" &nbsp;|&nbsp; ")} &nbsp;|&nbsp; <b>Active</b> = has an expected invoice in ${nextM ? mlab(nextM) : "a later month"} or later. <b>Inactive</b> = nothing expected after ${mlab(S.actuals)}.
    &nbsp;|&nbsp; <b>Total Invoiced</b> = all invoices on the PO to date (PF + T&E). <b>PF Invoiced</b> = professional fees invoiced to date.</div>
  <div class="scroll"><table class="xl review"><thead><tr><th class="s1" style="min-width:46px">CY</th><th class="s2" style="min-width:150px">Client</th><th style="min-width:260px">Project</th><th style="min-width:110px">PO #</th><th style="min-width:64px">Active / Inactive</th><th>SOW ($)</th><th>PF ($)</th><th>Total Invoiced ($)</th><th>PF Invoiced ($)</th>
   ${months.map(m => `<th class="${m.startsWith(fy) || m < S.months[0] ? "" : "m27"}" style="min-width:70px">${mlab(m)}<br><span style="font-weight:400;font-size:9px">${isAct(m) ? "Actual" : "Forecast"}</span></th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
  wireFilters("r", renderReview); wireYearBtns(p, renderReview);
  $("#rAct").onchange = e => { RV.act = e.target.checked; renderReview(); };
  $("#rIn").onchange = e => { RV.inact = e.target.checked; renderReview(); };
  $("#rOnly").onchange = e => { RV.onlyRange = e.target.checked; renderReview(); };
  let t; $("#rQ").oninput = e => { clearTimeout(t); t = setTimeout(() => { RV.q = e.target.value; renderReview(); const s = $("#rQ"); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 350); };
  $("#rCsv").onclick = () => {
    const lines = [["Status", "Active / Inactive", "CY", "Client", "Project", "PO #", "SOW", "PF", "Total Invoiced", "PF Invoiced", ...months.map(mlab)]];
    groups.forEach(g => g.rows.forEach(({e, active}) => lines.push([g.st, active ? "Active" : "Inactive", e.cy, e.cname, e.engagement, e.po, Math.round(e.sow || 0), Math.round(e.pf || 0), Math.round(e.act_total || 0), Math.round(pfInvoiced(e)), ...months.map(m => Math.round(cellTot(e, m)))])));
    const csv = lines.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], {type: "text/csv"})); a.download = "Project Review.csv"; a.click();
  };
}

// ---------------------------------------------------------------- Tab 5: Source of Business
const SB = {view: "client", year: null, data: null, client: "__all", project: "__all"};
const BCOL = {"Cycle Support": C.red, "Models": C.grey, "MR": C.teal, "Platforms": C.gold, "BD&L": C.blue, "Not yet allocated": "#D9D9D9"};
const TCOL = {"Top 50": C.red, "Spec Pharma": C.grey, "Emerging": C.teal, "Not mapped": "#D9D9D9"};
async function renderSob() {
  const p = $("#tab-sob"), fy = fyOf();
  SB.data = await api(`/api/sob?probable=${P.probable ? 1 : 0}&possible=${P.possible ? 1 : 0}`);
  const d = SB.data;
  if (!SB.year || !d.cy_years.includes(+SB.year)) SB.year = d.fy;
  const inc = ["Secured", P.probable && "Probable", P.possible && "Possible"].filter(Boolean).join(" + ");
  const noData = !d.years.length;
  p.innerHTML = `<div class="bar"><h2>Source of Business ${d.years[0]}-${d.years[d.years.length - 1]}</h2><span class="sp"></span>
    <span class="note">Professional fees before discounts, excluding T&E and pass-through. ${fy} = actuals through ${mlab(S.actuals)} + ${inc}.${d.next_year ? ` ${d.next_year} = forecast only (${inc}).` : ""} 2022 is client-level only (no PO mapping).</span></div>
    <div class="ctl"><div><b>Include in ${fy}</b><label><input type="checkbox" checked disabled> Secured</label>
      <label><input type="checkbox" id="sProb" ${P.probable ? "checked" : ""}> Probable</label><label><input type="checkbox" id="sPoss" ${P.possible ? "checked" : ""}> Possible</label></div>
      <div class="pills"><button data-v="client" class="${SB.view === "client" ? "on" : ""}">4a. Revenue by client</button><button data-v="bucket" class="${SB.view === "bucket" ? "on" : ""}">4b. Type of engagement</button><button data-v="ctype" class="${SB.view === "ctype" ? "on" : ""}">4c. Top 50 / Spec Pharma / Emerging</button><button data-v="newcont" class="${SB.view === "newcont" ? "on" : ""}">4d. New vs continuing clients</button></div></div>
    ${noData ? `<div class="empty">No Source of Business data yet. Upload the workbook that contains the "SOB PO Map" and "Client Summary" sheets.</div>` : `<div id="sobBody"></div>`}`;
  $("#sProb").onchange = e => { P.probable = e.target.checked; renderSob(); };
  $("#sPoss").onchange = e => { P.possible = e.target.checked; renderSob(); };
  p.querySelectorAll(".pills button").forEach(b => b.onclick = () => { SB.view = b.dataset.v; SB.client = "__all"; SB.project = "__all"; p.querySelectorAll(".pills button").forEach(x => x.classList.toggle("on", x === b)); drawSob(); });
  if (noData) return;
  drawSob();
}
function drawSob() {
  const d = SB.data;
  ({bucket: () => sobCategory(d.buckets, d.by_bucket, BCOL, "bucket"), ctype: () => sobCategory(d.types, d.by_type, TCOL, "ctype"), newcont: sobNewCont, client: sobByClient})[SB.view]();
}
/* stacked bars by year; cfg: {labels, series:[{name,color,values}], totalLabels} ; click a year */
function stackedYears(cfg) { return fitDiv(w => stackedSvg(cfg, w)); }
function stackedSvg(cfg, W) {
  const n = cfg.labels.length, H = Math.round(Math.min(500, Math.max(380, W * 0.5))), ml = 62, mr = 14, mt = 30, mb = 58, pw = W - ml - mr, ph = H - mt - mb;
  const tot = cfg.labels.map((_, i) => cfg.series.reduce((a, s) => a + (s.values[i] || 0), 0)), max = Math.max(1, ...tot);
  const step = niceStep(max / 5), top = Math.ceil(max / step) * step, band = pw / n, bw = Math.min(110, band * 0.6), y = v => mt + ph - ph * v / top;
  let g = "";
  for (let t = 0; t <= top + 1e-6; t += step) g += `<line x1="${ml}" x2="${ml + pw}" y1="${y(t)}" y2="${y(t)}" stroke="#D9D9D9"/><text x="${ml - 8}" y="${y(t) + 4}" font-size="11.5" fill="#595959" text-anchor="end">${(t / 1e6).toFixed(1)}</text>`;
  g += `<text transform="translate(14 ${mt + ph / 2}) rotate(-90)" font-size="11.5" fill="#595959" text-anchor="middle">Professional fees ($MM)</text>`;
  cfg.labels.forEach((lab, i) => {
    const cx = ml + band * i + band / 2, sel = String(cfg.keys[i]) === String(SB.year); let acc = 0;
    if (sel) g += `<rect x="${cx - band / 2 + 3}" y="${mt - 10}" width="${band - 6}" height="${ph + 10}" fill="#F2F2F2"/>`;
    cfg.series.forEach(s => {
      const v = s.values[i] || 0; if (v <= 0) return; const h = ph * v / top;
      g += `<rect x="${cx - bw / 2}" y="${y(acc + v)}" width="${bw}" height="${h}" fill="${s.color}"><title>${esc(lab)} - ${esc(s.name)}: ${usd(v)} (${(v / tot[i] * 100).toFixed(0)}%)</title></rect>`;
      if (h > 17) g += `<text x="${cx}" y="${y(acc + v) + h / 2 + 4}" font-size="10.5" text-anchor="middle" fill="${s.color === "#D9D9D9" || s.color === C.gold ? "#000" : "#fff"}">${(v / 1e6).toFixed(2)}</text>`;
      acc += v;
    });
    g += `<text class="hl" x="${cx}" y="${y(acc) - 6}" font-size="13" font-weight="700" text-anchor="middle">$${(acc / 1e6).toFixed(2)}M</text>`;
    { const mm_ = String(lab).match(/^(.*?)\s*(\(.*\))$/), l1 = mm_ ? mm_[1] : String(lab), l2 = mm_ ? mm_[2] : ""; g += `<text x="${cx}" y="${mt + ph + 18}" font-size="11.5" text-anchor="middle" fill="${sel ? C.red : "#595959"}" font-weight="${sel ? 700 : 400}">${esc(l1)}${l2 ? `<tspan x="${cx}" dy="14" font-size="10.5">${esc(l2)}</tspan>` : ""}</text>`; }
    g += `<rect class="yhit" data-y="${cfg.keys[i]}" x="${cx - band / 2}" y="${mt - 10}" width="${band}" height="${ph + 50}" fill="transparent" style="cursor:pointer"/>`;
  });
  g += `<line x1="${ml}" x2="${ml + pw}" y1="${mt + ph}" y2="${mt + ph}" stroke="#7F7F7F"/><line x1="${ml}" x2="${ml}" y1="${mt}" y2="${mt + ph}" stroke="#7F7F7F"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block">${g}</svg>`;
}
const ylab = (y, d) => y === d.fy ? `${y} (${P.probable || P.possible ? "LE" : "Secured"})` : y === d.next_year ? `${y} (${P.probable || P.possible ? "LE" : "Secured"}, to ${MON[+S.months[S.months.length - 1].slice(5) - 1]})` : String(y);
const dK = v => Math.abs(v) < 500 ? "-" : (v > 0 ? "+" : "") + kfmt(v);
/* chart with a tidy legend on its right (top of stack first) */
function sobChart(cfg, W, H) {
  const leg = cfg.series.slice().reverse().map(s => `<li><i style="background:${s.color}"></i>${esc(s.name)}</li>`).join("");
  return `<div class="cl"><div class="cl-c">${stackedYears({...cfg, W, H})}</div><ul class="cl-l">${leg}</ul></div>`;
}
/* table for the selected year only: value, share, previous year, change */
function yearTable(head, rowsIn, d, years, keepAll) {
  const yi = years.indexOf(+SB.year), py = yi > 0 ? years[yi - 1] : null;
  const rows = rowsIn.filter(r => keepAll || r.v > 0.5 || r.p > 0.5).sort((a, b) => (r2 => r2)(b.v - a.v) || (a.other ? 1 : 0) - (b.other ? 1 : 0));
  const tv = rows.reduce((a, r) => a + r.v, 0), tp = rows.reduce((a, r) => a + r.p, 0);
  return `<div class="scroll" style="max-height:560px"><table class="xl"><thead><tr><th style="text-align:left;min-width:150px">${head}</th><th>${esc(ylab(+SB.year, d))}</th><th>% share</th>${py ? `<th>${py}</th><th>Change</th>` : ""}</tr></thead><tbody>
    ${rows.map(r => `<tr><td class="id">${r.color ? `<i style="display:inline-block;width:9px;height:9px;background:${r.color};margin-right:6px"></i>` : ""}${esc(r.name)}</td><td class="num">${r.v > 0.5 ? kfmt(r.v) : "-"}</td><td class="num">${r.v > 0.5 && tv ? (r.v / tv * 100).toFixed(0) + "%" : "-"}</td>${py ? `<td class="num">${r.p > 0.5 ? kfmt(r.p) : "-"}</td><td class="num">${dK(r.v - r.p)}</td>` : ""}</tr>`).join("")}
    <tr class="tot"><td>Total ($K)</td><td class="num">${kfmt(tv)}</td><td class="num">100%</td>${py ? `<td class="num">${kfmt(tp)}</td><td class="num">${dK(tv - tp)}</td>` : ""}</tr></tbody></table></div>`;
}
function sobCategory(cats, byYear, COL, mode) {
  const d = SB.data, years = d.years, body = $("#sobBody"), yr = +SB.year, yi = years.indexOf(yr), prev = yi > 0 ? years[yi - 1] : null;
  const series = cats.map(c => ({name: c, color: COL[c], values: years.map(y => (byYear[y] || {})[c] || 0)})).filter(s => s.values.some(v => v > 0.5));
  const tot = years.map((y, i) => series.reduce((a, s) => a + s.values[i], 0));
  const title = mode === "bucket" ? "Professional fees by type of engagement ($MM)" : "Professional fees by customer type ($MM)";
  let call = "";
  if (mode === "bucket") {
    call = series.slice().sort((a, b) => b.values[yi] - a.values[yi]).filter(s => s.values[yi] > 0).map(s => `<li><b>${esc(s.name)}</b>: ${mm(s.values[yi])} (${(s.values[yi] / tot[yi] * 100).toFixed(0)}%)${prev ? `, ${s.values[yi - 1] ? "from " + mm(s.values[yi - 1]) : "new vs " + prev}` : ""}</li>`).join("");
  } else {
    call = cats.filter(t => (d.type_clients[yr] || {})[t]?.length).map(t => `<li><b>${t}</b>: ${mm((d.by_type[yr] || {})[t])} - ${d.type_clients[yr][t].slice(0, 5).map(([c, v]) => `${esc(c)} ${mm(v)}`).join(", ")}</li>`).join("");
  }
  const tbl = yearTable(mode === "bucket" ? "Bucket" : "Customer type", series.map(s => ({name: s.name, color: s.color, v: s.values[yi], p: yi > 0 ? s.values[yi - 1] : 0})), d, years);
  body.innerHTML = `<div class="sob2"><div class="chartbox"><h3>${title}</h3><div class="note">Click a year to see its numbers on the right.</div>
      ${sobChart({labels: years.map(y => ylab(y, d)), keys: years, series}, 720, 340)}</div>
    <div class="chartbox"><h3>${esc(ylab(yr, d))} call-outs</h3><ul class="call">${call || "<li>No data for this year</li>"}</ul>${tbl}</div></div>
    ${mode === "bucket" ? unmappedPanel(d) : unknownTypePanel(d)}`;
  wireSob();
}
function sobDetail(mode) {
  const d = SB.data, y = +SB.year, yearRows = d.detail.filter(r => r.year === y);
  const clients = [...new Set(yearRows.map(r => r.cname))].sort((a, b) => a.localeCompare(b));
  if (SB.client !== "__all" && !clients.includes(SB.client)) { SB.client = "__all"; SB.project = "__all"; }
  const projKey = r => r.engagement + "\u0001" + r.po;
  const projs = SB.client === "__all" ? [] : yearRows.filter(r => r.cname === SB.client);
  if (SB.project !== "__all" && !projs.some(r => projKey(r) === SB.project)) SB.project = "__all";
  const rows = yearRows.filter(r => (SB.client === "__all" || r.cname === SB.client) && (SB.project === "__all" || projKey(r) === SB.project)).sort((a, b) => b.total - a.total);
  const tot = rows.reduce((a, r) => a + r.total, 0);
  $("#sobDetail").innerHTML = `<div class="chartbox" style="margin-top:12px"><div class="bar" style="margin-bottom:6px"><h3 style="margin:0">Engagement to SOB mapping: ${ylab(y, d)} (${rows.length} POs, ${usd(tot)})</h3><span class="sp"></span>
   <label class="lbl">Client <select id="sbCl"><option value="__all">All clients</option>${clients.map(c => `<option value="${esc(c)}" ${c === SB.client ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
   <label class="lbl">Project <select id="sbPj" ${SB.client === "__all" ? "disabled" : ""}><option value="__all">All projects</option>${projs.map(r => `<option value="${esc(projKey(r))}" ${projKey(r) === SB.project ? "selected" : ""}>${esc((r.engagement || "(no name)").slice(0, 60))}</option>`).join("")}</select></label></div>
   <div class="scroll" style="max-height:380px"><table class="xl"><thead><tr><th style="text-align:left;min-width:150px">Client</th><th style="min-width:280px">Engagement</th><th>PO #</th><th>Customer type</th><th>SOB bucket</th><th>Total ($)</th></tr></thead><tbody>
   ${rows.map(r => `<tr><td class="id">${esc(r.cname)}</td><td>${esc(r.engagement)}</td><td>${esc(r.po)}</td><td>${esc(r.ctype)}</td><td>${Object.keys(r.buckets).map(b => esc(b) + (Object.keys(r.buckets).length > 1 ? " " + Math.round(r.buckets[b] / r.total * 100) + "%" : "")).join(" / ")}</td><td class="num">${usd(r.total)}</td></tr>`).join("")}
   <tr class="tot"><td>Total</td><td></td><td></td><td></td><td></td><td class="num">${usd(tot)}</td></tr></tbody></table></div></div>`;
  document.querySelectorAll("#sobDetail .chip[data-scl]").forEach(b => b.onclick = () => { SB.client = b.dataset.scl; SB.project = "__all"; sobDetail(mode); });
  document.querySelectorAll("#sobDetail .chip[data-spj]").forEach(b => b.onclick = () => { SB.project = b.dataset.spj; sobDetail(mode); });
  $("#sbCl").onchange = e => { SB.client = e.target.value; SB.project = "__all"; sobDetail(mode); };
  $("#sbPj").onchange = e => { SB.project = e.target.value; sobDetail(mode); };
}
/* 4d: revenue contribution by client, stacked by year */
const CPAL = [C.red, C.grey, C.teal, C.gold, C.blue, "#196B24", "#E06666", "#A6A6A6", "#7FCCCC", "#8DB4C6", "#8FC599", "#F0D995", "#C9A0A0", "#262626"];
function sobByClient() {
  const d = SB.data, years = d.years, body = $("#sobBody"), yi = years.indexOf(+SB.year);
  const tots = {}; years.forEach(y => Object.entries(d.by_client[y] || {}).forEach(([c, v]) => tots[c] = (tots[c] || 0) + v));
  const ranked = Object.keys(tots).filter(c => tots[c] > 0.5).sort((a, b) => tots[b] - tots[a]);
  const clr = i => i < CPAL.length ? CPAL[i] : `hsl(${(i * 137.5) % 360} ${48 + (i % 3) * 10}% ${38 + (i % 4) * 8}%)`;
  const series = ranked.map((c, i) => ({name: c, color: clr(i), values: years.map(y => (d.by_client[y] || {})[c] || 0)}));
  const prevI = yi > 0 ? yi - 1 : null;
  const rows = series.map(s => ({name: s.name, color: s.color, other: s.name === "Other clients", v: s.values[yi], p: prevI != null ? s.values[prevI] : 0}));
  const tbl = yearTable("Client", rows, d, years, true);
  const cur = d.by_client[+SB.year] || {}, prv = prevI != null ? (d.by_client[years[prevI]] || {}) : {};
  const n = Object.values(cur).filter(v => v > 0.5).length, np = Object.values(prv).filter(v => v > 0.5).length;
  body.innerHTML = `<div class="sob2"><div class="chartbox"><h3>Professional fees by client ($MM)</h3><div class="note">Click a year to see its numbers on the right.</div>
      ${stackedYears({W: 720, H: 340, labels: years.map(y => ylab(y, d)), keys: years, series})}</div>
    <div class="chartbox"><h3>Client contribution: ${esc(ylab(+SB.year, d))}</h3><div class="note">${n} clients${prevI != null ? ` (${np} in ${years[prevI]})` : ""}. Colours = chart legend; every client is listed.</div><div style="height:6px"></div>${tbl}</div></div>`;
  wireSob();
}
function wireSob() {
  const p = $("#tab-sob");
  runFit();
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
  const d = SB.data, ys = d.cy_years, R = d.retention, body = $("#sobBody");
  const series = [{name: "Continuing clients", color: C.grey, values: ys.map(y => R[y].cont_fees)}, {name: "New clients", color: C.red, values: ys.map(y => R[y].new_fees)}];
  const y = +SB.year, r = R[y], pr = R[y - 1], pc = x => Math.round(x * 100) + "%";
  const share = (x, k) => (x[k] / ((x.cont_fees + x.new_fees) || 1));
  const m = [["Continuing clients (#)", x => x.continuing.length], ["New clients (#)", x => x.new.length], ["Total clients (#)", x => x.continuing.length + x.new.length], ["Discontinued clients (#)", x => x.discontinued.length],
    ["Continuing share of fees", x => pc(share(x, "cont_fees"))], ["New share of fees", x => pc(share(x, "new_fees"))], ["Client retention rate", x => x.prior ? pc(x.retained / x.prior) + ` (${x.retained} of ${x.prior})` : "-"]];
  body.innerHTML = `<div class="sob2"><div class="chartbox"><h3>Professional fees: continuing vs new clients ($MM)</h3><div class="note">Click a year to see its numbers on the right and its client list below.</div>
     ${sobChart({labels: ys.map(yy => ylab(yy, d)), keys: ys, series}, 720, 340)}</div>
    <div class="chartbox"><h3>Clients: ${esc(ylab(y, d))}</h3><table class="xl" style="margin-top:6px"><thead><tr><th style="text-align:left">&nbsp;</th><th>${esc(ylab(y, d))}</th>${pr ? `<th>${y - 1}</th>` : ""}</tr></thead><tbody>
      ${m.map(([lab, f]) => `<tr><td class="id">${lab}</td><td class="num"><b>${f(r)}</b></td>${pr ? `<td class="num">${f(pr)}</td>` : ""}</tr>`).join("")}</tbody></table>
      <div class="note" style="margin-top:8px">New = first year with fees. Continuing = billed in an earlier year. Discontinued = billed last year, not this year (Seagen after the Pfizer acquisition is not counted).</div></div></div>
    <div class="chartbox" style="margin-top:14px"><h3>${esc(ylab(y, d))} clients</h3><div class="three">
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
