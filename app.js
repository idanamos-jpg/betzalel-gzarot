import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, setDoc, deleteDoc, query, where, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const dmy = s => s ? s.slice(8, 10) + "." + s.slice(5, 7) : "";
const uid = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- מבנה הפרויקט ---------- */
const BLDS = ["3", "5"];
const ZONES = ["דירות", "לובי ראשי", "מרתף -1", "מרתף -2", "פיתוח", 'ספקים ולו"ז', "טופס 4"];
const ST = ["פתוח", "בטיפול", "חסם", "הושלם"];
const PRI = ["גבוהה", "רגילה", "נמוכה"];
const K = (b, z) => b + "|" + z;
const ALLKEYS = BLDS.flatMap(b => ZONES.map(z => K(b, z)));
// תבניות תפקיד – המנהל משייך כל אימייל לאחת מהן במסך "משתמשים"
const PROFILES = {
  idan: { name: "עידן עמוס", title: 'סמנכ"ל ביצוע', desc: "מוקד, החלטות ותמונת מצב", role: "mgr", keys: ALLKEYS },
  emil: { name: "אמיל", title: "מנהל הפרויקט", desc: "משברים מול קבלנים · פתרונות שטח · פתיחת חסמים · קובע את המוקד עם עידן", role: "mgr", keys: ALLKEYS },
  niv: { name: "ניב", title: 'בקרה, לו"ז וספקים · שני האתרים', desc: 'בקרת תהליכים ולו"ז · סטטוס ספקים: מטבחים, ארונות רחצה, סניטריה, אלומיניום, דלתות · בקרת ביצוע', role: "zone", x: true, keys: [K("3", 'ספקים ולו"ז'), K("5", 'ספקים ולו"ז')] },
  uri: { name: "אורי", title: "טופס 4 · שני הבניינים", desc: "בניהול ישיר של אמיל", role: "zone", x: true, keys: [K("3", "טופס 4"), K("5", "טופס 4")] },
  roi: { name: "רועי", title: "בצלאל 3 · הדירות", desc: "ביצוע בשטח מול הקבלנים, דירה אחרי דירה, עד מוכנות לפרוטוקול", role: "zone", keys: [K("3", "דירות")] },
  mimon: { name: "מימון", title: "בצלאל 3 · פיתוח, לובי ומרתף", desc: "פיתוח, לובי ראשי ומרתף – כולל מרתף -1 ומרתף -2", role: "zone", keys: [K("3", "לובי ראשי"), K("3", "מרתף -1"), K("3", "מרתף -2"), K("3", "פיתוח")] },
  osid: { name: "אוסיד", title: "בצלאל 5 · אחראי דירות ומרתפים", desc: "אחראי דירות ומרתפים – כולל מרתף -1 ומרתף -2", role: "zone", keys: [K("5", "דירות"), K("5", "מרתף -1"), K("5", "מרתף -2")] },
  asad: { name: "אסאד", title: "בצלאל 5 · בניהול אוסיד", desc: "עובד יחד עם אוסיד, בניהולו", role: "zone", keys: [K("5", "דירות"), K("5", "מרתף -1"), K("5", "מרתף -2")] }
};

/* ---------- Firebase ---------- */
const configured = !String(firebaseConfig.apiKey || "").includes("PASTE");
let auth, db;
if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
}

let USER = null, ME = null, ROSTER = [], tasks = [], unsub = [], F = { zone: "", panel: "", view: "" };
const isMgr = () => ME && ME.role === "mgr" && !F.view;
const viewer = () => F.view ? ROSTER.find(r => r.id === F.view) : ME;
const vkeys = () => (viewer() || {}).keys || [];
const canSee = t => isMgr() || vkeys().includes(t.key);
const canEdit = t => !F.view && ME && (ME.role === "mgr" || ME.keys.includes(t.key));
const isOpen = t => t.status !== "הושלם";
const rank = t => (t.status === "חסם" ? 0 : 1) * 10 + (t.focus ? 0 : 1) * 5 + PRI.indexOf(t.priority);
const nameOf = em => (ROSTER.find(r => r.id === em) || {}).name || em || "";
const toast = m => { const d = document.createElement("div"); d.textContent = m; d.style.cssText = "position:fixed;bottom:84px;inset-inline:16px;margin:auto;max-width:420px;background:#0F172A;color:#fff;padding:10px 14px;border-radius:10px;z-index:20;text-align:center"; document.body.appendChild(d); setTimeout(() => d.remove(), 2400); };

/* ---------- כתיבה ---------- */
async function put(t) {
  t.updated = today(); t.key = K(t.bld, t.zone); t.updatedBy = USER.email;
  try { await setDoc(doc(db, "tasks", t.id), t); } catch (e) { toast("אין הרשאה או אין חיבור – " + (e.code || "")); }
}
async function del(id) { try { await deleteDoc(doc(db, "tasks", id)); } catch (e) { toast("אין הרשאה למחיקה"); } }

/* ---------- מינויים לנתונים ---------- */
function subscribe() {
  unsub.forEach(u => u()); unsub = [];
  unsub.push(onSnapshot(collection(db, "roster"), s => { ROSTER = s.docs.map(d => ({ id: d.id, ...d.data() })); ME = ROSTER.find(r => r.id === USER.email.toLowerCase()) || ME; render(); }, e => console.warn(e)));
  const keys = ME.role === "mgr" ? null : ME.keys.slice(0, 30);
  const q = keys ? query(collection(db, "tasks"), where("key", "in", keys)) : collection(db, "tasks");
  unsub.push(onSnapshot(q, s => { tasks = s.docs.map(d => ({ ...d.data(), id: d.id })); if (!$("#dlg").open) render(); }, e => { toast("שגיאת הרשאות: " + e.code); }));
}

/* ---------- תצוגה ---------- */
function topbar() {
  if (!ME) { $("#me").innerHTML = ""; return; }
  let h = `<span class="pill ${ME.role === "mgr" ? "or" : ME.x ? "tl" : ""}">${esc(ME.name)} · ${esc(ME.title)}</span>`;
  if (ME.role === "mgr") h += `<select id="viewAs" style="width:auto;min-height:38px"><option value="">תמונת מצב מלאה</option>${ROSTER.filter(r => r.role !== "mgr").map(r => `<option value="${esc(r.id)}" ${F.view === r.id ? "selected" : ""}>צפה כ: ${esc(r.name)}</option>`).join("")}</select><button id="admin" style="min-height:38px">משתמשים</button>`;
  h += `<button id="logout" style="min-height:38px">יציאה</button>`;
  $("#me").innerHTML = h;
}
function render() {
  topbar(); $("#bar").hidden = !ME;
  if (!configured) return vSetup();
  if (!USER) return vLogin();
  if (!ME) return vPending();
  document.querySelectorAll(".bar button").forEach(b => b.classList.toggle("on", b.dataset.act === F.panel));
  const mine = tasks.filter(canSee);
  if (F.panel === "blocks") return vList("⛔ חסמים פתוחים – עולים לאמיל היום", mine.filter(t => t.status === "חסם"), "אין חסמים פתוחים.");
  if (F.panel === "focus") return vList("📌 משימות המוקד של אמיל", mine.filter(t => t.focus && isOpen(t)), "עוד לא נקבעו משימות מוקד.");
  if (F.panel === "admin") return vAdmin();
  return isMgr() ? vMgr() : vZone(mine);
}
function vSetup() { $("#main").innerHTML = `<h1>נדרשת הגדרה</h1><div class="note">הקובץ firebase-config.js עדיין לא מולא. ראו "מדריך הקמה", שלב 3.</div>`; }
function vLogin() {
  $("#main").innerHTML = `<h1>כניסה</h1><p class="sub">אימייל וסיסמה שקיבלתם מעידן.</p>
  <form id="lf" style="max-width:420px"><div class="fld"><label>אימייל</label><input id="lE" type="email" autocomplete="username" inputmode="email" dir="ltr" required></div>
  <div class="fld"><label>סיסמה</label><input id="lP" type="password" autocomplete="current-password" dir="ltr" required></div>
  <div class="act"><button class="or" type="submit">כניסה</button><button type="button" id="lReset">שכחתי סיסמה</button></div></form>
  <p class="sub" style="margin-top:20px">טיפ: אחרי הכניסה – "הוסף למסך הבית" (אייפון: כפתור השיתוף ב-Safari; אנדרואיד: תפריט ⋮ ב-Chrome).</p>`;
  $("#lf").onsubmit = async e => { e.preventDefault(); try { await signInWithEmailAndPassword(auth, $("#lE").value.trim(), $("#lP").value); } catch (err) { toast("אימייל או סיסמה שגויים"); } };
  $("#lReset").onclick = async () => { const em = $("#lE").value.trim(); if (!em) return toast("הקלידו אימייל קודם"); try { await sendPasswordResetEmail(auth, em); toast("נשלח מייל לאיפוס סיסמה"); } catch (e) { toast("לא נשלח – בדקו את האימייל"); } };
}
function vPending() { $("#main").innerHTML = `<h1>ממתין לשיוך</h1><div class="note">נכנסתם כ-<b dir="ltr">${esc(USER.email)}</b>, אבל עדיין לא שויכתם לגזרה. בקשו מעידן לשייך את האימייל הזה במסך "משתמשים".</div><div class="act"><button id="logout2">יציאה</button></div>`; $("#logout2").onclick = () => signOut(auth); }
function kpis(L) { const o = L.filter(isOpen); return `<div class="kpis"><div class="kpi"><b>${o.length}</b><span>משימות פתוחות</span></div><div class="kpi red"><b>${L.filter(t => t.status === "חסם").length}</b><span>חסמים לאמיל</span></div><div class="kpi or"><b>${o.filter(t => t.focus).length}</b><span>משימות מוקד</span></div><div class="kpi"><b>${L.filter(t => t.closedAt === today()).length}</b><span>הושלמו היום</span></div></div>`; }
function ownerFor(b, z) { const r = ROSTER.find(r => r.role !== "mgr" && r.profile !== "asad" && (r.keys || []).includes(K(b, z))); return r ? r.name : "—"; }
function vMgr() {
  const L = tasks; let h = `<h1>תמונת מצב – בצלאל 3 ו-5</h1><p class="sub">${esc(ME.desc)}</p>` + kpis(L);
  if (!L.length) h += `<div class="note">אין עדיין משימות. <button id="seed" class="or" style="margin-inline-start:8px">טען נתוני פתיחה</button></div>`;
  const bl = L.filter(t => t.status === "חסם").sort((a, b) => (a.blockedAt || "").localeCompare(b.blockedAt || ""));
  if (bl.length) h += `<h2>⛔ חסמים – לטיפול אמיל היום</h2>` + bl.map(card).join("");
  h += `<h2>אזורים</h2><div class="board">` + BLDS.map(b => `<div class="bld"><h3>בצלאל ${b}</h3>${ZONES.map(z => { const zt = L.filter(t => t.key === K(b, z)); const o = zt.filter(isOpen).length, k = zt.filter(t => t.status === "חסם").length; const x = z === 'ספקים ולו"ז' || z === "טופס 4"; if (b === "5" && ["לובי ראשי", "פיתוח"].includes(z) && !zt.length) return "";
    return `<div class="zone ${x ? "x" : ""}" data-zone="${esc(K(b, z))}"><div><b>${esc(z)}</b><div class="who">${esc(ownerFor(b, z))}</div></div><div class="n">${o}</div><div class="b">${k ? k + " חסמים" : ""}</div></div>`; }).join("")}</div>`).join("") + `</div>`;
  if (F.zone) { const [b, z] = F.zone.split("|"); h += `<h2 id="zl">בצלאל ${b} · ${esc(z)}</h2><div class="act" style="margin:0 0 10px"><button class="or" data-add="${esc(F.zone)}">+ משימה</button><button data-closezone>סגור</button></div>` + (L.filter(t => t.key === F.zone).sort((a, b) => rank(a) - rank(b) || isOpen(b) - isOpen(a)).map(card).join("") || '<div class="empty">אין משימות באזור הזה.</div>'); }
  $("#main").innerHTML = h; if (F.zone) document.getElementById("zl")?.scrollIntoView({ behavior: "smooth" });
}
function vZone(L) {
  const v = viewer(); const ks = v.keys || []; if (!ks.includes(F.zone)) F.zone = ks[0] || "";
  const multiB = new Set(ks.map(k => k.split("|")[0])).size > 1;
  let h = (F.view ? `<div class="note">מצב צפייה: כך ${esc(v.name)} רואה את האפליקציה. עריכה כבויה.</div>` : "") + `<h1>${esc(v.name)} – ${esc(v.title)}</h1><p class="sub">${esc(v.desc)}</p>` + kpis(L);
  h += `<div class="tabs">${ks.map(k => { const [b, z] = k.split("|"); const n = L.filter(t => t.key === k && isOpen(t)).length; return `<button class="${F.zone === k ? "on" : ""}" data-tab="${esc(k)}">${multiB ? "בצלאל " + b + " · " : ""}${esc(z)} (${n})</button>`; }).join("")}</div>`;
  const ZL = L.filter(t => t.key === F.zone).sort((a, b) => rank(a) - rank(b) || isOpen(b) - isOpen(a));
  h += `<div class="act" style="margin:0 0 12px">${F.view ? "" : `<button class="or" data-add="${esc(F.zone)}">+ משימה חדשה</button>`}</div>` + (ZL.map(card).join("") || '<div class="empty">אין משימות. לחצו "+ משימה חדשה".</div>');
  $("#main").innerHTML = h;
}
function vList(title, L, emptyMsg) { $("#main").innerHTML = `<h1>${title}</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button></div>` + (L.sort((a, b) => rank(a) - rank(b)).map(card).join("") || `<div class="empty">${emptyMsg}</div>`); }
function card(t) {
  const si = ST.indexOf(t.status), ed = canEdit(t), mgr = isMgr(); const late = t.due && isOpen(t) && t.due < today();
  return `<div class="task ${t.status === "חסם" ? "blk" : ""} ${t.status === "הושלם" ? "done" : ""}"><div class="head"><div><div class="t">${t.focus ? '<span class="star">📌 </span>' : ""}${esc(t.title)}</div>
  <div class="meta">בצלאל ${esc(t.bld)} · ${esc(t.zone)} · ${esc(nameOf(t.owner))} · עדיפות ${esc(t.priority)}${t.due ? ` · <span style="${late ? "color:var(--red);font-weight:800" : ""}">יעד ${dmy(t.due)}</span>` : ""}${t.status === "חסם" && t.blockedAt ? ` · חסם מ-${dmy(t.blockedAt)}` : ""}</div>${t.notes ? `<div class="meta">${esc(t.notes)}</div>` : ""}</div><span class="st s${si}">${esc(t.status)}</span></div>
  ${ed ? `<div class="acts">${t.status !== "בטיפול" && t.status !== "הושלם" ? `<button data-set="${t.id}|בטיפול">בטיפול</button>` : ""}${t.status !== "הושלם" ? `<button data-set="${t.id}|הושלם">✓ הושלם</button>` : `<button data-set="${t.id}|פתוח">פתח מחדש</button>`}${t.status !== "חסם" && t.status !== "הושלם" ? `<button data-block="${t.id}" style="color:var(--red)">⛔ חסם לאמיל</button>` : ""}${mgr ? `<button data-focus="${t.id}">${t.focus ? "הסר ממוקד" : "📌 למוקד"}</button>` : ""}<button data-edit="${t.id}">עריכה</button></div>` : ""}</div>`;
}
/* ---------- מסך משתמשים (מנהלים) ---------- */
function vAdmin() {
  let h = `<h1>משתמשים והרשאות</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button></div>
  <div class="note">שלב 1: יוצרים לעובד משתמש (אימייל + סיסמה) ב-Firebase Console › Authentication › Add user.<br>שלב 2: כאן משייכים את אותו אימייל לתפקיד. ההרשאות נאכפות בשרת.</div>
  <div class="row2"><div class="fld"><label>אימייל</label><input id="aE" type="email" dir="ltr" placeholder="roi@example.com"></div><div class="fld"><label>תפקיד</label><select id="aP">${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}">${esc(p.name)} – ${esc(p.title)}</option>`).join("")}</select></div></div>
  <div class="act"><button class="pri" id="aAdd">שייך / עדכן</button></div><h2>משויכים (${ROSTER.length})</h2>`;
  h += ROSTER.map(r => `<div class="task"><div class="head"><div><div class="t">${esc(r.name)} <span class="sub">· ${esc(r.title)}</span></div><div class="meta" dir="ltr" style="text-align:right">${esc(r.id)}</div></div><span class="st ${r.role === "mgr" ? "s1" : "s0"}">${r.role === "mgr" ? "מנהל" : "גזרה"}</span></div>${r.id !== USER.email.toLowerCase() ? `<div class="acts"><button data-unassign="${esc(r.id)}" style="color:var(--red)">הסר שיוך</button></div>` : ""}</div>`).join("");
  $("#main").innerHTML = h;
  $("#aAdd").onclick = async () => { const em = $("#aE").value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(em)) return toast("אימייל לא תקין"); const p = PROFILES[$("#aP").value];
    try { await setDoc(doc(db, "roster", em), { ...p, profile: $("#aP").value }); toast("שויך"); $("#aE").value = ""; } catch (e) { toast("אין הרשאה"); } };
}
/* ---------- דיאלוגים ---------- */
function openDlg(h) { $("#dlgb").innerHTML = h; $("#dlg").showModal(); }
function editDlg(t, preset) {
  const isNew = !t; const myKeys = ME.role === "mgr" ? ALLKEYS : ME.keys;
  const [pb, pz] = (preset || myKeys[0]).split("|");
  t = t || { id: uid(), title: "", bld: pb, zone: pz, owner: USER.email.toLowerCase(), priority: "רגילה", status: "פתוח", notes: "", due: "", focus: false, created: today(), closedAt: "", blockedAt: "" };
  const blds = [...new Set(myKeys.map(k => k.split("|")[0]))];
  openDlg(`<h2>${isNew ? "משימה חדשה" : "עריכת משימה"}</h2>
  <div class="fld"><label>כותרת</label><input id="fT" value="${esc(t.title)}" placeholder="מה צריך לעשות"></div>
  <div class="row2"><div class="fld"><label>בניין</label><select id="fB" ${blds.length < 2 ? "disabled" : ""}>${blds.map(b => `<option value="${b}" ${t.bld === b ? "selected" : ""}>בצלאל ${b}</option>`).join("")}</select></div><div class="fld"><label>אזור</label><select id="fZ"></select></div></div>
  <div class="row2"><div class="fld"><label>אחראי</label><select id="fO"></select></div><div class="fld"><label>עדיפות</label><select id="fP">${PRI.map(p => `<option ${t.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select></div></div>
  <div class="row2"><div class="fld"><label>סטטוס</label><select id="fS">${ST.map(s => `<option ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></div><div class="fld"><label>יעד</label><input type="date" id="fD" value="${esc(t.due)}"></div></div>
  <div class="fld"><label>הערות שטח</label><textarea id="fN">${esc(t.notes)}</textarea></div>
  <div class="act"><button class="pri" id="fSave">שמור</button><button id="fCancel">ביטול</button>${isNew ? "" : `<button id="fDel" style="color:var(--red);margin-inline-start:auto">מחק</button>`}</div>`);
  const fillZ = () => { const b = $("#fB").value; $("#fZ").innerHTML = myKeys.filter(k => k.startsWith(b + "|")).map(k => k.split("|")[1]).map(z => `<option ${t.zone === z ? "selected" : ""}>${esc(z)}</option>`).join(""); fillO(); };
  const fillO = () => { const k = K($("#fB").value, $("#fZ").value); const c = ROSTER.filter(r => r.role === "mgr" || (r.keys || []).includes(k)); const def = c.some(r => r.id === t.owner) ? t.owner : (c.find(r => r.role !== "mgr") || c[0] || {}).id; $("#fO").innerHTML = c.map(r => `<option value="${esc(r.id)}" ${def === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join(""); };
  fillZ(); $("#fB").onchange = fillZ; $("#fZ").onchange = fillO; $("#fCancel").onclick = () => $("#dlg").close();
  if ($("#fDel")) $("#fDel").onclick = () => { if ($("#fDel").dataset.sure) { $("#dlg").close(); del(t.id); } else { $("#fDel").dataset.sure = 1; $("#fDel").textContent = "לחצו שוב למחיקה"; } };
  $("#fSave").onclick = () => { const title = $("#fT").value.trim(); if (!title) return $("#fT").focus(); const s = $("#fS").value;
    const n = { ...t, title, bld: $("#fB").value, zone: $("#fZ").value, owner: $("#fO").value || "", priority: $("#fP").value, status: s, due: $("#fD").value, notes: $("#fN").value.trim() };
    if (s === "הושלם" && t.status !== "הושלם") n.closedAt = today(); if (s !== "הושלם") n.closedAt = ""; if (s === "חסם" && t.status !== "חסם") n.blockedAt = today();
    $("#dlg").close(); put(n); toast("נשמר"); };
}
function msgDlg(title, text) {
  openDlg(`<h2>${title}</h2><div class="msg">${esc(text)}</div><div class="act"><button class="or" id="mCopy">העתק הודעה</button><a href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener"><button>וואטסאפ</button></a><button id="mClose">סגור</button></div>`);
  $("#mClose").onclick = () => $("#dlg").close();
  $("#mCopy").onclick = async e => { try { await navigator.clipboard.writeText(text); e.target.textContent = "הועתק ✓"; } catch (err) { e.target.textContent = "סמנו והעתיקו ידנית"; } };
}
const scopeLabel = () => isMgr() ? "בצלאל 3 ו-5" : vkeys().map(k => k.replace("|", " · ")).map(s => "בצלאל " + s).join(" | ");
function morning() {
  const v = viewer(), L = tasks.filter(canSee), o = L.filter(isOpen); let m = `☀️ *סטטוס בוקר – ${v.name}* (${dmy(today())})\n${scopeLabel()}\n`;
  const f = o.filter(t => t.focus); if (f.length) m += `\n📌 *מוקד:*\n` + f.map(t => "• " + t.title).join("\n") + "\n";
  const w = o.filter(t => t.status === "בטיפול" || t.priority === "גבוהה"); if (w.length) { const g = {}; for (const t of w) (g[`בצלאל ${t.bld} · ${t.zone}`] = g[`בצלאל ${t.bld} · ${t.zone}`] || []).push(t); m += `\n*היום:*`; for (const [k, ts] of Object.entries(g)) m += `\n${k}\n` + ts.map(t => "• " + t.title).join("\n"); m += "\n"; }
  const b = o.filter(t => t.status === "חסם"); m += `\n⛔ *חסמים:* ` + (b.length ? "\n" + b.map(t => `• ${t.title} (בצלאל ${t.bld} · ${t.zone})`).join("\n") : "אין");
  return m + `\n\nפתוחות: ${o.length}`;
}
function evening() {
  const v = viewer(), L = tasks.filter(canSee), td = today();
  const sec = (h, a) => a.length ? `\n${h} (${a.length})\n` + a.map(t => `• ${t.title}${isMgr() ? ` – בצלאל ${t.bld}` : ""}`).join("\n") + "\n" : "";
  const done = L.filter(t => t.closedAt === td), wip = L.filter(t => t.status === "בטיפול"), neu = L.filter(t => t.created === td && isOpen(t)), b = L.filter(t => t.status === "חסם");
  let m = `🌙 *סיכום ערב – ${v.name}* (${dmy(td)})\n${scopeLabel()}\n` + sec("✅ *הושלם:*", done) + sec("⏳ *בטיפול:*", wip) + sec("🆕 *נפתח היום:*", neu) + sec("⛔ *חסמים:*", b);
  if (!done.length && !wip.length && !neu.length && !b.length) m += "\nאין עדכונים היום.";
  return m;
}
/* ---------- נתוני פתיחה (מנהל לוחץ פעם אחת) ---------- */
async function seed() {
  const S = (title, bld, zone, o = {}) => ({ id: uid(), title, bld, zone, key: K(bld, zone), owner: "", priority: o.p || "רגילה", status: o.s || "פתוח", notes: o.n || "", due: o.d || "", focus: !!o.f, created: today(), updated: today(), closedAt: "", blockedAt: o.s === "חסם" ? today() : "" });
  const L = [
    S('תגבור צבעים – חלוקה לקומות 1, 4 ולממ"דים (היום 3 צבעים בקומה 2)', "3", "דירות", { p: "גבוהה", f: true, d: "2026-12-06" }),
    S("דירה 7 – ארונות לחדרי הרחצה", "3", "דירות", { p: "גבוהה", n: "האינסטלטור מחכה לארונות" }),
    S("דירה 6 – השלמת סניטריה כולל ברז", "3", "דירות"),
    S("דירה 8 – גרילים ופתחי מיזוג (לבדוק בשטח, לא לפי דיווח)", "3", "דירות", { p: "גבוהה" }),
    S("דירה 12 – נזילה בנקודת מים ליד מכונת הכביסה", "3", "דירות", { p: "גבוהה", n: "הרצף מחכה לתיקון" }),
    S("דירה 5 – מיון וצמצום חומרים, פינוי ואז ניקיון", "3", "דירות"),
    S("אביזרי קצה של אינטרפוצים – איסוף, סימון ואחסון נעול", "3", "דירות", { n: "נמצאו בדירה 4 פתוחה" }),
    S("דירה 10 – גמר חדר רחצה הורים + מזגן לפני צבע", "3", "דירות", { s: "חסם", n: "ממתין להחלטה" }),
    S("ארונות אמבטיה – מדידה ביום ב׳ 7.12", "3", 'ספקים ולו"ז', { p: "גבוהה", f: true, d: "2026-12-07", n: "שעה: 2:10 – לאימות. רוב הארונות ב-20.12" }),
    S("ארונות אמבטיה – שיחה עם דנה על קיצור זמני אספקה", "3", 'ספקים ולו"ז', { p: "גבוהה", f: true, d: "2026-12-06" }),
    S("כיורים ושיש קיסר – אספקה", "3", 'ספקים ולו"ז', { d: "2026-12-08" }),
    S("זהבי – חיפויי מטבח וכלים סניטריים", "3", 'ספקים ולו"ז', { d: "2026-12-08" }),
    S("חזי בנק – לקבל תשובה על מועדי אספקה", "3", 'ספקים ולו"ז', { s: "חסם", n: "אין תשובה עד 3.12" }),
    S("אלומיניום – רשימת חוסרים עם הפרויקטור + סיור", "3", 'ספקים ולו"ז'),
    S('זוויות אבן – סימון סטיות בחזיתות → החלטה 1.5 / 2 ס"מ', "3", 'ספקים ולו"ז', { f: true, n: "הייצור כבר החל" }),
    S("מעלית – הערות מכון התקנים", "3", "טופס 4"),
    S("מתזים מול פתחי מיזוג – הערות כיבוי אש (דירות 7, 8)", "3", "טופס 4"),
    S('מיזוג בממ"דים – השוואת תוכניות ומיפוי לכל דירה', "3", "טופס 4")];
  for (const t of L) { const r = ROSTER.find(r => r.role !== "mgr" && r.profile !== "asad" && (r.keys || []).includes(t.key)); t.owner = r ? r.id : ""; }
  const b = writeBatch(db); L.forEach(t => b.set(doc(db, "tasks", t.id), t)); await b.commit(); toast("נטענו " + L.length + " משימות");
}
/* ---------- אירועים ---------- */
document.addEventListener("click", e => {
  const T = e.target.closest("button,[data-zone]"); if (!T) return; const d = T.dataset;
  if (T.id === "logout") return signOut(auth);
  if (T.id === "admin") { F.panel = "admin"; return render(); }
  if (T.id === "seed") { T.disabled = true; return seed().catch(() => toast("אין הרשאה")); }
  if (d.act) { if (d.act === "morning") msgDlg("☀️ סטטוס בוקר", morning()); else if (d.act === "evening") msgDlg("🌙 סיכום ערב", evening()); else F.panel = F.panel === d.act ? "" : d.act; return render(); }
  if ("panelclose" in d) { F.panel = ""; return render(); }
  if (d.zone) { F.zone = F.zone === d.zone ? "" : d.zone; return render(); }
  if ("closezone" in d) { F.zone = ""; return render(); }
  if (d.tab) { F.zone = d.tab; return render(); }
  if (d.add) return editDlg(null, d.add);
  if (d.edit) return editDlg(tasks.find(t => t.id === d.edit));
  if (d.set) { const [id, s] = d.set.split("|"); const t = { ...tasks.find(x => x.id === id), status: s }; t.closedAt = s === "הושלם" ? today() : ""; return put(t); }
  if (d.block) { put({ ...tasks.find(x => x.id === d.block), status: "חסם", blockedAt: today() }); return toast("⛔ עלה לאמיל"); }
  if (d.focus) { const t = tasks.find(x => x.id === d.focus); return put({ ...t, focus: !t.focus }); }
  if (d.unassign) { if (T.dataset.sure) return deleteDoc(doc(db, "roster", d.unassign)).catch(() => toast("אין הרשאה")); T.dataset.sure = 1; T.textContent = "לחצו שוב לאישור"; }
});
document.addEventListener("change", e => { if (e.target.id === "viewAs") { F.view = e.target.value; F.zone = ""; F.panel = ""; render(); } });

/* ---------- הפעלה ---------- */
if (!configured) render();
else onAuthStateChanged(auth, async u => {
  USER = u; ME = null; tasks = []; unsub.forEach(x => x()); unsub = [];
  if (!u) return render();
  // קריאת הפרופיל של המשתמש מרשימת השיוכים
  unsub.push(onSnapshot(doc(db, "roster", u.email.toLowerCase()), s => {
    const had = !!ME; ME = s.exists() ? { id: s.id, ...s.data() } : null;
    if (ME && !had) { const keep = unsub.shift(); subscribe(); unsub.unshift(keep); }
    render();
  }, () => render()));
});
