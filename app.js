import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, GoogleAuthProvider, signInWithPopup, signInWithRedirect, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, onSnapshot, setDoc, updateDoc, arrayUnion, arrayRemove, deleteDoc, getDocs, query, where, writeBatch, deleteField, FieldPath } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { BLDS, ZONES, ST, PRI, K, ALLKEYS, DEFZ, DEFT, TKW, PROFILES, SUPER } from "./shared.js?v=15";
import { findDups, similarTo, pairKey } from "./dups.js?v=1";

const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const dmy = s => s ? s.slice(8, 10) + "." + s.slice(5, 7) : "";
const uid = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- מבנה הפרויקט ---------- */
let STRUCT = {}; // gz_meta/main.zones: { "3": [{ n, subs: [] }], ... }
const zonesOf = b => (STRUCT[b] && STRUCT[b].length) ? STRUCT[b].map(z => z.n) : DEFZ[b];
const allKeys = () => BLDS.flatMap(b => zonesOf(b).map(z => K(b, z)));
const isApt = z => z === "דירות";
function aptList(b) { const p = PROJ[LINKS[b]]; return p ? (p.floors || []).flatMap(f => f.apts.map(a => String(a.n))) : []; }
const subsOf = (b, z) => isApt(z) ? aptList(b) : (((STRUCT[b] || []).find(x => x.n === z) || {}).subs || []);
let TRADES = null;
const tradesList = () => (TRADES && TRADES.length) ? TRADES : DEFT;
function classify(text) { const t = String(text || ""); for (const [re, n] of TKW) if (re.test(t) && tradesList().includes(n)) return n; return ""; }
const subLabel = (z, sub) => !sub ? "" : isApt(z) ? "דירה " + sub : sub;

/* ---------- Firebase (פרויקט משותף עם סטטוס דירות: status-dirot) ---------- */
const ST_APT = ["לא התחיל", "בביצוע", "הושלם", "לא רלוונטי"];
const seg = s => String(s).replace(/[^A-Za-z0-9_\-]/g, c => "+" + c.charCodeAt(0).toString(16));
const cid = (pid, tid, a) => `${pid}~${tid}~${seg(a)}`;
const configured = !String(firebaseConfig.apiKey || "").includes("PASTE");
let auth, db, fbApp;
if (configured) {
  fbApp = initializeApp(firebaseConfig);
  auth = getAuth(fbApp);
  db = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
}

let USER = null, ME = null, ROSTER = [], tasks = [], unsub = [], F = { zone: "", panel: "", view: "", trade: "", sub: "", mode: "", tr: "" };
let ALLT = [], DUPIGN = {}, DUPSEL = {}, DUPALL = false, dupCache = null; // ALLT = כל המשימות כולל ממוזגות (dupOf); tasks = בלי הממוזגות
let RULES_ERR = false, LINKS = {}, PROJ = {}, CELLS = {}, PERR = {}, aptUnsub = [], MYPROJ = null, loginMsg = "";
const isMgr = () => ME && ME.role === "mgr" && !F.view;
const viewer = () => !F.view ? ME : F.view.startsWith("p:") ? { id: F.view, ...PROFILES[F.view.slice(2)] } : ROSTER.find(r => r.id === F.view);
const vkeys = () => (viewer() || {}).keys || [];
const canSee = t => isMgr() || (ME && ME.ctl && !F.view) || vkeys().includes(t.key);
const canEdit = t => !F.view && ME && (ME.role === "mgr" || ME.keys.includes(t.key));
const isOpen = t => t.status !== "הושלם";
const rank = t => (t.status === "חסם" ? 0 : 1) * 10 + (t.focus ? 0 : 1) * 5 + PRI.indexOf(t.priority);
const nameOf = em => (ROSTER.find(r => r.id === em) || {}).name || em || "";
const toast = m => { const d = document.createElement("div"); d.textContent = m; d.style.cssText = "position:fixed;bottom:84px;inset-inline:16px;margin:auto;max-width:420px;background:#0F172A;color:#fff;padding:10px 14px;border-radius:10px;z-index:20;text-align:center"; document.body.appendChild(d); setTimeout(() => d.remove(), 2400); };

/* ---------- כתיבה ---------- */
async function put(t) {
  t.updated = today(); t.key = K(t.bld, t.zone); t.updatedBy = USER.email;
  try { await setDoc(doc(db, "gz_tasks", t.id), t); } catch (e) { toast("אין הרשאה או אין חיבור – " + (e.code || "")); }
}
async function del(id) { try { await deleteDoc(doc(db, "gz_tasks", id)); } catch (e) { toast("אין הרשאה למחיקה"); } }

/* ---------- מינויים לנתונים ---------- */
function subscribe() {
  unsub.forEach(u => u()); unsub = [];
  unsub.push(onSnapshot(collection(db, "gz_roster"), s => { ROSTER = s.docs.map(d => ({ id: d.id, ...d.data() })); ME = ROSTER.find(r => r.id === USER.email.toLowerCase()) || ME; subTasks(); render(); }, e => console.warn(e)));
  unsub.push(onSnapshot(doc(db, "gz_meta", "main"), s => { const md = s.exists() ? s.data() : {}; LINKS = md.links || {}; DUPIGN = md.dupIgnore || {}; STRUCT = md.zones || {}; TRADES = md.trades || null; subApts(); render(); }, e => console.warn(e)));
  subTasks(); subPlan();
}
let taskUnsub = null, taskSig = "", migrated = false;
async function migrateSubs() {
  if (migrated || !ME || ME.role !== "mgr") return;
  if (!tasks.length || (Object.keys(LINKS).length && !Object.keys(PROJ).length)) return; migrated = true;
  for (const t of tasks) {
    const up = {};
    if (isApt(t.zone) && !t.sub) { const m = String(t.title).match(/דירה\s*(\d+)/); if (m && aptList(t.bld).includes(m[1])) up.sub = m[1]; }
    if (t.trade === undefined) up.trade = classify(t.title + " " + (t.notes || ""));
    if (Object.keys(up).length) await updateDoc(doc(db, "gz_tasks", t.id), up).catch(e => console.warn(e));
  }
}
function subTasks() {
  const keys = ME.role === "mgr" || ME.ctl ? null : (ME.keys || []).slice(0, 30); const sig = keys ? keys.join(",") : "*";
  if (sig === taskSig && taskUnsub) return; if (taskUnsub) taskUnsub(); taskSig = sig;
  if (keys && !keys.length) { tasks = []; ALLT = []; taskUnsub = () => {}; return; }
  const onErr = e => toast("שגיאת הרשאות: " + e.code), redraw = () => { if (!$("#dlg").open) render(); };
  if (!keys) { taskUnsub = onSnapshot(collection(db, "gz_tasks"), s => { ALLT = s.docs.map(d => ({ ...d.data(), id: d.id })); tasks = ALLT.filter(t => !t.dupOf); migrateSubs(); redraw(); }, onErr); return; }
  const parts = {}; // מאזין נפרד לכל גזרה – תואם לכללי האבטחה
  const us = keys.map(k => onSnapshot(query(collection(db, "gz_tasks"), where("key", "==", k)), s => { parts[k] = s.docs.map(d => ({ ...d.data(), id: d.id })); ALLT = Object.values(parts).flat(); tasks = ALLT.filter(t => !t.dupOf); redraw(); }, onErr));
  taskUnsub = () => us.forEach(u => u());
}

/* ---------- תצוגה ---------- */
function viewOpts() {
  const seen = new Set(); let o = "";
  for (const r of ROSTER.filter(r => r.role !== "mgr")) { if (seen.has(r.profile + r.name)) continue; seen.add(r.profile + r.name); o += `<option value="${esc(r.id)}" ${F.view === r.id ? "selected" : ""}>צפה כ: ${esc(r.name)}</option>`; }
  for (const [k, p] of Object.entries(PROFILES)) if (p.role !== "mgr" && !ROSTER.some(r => r.profile === k)) o += `<option value="p:${k}" ${F.view === "p:" + k ? "selected" : ""}>צפה כ: ${esc(p.name)} (לא שויך)</option>`;
  return o;
}
function topbar() {
  if (!ME) { $("#me").innerHTML = ""; return; }
  let h = `<span class="pill ${ME.role === "mgr" ? "or" : ME.x ? "tl" : ""}">${esc(ME.name)} · ${esc(ME.title)}</span>`;
  if (ME.role === "mgr") h += `<select id="viewAs" style="width:auto;min-height:38px"><option value="">תמונת מצב מלאה</option>${viewOpts()}</select><button id="zonesBtn" style="min-height:38px">גזרות ואחראים</button><button id="admin" style="min-height:38px">משתמשים</button><button id="dupsBtn" style="min-height:38px">🔁 כפולות${dupGroups().length ? " (" + dupGroups().length + ")" : ""}</button>`;
  h += `<a href="../photo-notes/" target="_blank" rel="noopener" class="nlink" title="פתקי שטח עם תמונות – משם מעבירים הכול לגזרות בלחיצה">📝 Notesapp</a><button id="logout" style="min-height:38px">יציאה</button>`;
  $("#me").innerHTML = h;
}
function render() {
  topbar(); $("#bar").hidden = !ME;
  if (!configured) return vSetup();
  if (!USER) return vLogin();
  if (!ME) return vPending();
  document.querySelectorAll(".bar button").forEach(b => b.classList.toggle("on", b.dataset.act === F.panel));
  const mine = tasks.filter(canSee);
  if (F.panel === "dups") { if (isMgr()) return vDups(); F.panel = ""; }
  if (F.panel === "blocks") return vList("⛔ חסמים פתוחים – עולים לאמיל היום", mine.filter(t => t.status === "חסם"), "אין חסמים פתוחים.");
  if (F.panel === "focus") return vList("📌 משימות המוקד של אמיל", mine.filter(t => t.focus && isOpen(t)), "עוד לא נקבעו משימות מוקד.");
  if (F.panel === "chat") return renderChat();
  if (F.panel === "loz") return vPlan();
  if (F.panel === "admin") return vAdmin();
  if (F.panel === "zones") return vZones();
  if (F.panel.startsWith("apt")) return vStatus(F.panel.slice(3));
  return isMgr() ? vMgr() : vZone(mine);
}
function vSetup() { $("#main").innerHTML = `<h1>נדרשת הגדרה</h1><div class="note">הקובץ firebase-config.js עדיין לא מולא. ראו "מדריך הקמה", שלב 3.</div>`; }
function vLogin() {
  $("#main").innerHTML = `<h1>כניסה</h1><p class="sub">אותה כניסה כמו באפליקציית "סטטוס דירות". בלי סיסמה.</p>
  <div style="max-width:420px"><div class="act"><button class="pri" id="lG" style="width:100%">כניסה עם Google</button></div>
  <p class="sub" style="margin:18px 0 6px">או קישור כניסה למייל:</p>
  <form id="lf"><div class="fld"><input id="lE" type="email" autocomplete="email" inputmode="email" dir="ltr" placeholder="name@example.com" required></div>
  <div class="act"><button class="or" type="submit">שלחו לי קישור כניסה</button></div></form>
  ${loginMsg ? `<div class="note">${esc(loginMsg)}</div>` : ""}</div>
  <p class="sub" style="margin-top:20px">טיפ: אחרי הכניסה – "הוסף למסך הבית" (אייפון: כפתור השיתוף ב-Safari; אנדרואיד: תפריט ⋮ ב-Chrome).</p>`;
  $("#lG").onclick = async () => { const pr = new GoogleAuthProvider(); pr.setCustomParameters({ prompt: "select_account" });
    try { await signInWithPopup(auth, pr); } catch (e) { if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") await signInWithRedirect(auth, pr); else if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") toast("הכניסה נכשלה (" + (e.code || "") + ")"); } };
  $("#lf").onsubmit = async e => { e.preventDefault(); const em = $("#lE").value.trim().toLowerCase();
    try { await sendSignInLinkToEmail(auth, em, { url: location.origin + location.pathname, handleCodeInApp: true }); try { localStorage.setItem("bstat-em", em); } catch (x) {} loginMsg = `נשלח קישור ל-${em}. פתחו את המייל באותו מכשיר ולחצו על הקישור (בדקו גם בספאם).`; render(); }
    catch (err) { toast("השליחה נכשלה – בדקו את האימייל"); } };
}
function vPending() { if (RULES_ERR) { $("#main").innerHTML = `<h1>חסרים כללי אבטחה</h1><div class="note">השרת חוסם את הגישה כי בלוק הכללים של הגזרות עוד לא הודבק ב-Firebase (פרויקט status-dirot › Firestore › Rules). אחרי שמדביקים ולוחצים Publish – מרעננים את הדף.</div><div class="act"><button onclick="location.reload()">רענון</button></div>`; return; }
  $("#main").innerHTML = `<h1>ממתין לשיוך</h1><div class="note">נכנסתם כ-<b dir="ltr">${esc(USER.email)}</b>, אבל עדיין לא שויכתם לגזרה. בקשו מעידן לשייך את האימייל הזה במסך "משתמשים" (חייב להיות אותו אימייל שאיתו נכנסתם).</div><div class="act"><button id="logout2">יציאה</button></div>`; $("#logout2").onclick = () => signOut(auth); }
function kpis(L) { const o = L.filter(isOpen); return `<div class="kpis"><div class="kpi"><b>${o.length}</b><span>משימות פתוחות</span></div><div class="kpi red"><b>${L.filter(t => t.status === "חסם").length}</b><span>חסמים לאמיל</span></div><div class="kpi or"><b>${o.filter(t => t.focus).length}</b><span>משימות מוקד</span></div><div class="kpi"><b>${L.filter(t => t.closedAt === today()).length}</b><span>הושלמו היום</span></div></div>`; }
function ownersOf(key) { const seen = new Set(); return ROSTER.filter(r => r.role !== "mgr" && (r.keys || []).includes(key)).filter(r => !seen.has(r.name) && seen.add(r.name)); }
function ownerFor(b, z) { const o = ownersOf(K(b, z)); return o.length ? o.map(r => r.name).join(", ") : "⚠️ ללא אחראי"; }
function aptRow(b) { const p = PROJ[LINKS[b]]; let t = "";
  if (p) { let d = 0, r = 0; for (const x of p.trades || []) { const st = aptStats(p, x); d += st.done; r += st.rel; } t = r ? Math.round(d * 100 / r) + "%" : ""; }
  return `<div class="zone aptz" data-status="${b}"><div><b>📊 סטטוס דירות</b><div class="who">לפי מקצוע · ${LINKS[b] ? "מקושר" : "לא מקושר"}</div></div><div class="n">${t}</div><div class="b"></div></div>`; }
function vMgr() {
  const L = tasks; let h = `<h1>תמונת מצב – בצלאל 3 ו-5</h1><p class="sub">${esc(ME.desc)}</p><div class="act"><button class="wa big" data-chat="">💬 הכנסת משימות</button><button class="or big" data-add="3|דירות">＋ טופס משימה</button><button class="big" data-lozp="1">📅 לו"ז השבוע</button></div>` + kpis(L);
  if (!L.length) h += `<div class="note">אין עדיין משימות. <button id="seed" class="or" style="margin-inline-start:8px">טען נתוני פתיחה</button></div>`;
  const bl = L.filter(t => t.status === "חסם").sort((a, b) => (a.blockedAt || "").localeCompare(b.blockedAt || ""));
  if (bl.length) h += `<h2>⛔ חסמים – לטיפול אמיל היום</h2>` + bl.map(card).join("");
  h += `<h2>אזורים</h2><div class="board">` + BLDS.map(b => `<div class="bld"><h3>בצלאל ${b}</h3>${aptRow(b)}${[...new Set([...zonesOf(b), ...L.filter(t => t.bld === b).map(t => t.zone)])].map(z => { const zt = L.filter(t => t.key === K(b, z)); const o = zt.filter(isOpen).length, k = zt.filter(t => t.status === "חסם").length; const x = z === 'ספקים ולו"ז' || z === "טופס 4";
    return `<div class="zone ${x ? "x" : ""}" data-zone="${esc(K(b, z))}"><div><b>${esc(z)}</b><div class="who">${esc(ownerFor(b, z))}${zonePct(L, K(b, z)) !== null ? ` · <span class="pct">${zonePct(L, K(b, z))}% הושלם</span>` : ""}</div></div><div class="n">${o}</div><div class="b">${k ? k + " חסמים" : ""}</div><button class="addz" data-add="${esc(K(b, z))}" aria-label="משימה חדשה ב${esc(z)}">＋</button></div>`; }).join("")}</div>`).join("") + `</div>`;
  h += teamBox();
  if (F.zone) { const [b, z] = F.zone.split("|"); h += `<h2 id="zl">בצלאל ${b} · ${esc(z)}${F.sub ? " · " + esc(subLabel(z, F.sub)) : ""}</h2><div class="act" style="margin:0 0 10px"><button class="wa" data-chat="${esc(F.zone + "|" + F.sub)}">💬 הכנסת משימות</button><button class="or" data-add="${esc(F.zone)}">＋ טופס</button><button data-closezone>סגור</button></div>` + zoneBody(L, F.zone); }
  $("#main").innerHTML = h; if (F.zone) document.getElementById("zl")?.scrollIntoView({ behavior: "smooth" });
}
function vZone(L) {
  const v = viewer(); const ks = v.keys || []; if (!ks.includes(F.zone)) { F.zone = ks[0] || ""; F.sub = ""; }
  if (!ks.length) { $("#main").innerHTML = `<h1>${esc(v.name)}</h1><div class="note">עדיין לא שויכו ${F.view ? "לו" : "לך"} גזרות. ${F.view ? 'משייכים במסך "גזרות ואחראים".' : "בקשו מעידן לשייך."}</div>`; return; }
  const multiB = new Set(ks.map(k => k.split("|")[0])).size > 1;
  let h = (F.view ? `<div class="note">מצב צפייה: כך ${esc(v.name)} רואה את האפליקציה. עריכה כבויה.</div>` : "") + `<h1>${esc(v.name)} – ${esc(v.title)}</h1><p class="sub">${esc(v.desc)}</p>` + kpis(L);
  const bs = [...new Set(ks.map(k => k.split("|")[0]))];
  h += `<div class="act" style="margin:6px 0 0">${bs.map(b => `<button data-status="${b}">📊 סטטוס דירות${bs.length > 1 ? " · בצלאל " + b : ""}</button>`).join("")}</div>`;
  h += `<div class="tabs">${ks.map(k => { const [b, z] = k.split("|"); const n = L.filter(t => t.key === k && isOpen(t)).length; return `<button class="${F.zone === k ? "on" : ""}" data-tab="${esc(k)}">${multiB ? "בצלאל " + b + " · " : ""}${esc(z)} (${n})</button>`; }).join("")}</div>`;
  const ZL = zoneTasks(L, F.zone); const [zb, zz] = F.zone.split("|");
  h += `<div class="act" style="margin:0 0 12px">${F.view ? "" : `<button class="wa big" data-chat="${esc(F.zone + "|" + F.sub)}">💬 הכנסת משימות${F.sub ? " · " + esc(subLabel(zz, F.sub)) : ""}</button><button class="big" data-lozp="1">📅 לו"ז</button><button class="or big" data-add="${esc(F.zone)}">＋ משימה חדשה ב${esc(F.sub ? subLabel(zz, F.sub) : zz || "")}</button>`}</div>` + zoneBody(L, F.zone);
  $("#main").innerHTML = h;
}
/* ---------- משימות כפולות (מנהל) ---------- */
function dupGroups() {
  if (!ME || ME.role !== "mgr") return [];
  if (dupCache && dupCache.src === tasks && dupCache.ign === DUPIGN && dupCache.all === DUPALL) return dupCache.g;
  const g = findDups(DUPALL ? tasks : tasks.filter(isOpen), DUPIGN); dupCache = { src: tasks, ign: DUPIGN, all: DUPALL, g }; return g;
}
function dupHint(t, pool) { const sm = similarTo(t, pool); return sm.length ? `<div class="meta" style="color:#B45309;font-weight:600">⚠️ דומה ל: ${sm.map(x => esc(x.t.title)).join(", ")}. אפשר "הסר", או לשמור בכל זאת.</div>` : ""; }
const DUP_F = [["bld", "בניין", t => "בצלאל " + t.bld], ["zone", "גזרה", t => t.zone], ["sub", "תת-גזרה", t => subLabel(t.zone, t.sub)], ["trade", "מקצוע", t => t.trade || ""], ["owner", "אחראי", t => nameOf(t.owner) || "ללא אחראי"],
  ["status", "סטטוס", t => t.status], ["due", "יעד", t => dmy(t.due)], ["created", "נוצרה", t => dmy(t.created)], ["photos", "תמונות", t => String((t.photos || []).length)], ["plan", 'לו"ז', t => planOf(t, t.week) ? "שבוע " + dmy(t.week) : ""]];
const dupInfo = t => (t.owner ? 2 : 0) + (t.trade ? 1 : 0) + ((t.photos || []).length ? 2 : 0) + (planOf(t, t.week) ? 2 : 0) + (t.notes ? 1 : 0) + (t.due ? 1 : 0);
const dupAge = t => t.at || Date.parse(t.created || "2100-01-01");
const dupDefault = L => L.slice().sort((a, b) => dupInfo(b) - dupInfo(a) || dupAge(a) - dupAge(b))[0].id;
function vDups() {
  const y = window.scrollY, G = dupGroups();
  let h = `<h1>🔁 משימות כפולות (${G.length} קבוצות)</h1><p class="sub">משימות שנראות כפולות באותו בניין. בוחרים איזו להשאיר ולוחצים "מזג", או מסמנים "לא כפולות". שום דבר לא משתנה בלי לחיצה ואישור.</p>
  <div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button><button data-dupall>${DUPALL ? "רק משימות פתוחות" : "כולל משימות סגורות"}</button></div>`;
  if (!G.length) h += `<div class="empty">לא נמצאו משימות כפולות.</div>`;
  for (const g of G) {
    const L = g.ids.map(id => tasks.find(t => t.id === id)).filter(Boolean); if (L.length < 2) continue;
    const gk = L.map(t => t.id).sort().join(",");
    if (!L.some(t => t.id === DUPSEL[gk])) DUPSEL[gk] = dupDefault(L);
    const diff = Object.fromEntries(DUP_F.map(([k, , f]) => [k, new Set(L.map(f)).size > 1]));
    h += `<div class="task dupg"><div class="meta">דמיון ${Math.round(g.score * 100)}% · ${L.length} משימות</div>` + L.map(t => { const on = DUPSEL[gk] === t.id;
      return `<label class="dupt ${on ? "on" : ""}"><input type="radio" name="dk${esc(gk)}" data-dupkeep="${esc(gk)}|${esc(t.id)}" ${on ? "checked" : ""}><span><span class="t">${esc(t.title)}</span>
      <span class="meta">${DUP_F.map(([k, l, f]) => `<span class="${diff[k] ? "dd" : ""}">${l}: ${esc(f(t) || "—")}</span>`).join(" · ")}</span>${t.notes ? `<span class="meta">${esc(String(t.notes).slice(0, 120))}${String(t.notes).length > 120 ? "…" : ""}</span>` : ""}
      <span class="meta keep">${on ? "✓ זו תישאר" : "להשאיר את זו"}</span></span></label>`; }).join("") +
      `<div class="acts"><button class="or" data-dupmerge="${esc(gk)}">מזג</button><button data-dupign="${esc(gk)}">לא כפולות</button></div></div>`;
  }
  const M = ALLT.filter(t => t.dupOf).sort((a, b) => (b.mergedAt || 0) - (a.mergedAt || 0)).slice(0, 20);
  if (M.length) h += `<h2>מוזגו לאחרונה</h2>` + M.map(t => { const k = ALLT.find(x => x.id === t.dupOf);
    return `<div class="task"><div class="t">${esc(t.title)}</div><div class="meta">מוזגה לתוך: ${esc(k ? k.title : "משימה שנמחקה")}${t.mergedAt ? " · " + new Date(t.mergedAt).toLocaleDateString("he-IL") : ""}</div><div class="acts"><button data-dupundo="${esc(t.id)}">בטל מיזוג</button></div></div>`; }).join("");
  const I = Object.keys(DUPIGN);
  if (I.length) h += `<h2>סומנו "לא כפולות"</h2>` + I.map(k => { const [a, b] = k.split("|").map(id => ALLT.find(t => t.id === id));
    return `<div class="task"><div class="meta">${esc(a ? a.title : "(נמחקה)")} ⟷ ${esc(b ? b.title : "(נמחקה)")}</div><div class="acts"><button class="sm" data-dupunig="${esc(k)}">בטל סימון</button></div></div>`; }).join("");
  $("#main").innerHTML = h; window.scrollTo(0, y);
}
function undoToast(msg, fn) {
  const d = document.createElement("div"); d.style.cssText = "position:fixed;bottom:84px;inset-inline:16px;margin:auto;max-width:420px;background:#0F172A;color:#fff;padding:10px 14px;border-radius:10px;z-index:20;display:flex;gap:10px;align-items:center;justify-content:space-between";
  d.innerHTML = `<span>${esc(msg)}</span>`; const b = document.createElement("button"); b.textContent = "בטל"; b.style.cssText = "min-height:34px;font-size:14px"; b.onclick = () => { d.remove(); fn(); }; d.appendChild(b);
  document.body.appendChild(d); setTimeout(() => d.remove(), 10000);
}
const SORD = { "פתוח": 1, "בטיפול": 2, "חסם": 3 };
async function mergeGroup(gk) {
  const ids = gk.split(","), keepId = DUPSEL[gk] || ids[0];
  const keep = tasks.find(t => t.id === keepId), others = ids.filter(id => id !== keepId).map(id => tasks.find(t => t.id === id)).filter(Boolean);
  if (!keep || !others.length) return toast("הקבוצה השתנתה – נסו שוב");
  if (!confirm(`למזג ${others.length === 1 ? "משימה אחת" : others.length + " משימות"} לתוך "${keep.title}"?\n\nלמשימה שנשארת יתווספו התמונות, ההערות והשיבוץ בלו"ז, וגם אחראי, מקצוע ויעד אם חסרים לה.\nהכפולות לא יימחקו: הן יסומנו כממוזגות ויוסתרו מהרשימות. אפשר לבטל.`)) return;
  const all = [keep, ...others], up = {};
  const ph = [...new Set(all.flatMap(t => t.photos || []))]; if (ph.length !== (keep.photos || []).length) up.photos = ph;
  let notes = String(keep.notes || "").trim();
  for (const o of others) { const n = String(o.notes || "").trim(); const add = ["מוזג מ: " + o.title]; if (n && !notes.includes(n)) add.push(n); notes = (notes ? notes + "\n" : "") + add.join("\n"); }
  up.notes = notes;
  for (const f of ["owner", "trade", "due"]) if (!keep[f]) { const v = others.find(o => o[f]); if (v) up[f] = v[f]; }
  if (!keep.sub) { const v = others.find(o => o.sub && o.key === keep.key); if (v) up.sub = v.sub; }
  const pi = all.map(t => PRI.indexOf(t.priority)).filter(i => i >= 0); if (pi.length && PRI[Math.min(...pi)] !== keep.priority) up.priority = PRI[Math.min(...pi)];
  if (!keep.focus && others.some(o => o.focus)) up.focus = true;
  const open = all.filter(isOpen);
  if (open.length) { const best = open.reduce((a, b) => (SORD[b.status] || 0) > (SORD[a.status] || 0) ? b : a);
    if (best.status !== keep.status) { up.status = best.status; up.closedAt = ""; if (best.status === "חסם") up.blockedAt = best.blockedAt || today(); } }
  let plan = planOf(keep, keep.week) ? { week: keep.week, days: planOf(keep, keep.week).slice() } : null, planCh = false;
  for (const o of others) { const op = planOf(o, o.week); if (!op) continue;
    if (!plan) { plan = { week: o.week, days: op.slice() }; planCh = true; }
    else if (plan.week === o.week) { const nd = plan.days.map((v, i) => !!(v || op[i])); if (nd.some((v, i) => v !== !!plan.days[i])) { plan.days = nd; planCh = true; } } }
  if (planCh) { up.week = plan.week; up.days = plan.days; }
  up.updated = today(); up.updatedBy = USER.email;
  try { await updateDoc(doc(db, "gz_tasks", keep.id), up); } catch (e) { return toast("המיזוג נכשל – " + (e.code || "אין חיבור")); }
  const me = USER.email.toLowerCase(), at = Date.now(), done = [];
  for (const o of others) {
    try { await updateDoc(doc(db, "gz_tasks", o.id), { status: "הושלם", closedAt: today(), prevStatus: o.status || "פתוח", dupOf: keep.id, mergedBy: me, mergedAt: at, updated: today(), updatedBy: USER.email }); done.push(o.id); }
    catch (e) { toast("חלק מהמיזוג נכשל – " + (e.code || "אין חיבור")); }
  }
  delete DUPSEL[gk];
  if (done.length) undoToast(`מוזגו ${done.length} לתוך "${keep.title}"`, () => undoMerge(done));
}
async function undoMerge(ids) {
  let n = 0;
  for (const id of ids) { const t = ALLT.find(x => x.id === id); if (!t || !t.dupOf) continue; const ps = t.prevStatus || "פתוח";
    try { await updateDoc(doc(db, "gz_tasks", id), { status: ps, closedAt: ps === "הושלם" ? (t.closedAt || today()) : "", dupOf: deleteField(), prevStatus: deleteField(), mergedBy: deleteField(), mergedAt: deleteField(), updated: today(), updatedBy: USER.email }); n++; }
    catch (e) { toast("הביטול נכשל – " + (e.code || "אין חיבור")); } }
  if (n) toast(n === 1 ? "המשימה חזרה לרשימות" : `${n} משימות חזרו לרשימות`);
}
async function ignoreGroup(gk) {
  const ids = gk.split(","); if (!confirm(`לסמן את ${ids.length} המשימות האלה כ"לא כפולות"?\nהן לא יוצגו כאן שוב כקבוצה. אפשר לבטל את הסימון בתחתית המסך.`)) return;
  const me = USER.email.toLowerCase(), at = Date.now(), m = {};
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) m[pairKey(ids[i], ids[j])] = { by: me, at };
  try { await setDoc(doc(db, "gz_meta", "main"), { dupIgnore: m }, { merge: true }); delete DUPSEL[gk]; toast("סומן"); } catch (e) { toast("אין הרשאה או אין חיבור"); }
}
async function unignorePair(k) { try { await updateDoc(doc(db, "gz_meta", "main"), new FieldPath("dupIgnore", k), deleteField()); toast("הסימון בוטל"); } catch (e) { toast("אין הרשאה או אין חיבור"); } }

function vList(title, L, emptyMsg) { $("#main").innerHTML = `<h1>${title}</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button></div>` + (L.sort((a, b) => rank(a) - rank(b)).map(card).join("") || `<div class="empty">${emptyMsg}</div>`); }
function card(t) {
  const si = ST.indexOf(t.status), ed = canEdit(t), mgr = isMgr(); const late = t.due && isOpen(t) && t.due < today();
  return `<div class="task ${t.status === "חסם" ? "blk" : ""} ${t.status === "הושלם" ? "done" : ""}"><div class="head"><div><div class="t">${t.focus ? '<span class="star">📌 </span>' : ""}${esc(t.title)}</div>
  <div class="meta">בצלאל ${esc(t.bld)} · ${esc(t.zone)}${t.sub ? " · <b>" + esc(subLabel(t.zone, t.sub)) + "</b>" : ""}${t.trade ? ` · <span class="trd">${esc(t.trade)}</span>` : ""} · ${esc(nameOf(t.owner))} · עדיפות ${esc(t.priority)}${t.due ? ` · <span style="${late ? "color:var(--red);font-weight:800" : ""}">יעד ${dmy(t.due)}</span>` : ""}${t.status === "חסם" && t.blockedAt ? ` · חסם מ-${dmy(t.blockedAt)}` : ""}</div>${t.notes ? `<div class="meta">${esc(t.notes)}</div>` : ""}</div><span class="st s${si}">${esc(t.status)}</span></div><div class="badges">${t.photos && t.photos.length ? `<button class="phb" data-cphoto="${esc(t.photos[0])}">📷 ${t.photos.length}</button>` : ""}${planBadge(t)}</div>
  ${ed ? `<div class="acts">${t.status !== "בטיפול" && t.status !== "הושלם" ? `<button data-set="${t.id}|בטיפול">בטיפול</button>` : ""}${t.status !== "הושלם" ? `<button data-set="${t.id}|הושלם">✓ הושלם</button>` : `<button data-set="${t.id}|פתוח">פתח מחדש</button>`}${t.status !== "חסם" && t.status !== "הושלם" ? `<button data-block="${t.id}" style="color:var(--red)">⛔ חסם לאמיל</button>` : ""}${mgr ? `<button data-focus="${t.id}">${t.focus ? "הסר ממוקד" : "📌 למוקד"}</button>` : ""}<button data-edit="${t.id}">עריכה</button></div>` : ""}</div>`;
}

function zoneTasks(L, key) { return L.filter(t => t.key === key && (!F.sub || t.sub === F.sub) && (!F.tr || (t.trade || "") === F.tr)).sort((a, b) => rank(a) - rank(b) || isOpen(b) - isOpen(a)); }
const tState = L => !L.length ? -1 : L.every(t => !isOpen(t)) ? 3 : L.some(t => t.status === "חסם") ? 2 : L.some(t => t.status === "בטיפול") ? 1 : 0;
const TS_LBL = ["פתוח", "בטיפול", "חסם", "הושלם"];
function zonePct(L, key) { const z = L.filter(t => t.key === key); return z.length ? Math.round(z.filter(t => !isOpen(t)).length * 100 / z.length) : null; }
function modeBar(L, key) {
  const z = L.filter(t => t.key === key);
  return `<div class="tabs mode"><button class="${F.mode === "status" ? "" : "on"}" data-mode="">📋 משימות</button><button class="${F.mode === "status" ? "on" : ""}" data-mode="status">📊 סטטוס האזור</button>${F.tr ? `<button class="on tl" data-tr="">מקצוע: ${esc(F.tr)} ✕</button>` : ""}</div>`;
}
function zoneMatrix(L, key) {
  const [b, z] = key.split("|"); const ZT = L.filter(t => t.key === key);
  const order = tradesList(); const cols = [...new Set(ZT.map(t => t.trade || ""))].sort((a, c) => (a === "" ? 999 : order.indexOf(a) < 0 ? 500 : order.indexOf(a)) - (c === "" ? 999 : order.indexOf(c) < 0 ? 500 : order.indexOf(c)));
  if (!ZT.length) return '<div class="empty">אין עדיין משימות באזור – הסטטוס ייבנה אוטומטית מהמשימות שיתווספו, לפי המקצוע של כל משימה.</div>';
  const subs = subsOf(b, z); const rows = [...(ZT.some(t => !t.sub || !subs.includes(t.sub)) ? [""] : []), ...subs];
  const tot = c => { const x = ZT.filter(t => (t.trade || "") === c); return `${x.filter(t => !isOpen(t)).length}/${x.length}`; };
  let h = `<div class="lg">${TS_LBL.map((n, i) => `<span><i class="z${i}"></i>${n}</span>`).join("")}<span><i class="zn"></i>אין משימות</span></div><div class="mx"><table><thead><tr><th>${isApt(z) ? "דירה" : "תת-גזרה"}</th>${cols.map(c => `<th><span>${esc(c || "ללא מקצוע")}</span><small>${tot(c)}</small></th>`).join("")}</tr></thead><tbody>`;
  for (const r of rows) {
    const inRow = t => r === "" ? (!t.sub || !subs.includes(t.sub)) : t.sub === r;
    h += `<tr><td><b>${esc(r === "" ? "כללי" : subLabel(z, r))}</b></td>` + cols.map(c => { const x = ZT.filter(t => inRow(t) && (t.trade || "") === c), st = tState(x), o = x.filter(isOpen).length;
      return `<td>${st < 0 ? '<i class="zn"></i>' : `<button class="zc z${st}" data-zcell="${esc(r + "§" + c)}" title="${esc(TS_LBL[st])}">${o || "✓"}</button>`}</td>`; }).join("") + `</tr>`;
  }
  return h + `</tbody></table></div><p class="sub">העמודות נבנות לבד לפי המקצועות של המשימות באזור. לחיצה על תא מציגה את המשימות שלו.</p>`;
}
function zoneBody(L, key) { return modeBar(L, key) + (F.mode === "status" ? zoneMatrix(L, key) : subBar(L, key) + aptStrip(...key.split("|")) + (zoneTasks(L, key).map(card).join("") || '<div class="empty">אין משימות כאן.</div>')); }
function aptPct(b, a) { const p = PROJ[LINKS[b]]; if (!p) return null; let d = 0, r = 0; for (const x of p.trades || []) { const v = cellOf(p, x.id, a).s; if (v === 3) continue; r++; if (v === 2) d++; } return r ? [d, r] : null; }
function subBar(L, key) {
  const [b, z] = key.split("|"); const subs = subsOf(b, z); if (!subs.length) return "";
  const n = sub => L.filter(t => t.key === key && isOpen(t) && (sub === "" || t.sub === sub)).length;
  return `<div class="tabs subs"><button class="${F.sub ? "" : "on"}" data-sub="">הכול (${n("")})</button>${subs.map(x => { const c = n(x), pc = isApt(z) ? aptPct(b, x) : null;
    return `<button class="${F.sub === x ? "on" : ""}" data-sub="${esc(x)}">${esc(subLabel(z, x))}${c ? ` <b class="cnt">${c}</b>` : ""}${pc ? ` <small class="pc ${pc[0] === pc[1] ? "full" : ""}">${pc[0]}/${pc[1]}</small>` : ""}</button>`; }).join("")}</div>`;
}
function aptStrip(b, z) {
  if (!isApt(z) || !F.sub) return ""; const p = PROJ[LINKS[b]]; if (!p) return "";
  return `<div class="strip"><div class="sub">סטטוס דירה ${esc(F.sub)} לפי מקצוע (מסונכרן עם סטטוס דירות)${(p.trades || []).some(t => aptCanEdit(p, t)) ? " – לחיצה מחליפה סטטוס" : ""}:</div><div class="chips">${(p.trades || []).map(t => { const v = cellOf(p, t.id, F.sub).s, ed = aptCanEdit(p, t);
    return `<button class="tchip a${v}" ${ed ? `data-aptc="${esc(b + "|" + t.id + "|" + F.sub)}"` : "disabled"} title="${ST_APT[v]}">${esc(t.name)}</button>`; }).join("")}</div></div>`;
}
function teamBox() {
  const rows = Object.entries(PROFILES).filter(([k]) => k !== "idan").map(([k, p]) => {
    const rs = ROSTER.filter(r => r.profile === k); const keys = rs.length ? [...new Set(rs.flatMap(r => r.keys || []))] : [];
    const zones = p.role === "mgr" ? "כל הגזרות" : keys.length ? keys.map(x => x.replace("|", " · ")).join(" | ") : "—";
    const open = tasks.filter(t => isOpen(t) && rs.some(r => r.id === t.owner)).length;
    return `<div class="tm ${rs.length ? "" : "miss"}"><div><b>${esc(p.name)}</b> <span class="sub">${esc(p.title)}</span><div class="meta">${rs.length ? esc(zones) : "⚠️ לא שויך אימייל – לא יכול להיכנס"}</div></div><div class="n">${open}</div><button data-viewas="${esc(rs[0] ? rs[0].id : "p:" + k)}">צפה</button></div>`; }).join("");
  return `<h2>הצוות <span class="sub">(משימות פתוחות לכל אחד)</span></h2><div class="team">${rows}</div>`;
}
const samePerson = em => { const r = ROSTER.find(x => x.id === em); return r ? ROSTER.filter(x => x.profile === r.profile && x.name === r.name) : [{ id: em }]; };
async function setZones(b, list) { try { await setDoc(doc(db, "gz_meta", "main"), { zones: { [b]: list } }, { merge: true }); } catch (e) { toast("אין הרשאה"); } }
const zlist = b => (STRUCT[b] && STRUCT[b].length) ? STRUCT[b].map(z => ({ n: z.n, subs: z.subs || [] })) : DEFZ[b].map(n => ({ n, subs: [] }));
function vZones() {
  let h = `<h1>גזרות ואחראים</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button></div>
  <h2>מקצועות</h2><div class="note">רשימת המקצועות שמהם נבנה סטטוס כל אזור. הבינה המלאכותית משייכת כל משימה למקצוע מהרשימה.</div>
  <div class="fld"><textarea id="trL" style="min-height:70px">${esc(tradesList().join(", "))}</textarea></div><div class="act"><button data-trsave="1">שמור מקצועות</button></div>
  <h2>גזרות</h2><div class="note">כאן מוסיפים גזרות ותתי-גזרות ומשייכים אחראים. אחראי רואה ועורך רק את הגזרות שלו. בגזרת "דירות" תתי-הגזרות הן הדירות עצמן, והן נמשכות אוטומטית מסטטוס דירות.</div>`;
  const people = ROSTER.filter(r => r.role !== "mgr");
  for (const b of BLDS) {
    h += `<h2>בצלאל ${b}</h2>`;
    for (const z of zlist(b)) {
      const key = K(b, z.n), own = people.filter(r => (r.keys || []).includes(key)), cnt = tasks.filter(t => t.key === key).length;
      h += `<div class="task zed"><div class="head"><div class="t">${esc(z.n)}</div>${cnt ? `<span class="sub">${cnt} משימות</span>` : `<button class="sm" data-zdel="${esc(key)}" style="color:var(--red)">מחק גזרה</button>`}</div>
      <div class="ulab">אחראים</div><div class="chips">${own.map(r => `<span class="pchip">${esc(r.name)} <small dir="ltr">${esc(r.id)}</small><button data-zrm="${esc(r.id + "§" + key)}" aria-label="הסר">✕</button></span>`).join("") || '<span class="sub">⚠️ אין אחראי</span>'}
      <select data-zadd="${esc(key)}" style="width:auto"><option value="">＋ הוסף אחראי…</option>${people.filter(r => !own.includes(r)).map(r => `<option value="${esc(r.id)}">${esc(r.name)} (${esc(r.id)})</option>`).join("")}</select></div>
      <div class="ulab">תתי-גזרות</div>${isApt(z.n) ? `<div class="sub">${aptList(b).length ? aptList(b).length + " דירות – מסונכרן מסטטוס דירות" : "קשרו את הבניין לסטטוס דירות במסך משתמשים"}</div>` :
      `<div class="row2"><div class="fld"><input data-zsubs="${esc(key)}" value="${esc(z.subs.join(", "))}" placeholder="למשל: קומה 1, קומה 2, חדר אשפה (מופרד בפסיקים)"></div><div><button data-zsave="${esc(key)}">שמור תתי-גזרות</button></div></div>`}</div>`;
    }
    h += `<div class="row2"><div class="fld"><input id="nz${b}" placeholder="שם גזרה חדשה בבצלאל ${b}"></div><div><button class="or" data-znew="${b}">＋ הוסף גזרה</button></div></div>`;
  }
  $("#main").innerHTML = h;
}
async function zAct(d, T) {
  if (d.znew) { const b = d.znew, n = $("#nz" + b).value.trim(); if (!n || n.includes("|")) return toast("שם לא תקין"); const L = zlist(b); if (L.some(z => z.n === n)) return toast("כבר קיימת"); L.push({ n, subs: [] }); await setZones(b, L); return toast("נוספה גזרה"); }
  if (d.zsave) { const [b, n] = d.zsave.split("|"); const v = document.querySelector(`[data-zsubs="${CSS.escape(d.zsave)}"]`).value; const L = zlist(b); const z = L.find(x => x.n === n); z.subs = [...new Set(v.split(/[,،\n]/).map(x => x.trim()).filter(Boolean))]; await setZones(b, L); return toast("נשמר"); }
  if (d.zdel) { if (!T.dataset.sure) { T.dataset.sure = 1; T.textContent = "לחצו שוב למחיקה"; return; } const [b, n] = d.zdel.split("|"); await setZones(b, zlist(b).filter(z => z.n !== n)); for (const r of ROSTER.filter(r => (r.keys || []).includes(d.zdel))) await updateDoc(doc(db, "gz_roster", r.id), { keys: arrayRemove(d.zdel) }).catch(() => {}); return toast("נמחקה"); }
  if (d.zrm) { const [em, key] = d.zrm.split("§"); try { for (const r of samePerson(em)) await updateDoc(doc(db, "gz_roster", r.id), { keys: arrayRemove(key) }); toast("הוסר"); } catch (e) { toast("אין הרשאה"); } return; }
}
async function setAptCell(b, tid, a) {
  const p = PROJ[LINKS[b]], t = p && (p.trades || []).find(x => x.id === tid); if (!t || !aptCanEdit(p, t)) return;
  const id = cid(p.id, t.id, a), prev = (CELLS[p.id] || {})[id] || null; const s = ((prev ? prev.s : 0) + 1) % 4;
  const next = { pid: p.id, tid: t.id, tn: t.name, apt: String(a), s, note: prev ? prev.note || "" : "", notes: prev && Array.isArray(prev.notes) ? prev.notes : [], at: Date.now(), by: USER.email.toLowerCase() };
  (CELLS[p.id] = CELLS[p.id] || {})[id] = next; render();
  try { await setDoc(doc(db, "projects", p.id, "cells", id), next); } catch (e) { toast("השמירה נכשלה – " + (e.code || "")); }
}
/* ---------- מסך משתמשים (מנהלים) ---------- */
function vAdmin() {
  let h = `<h1>משתמשים והרשאות</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button></div>
  <div class="note">מוסיפים עובד לפי האימייל שלו ושולחים לו את הקישור. הוא נכנס עם Google או עם קישור למייל – באותו אימייל. אין סיסמאות. לחיצה על "✏️ הרשאות" ליד כל משתמש פותחת: תפקיד, גזרות, בקר לו"ז והרשאה בסטטוס דירות.</div>
  <div class="row2"><div class="fld"><label>אימייל</label><input id="aE" type="email" dir="ltr" placeholder="roi@example.com"></div><div class="fld"><label>תבנית (לא חובה)</label><select id="aP"><option value="">— משתמש חדש —</option>${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}">${esc(p.name)} – ${esc(p.title)}</option>`).join("")}</select></div></div>
  <div class="act"><button class="pri" id="aAdd">＋ הוסף משתמש</button></div>
  <h2>קישור ל"סטטוס דירות"</h2><div class="note">בוחרים לכל בניין את הפרויקט שלו באפליקציית סטטוס דירות. אחר כך "סנכרון הרשאות": מנהלים יקבלו ניהול, אחראי הדירות בבניין שלהם יקבלו עריכה, וכל השאר צפייה.</div>
  <div class="row2">${BLDS.map(b => `<div class="fld"><label>בצלאל ${b}</label><select data-link="${b}"><option value="">— לא מקושר —</option>${(MYPROJ || []).map(x => `<option value="${esc(x.id)}" ${LINKS[b] === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}${LINKS[b] && !(MYPROJ || []).some(x => x.id === LINKS[b]) ? `<option value="${esc(LINKS[b])}" selected>${esc(LINKS[b])}</option>` : ""}</select></div>`).join("")}</div>
  ${MYPROJ === null ? '<p class="sub">טוען פרויקטים…</p>' : ""}<div class="act"><button class="or" id="aSync">סנכרון הרשאות</button></div>
  <h2>משויכים (${ROSTER.length})</h2>`;
  h += ROSTER.slice().sort((a, b) => (a.role === "mgr" ? 0 : 1) - (b.role === "mgr" ? 0 : 1) || (a.name || "").localeCompare(b.name || "", "he")).map(r => { const ks = r.keys || [];
    const zs = r.role === "mgr" ? "כל הגזרות" : ks.length ? ks.map(kLab).join(" · ") : "⚠️ אין גזרות";
    const ap = BLDS.map(b => { const p = LINKS[b] && PROJ[LINKS[b]], x = p && (p.roles || {})[r.id]; return p ? `ב${b}: ${x ? APR[x.role] || x.role : "ללא"}` : ""; }).filter(Boolean).join(" · ");
    return `<div class="task"><div class="head"><div><div class="t">${esc(r.name || r.id)} <span class="sub">· ${esc(r.title || "")}</span></div><div class="meta" dir="ltr" style="text-align:right">${esc(r.id)}</div></div><span class="st ${r.role === "mgr" ? "s1" : "s0"}">${r.role === "mgr" ? "מנהל" : "אחראי גזרה"}${r.ctl ? ' · בקר לו"ז' : ""}</span></div>
    <div class="sub" style="margin:4px 0">🗂 ${esc(zs)}</div>${ap ? `<div class="sub">🏢 סטטוס דירות – ${esc(ap)}</div>` : ""}
    <div class="acts"><button class="pri" data-uedit="${esc(r.id)}">✏️ הרשאות</button>${r.id !== USER.email.toLowerCase() ? `<button data-unassign="${esc(r.id)}" style="color:var(--red)">הסר משתמש</button>` : ""}</div></div>`; }).join("");
  $("#main").innerHTML = h; if (MYPROJ === null) loadMyProjects();
  $("#aSync").onclick = e => { e.target.disabled = true; syncRoles().finally(() => { e.target.disabled = false; }); };
  $("#aAdd").onclick = async () => { const em = $("#aE").value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(em)) return toast("אימייל לא תקין");
    const pk = $("#aP").value, old = ROSTER.find(r => r.id === em);
    if (old && !pk) return userDlg(em);
    let data;
    if (pk) { const p = PROFILES[pk], mate = ROSTER.find(r => r.profile === pk && r.id !== em); data = { ...p, profile: pk, keys: ((old && old.profile === pk ? old : mate) || p).keys || p.keys || [] }; }
    else data = { name: em.split("@")[0], title: "", role: "zone", keys: [], profile: "u:" + em };
    try { await setDoc(doc(db, "gz_roster", em), data); $("#aE").value = ""; toast("נוסף – עכשיו מגדירים הרשאות"); setTimeout(() => userDlg(em, data), 300); } catch (e) { toast("אין הרשאה"); } };
}
const APR = { admin: "מנהל", editor: "עריכה", viewer: "צפייה" };
const autoAp = (b, role, keys) => role === "mgr" ? "admin" : keys.includes(K(b, "דירות")) ? "editor" : keys.some(k => k.startsWith(b + "|")) ? "viewer" : "none";
const kLab = k => { const [b, z] = k.split("|"); return "ב" + b + " " + z; };
function userDlg(em, seed) {
  const r = { ...(ROSTER.find(x => x.id === em) || seed || { id: em }) }, ks = new Set(r.keys || []), self = em === USER.email.toLowerCase(), sup = SUPER.includes(em);
  const linked = BLDS.filter(b => LINKS[b] && PROJ[LINKS[b]]);
  openDlg(`<h2>הרשאות – ${esc(r.name || em)}</h2><div class="meta" dir="ltr" style="text-align:right">${esc(em)}</div>
  <div class="row2"><div class="fld"><label>שם</label><input id="uN" value="${esc(r.name || "")}"></div><div class="fld"><label>תפקיד / תיאור</label><input id="uT" value="${esc(r.title || "")}" placeholder="למשל: מנהל עבודה"></div></div>
  <div class="fld"><label>רמת הרשאה</label><select id="uR" ${self || sup ? "disabled" : ""}><option value="zone" ${r.role !== "mgr" ? "selected" : ""}>אחראי גזרה – רואה ועורך רק את הגזרות המסומנות</option><option value="mgr" ${r.role === "mgr" ? "selected" : ""}>מנהל – רואה ועורך הכל, כולל משתמשים והגדרות</option></select>${self ? '<div class="sub">אי אפשר לשנות את רמת ההרשאה של עצמך.</div>' : ""}</div>
  <label class="dchk"><input type="checkbox" id="uC" ${r.ctl ? "checked" : ""}> בקר לו"ז – רואה את כל המשימות ומאשר דיווחים</label>
  <div id="uZ"><div class="ulab" style="margin-top:10px">גזרות באחריותו</div>${BLDS.map(b => `<div class="sub" style="margin-top:6px"><b>בצלאל ${b}</b> <button class="sm" data-uall="${b}">סמן הכל</button></div><div>${zonesOf(b).map(z => { const k = K(b, z); return `<label class="dchk"><input type="checkbox" data-uk="${esc(k)}" ${ks.has(k) ? "checked" : ""}> ${esc(z)}</label>`; }).join("")}</div>`).join("")}</div>
  ${linked.length ? `<div class="ulab" style="margin-top:10px">סטטוס דירות</div>${linked.map(b => { const p = PROJ[LINKS[b]], cur = (p.roles || {})[em], own = p.owner && p.owner === em, cv = cur ? cur.role : "none", sv = cv === autoAp(b, r.role, [...ks]) ? "auto" : cv;
    return `<div class="fld"><label>בצלאל ${b}${cur ? ` <span class="sub">(כרגע: ${APR[cur.role] || cur.role})</span>` : ""}</label><select data-uap="${b}" ${own ? "disabled" : ""}>${[["auto", "אוטומטי לפי הגזרות"], ["admin", "מנהל"], ["editor", "עריכה"], ["viewer", "צפייה בלבד"], ["none", "ללא גישה"]].map(([v, l]) => `<option value="${v}" ${v === sv ? "selected" : ""}>${l}</option>`).join("")}</select>${own ? '<div class="sub">בעלים של הפרויקט – תמיד מנהל.</div>' : ""}</div>`; }).join("")}
  <div class="sub">"אוטומטי": מנהל ← מנהל, מי שאחראי על "דירות" בבניין ← עריכה, אחראי על גזרה אחרת בבניין ← צפייה.</div>` : ""}
  <div class="act" style="margin-top:12px"><button class="pri" id="uS">שמור</button><button onclick="document.getElementById('dlg').close()">ביטול</button></div>`);
  const sync = () => { $("#uZ").style.opacity = $("#uR").value === "mgr" ? .45 : 1; }; $("#uR").onchange = sync; sync();
  $("#dlgb").querySelectorAll("[data-uall]").forEach(bt => bt.onclick = () => { const b = bt.dataset.uall, cbs = [...$("#dlgb").querySelectorAll("[data-uk]")].filter(c => c.dataset.uk.startsWith(b + "|")), on = !cbs.every(c => c.checked); cbs.forEach(c => c.checked = on); });
  $("#uS").onclick = async e => { e.target.disabled = true;
    const role = sup ? "mgr" : $("#uR").value, keys = [...$("#dlgb").querySelectorAll("[data-uk]:checked")].map(c => c.dataset.uk);
    const upd = { name: $("#uN").value.trim() || em.split("@")[0], title: $("#uT").value.trim(), role, keys, ctl: $("#uC").checked };
    try {
      const grp = samePerson(em).map(x => x.id); if (!grp.includes(em)) grp.push(em);
      for (const id of grp) await setDoc(doc(db, "gz_roster", id), upd, { merge: true });
      const fails = [];
      for (const sel of $("#dlgb").querySelectorAll("[data-uap]:not([disabled])")) {
        const b = sel.dataset.uap, pid = LINKS[b], p = PROJ[pid]; if (!p) continue;
        const want = sel.value === "auto" ? autoAp(b, role, keys) : sel.value;
        const roles = { ...(p.roles || {}) };
        for (const id of grp) { if (p.owner === id) continue; if (want === "none") delete roles[id]; else roles[id] = { role: want, name: upd.name, trades: (roles[id] && roles[id].trades) || [] }; }
        try { await updateDoc(doc(db, "projects", pid), { roles, memberEmails: Object.keys(roles) }); } catch (x) { fails.push(b); }
      }
      $("#dlg").close(); toast(fails.length ? "נשמר. סטטוס דירות בבצלאל " + fails.join(", ") + " – אין הרשאה לעדכן" : "ההרשאות נשמרו");
    } catch (x) { e.target.disabled = false; toast("אין הרשאה"); } };
}

/* ---------- סטטוס דירות (נתונים משותפים עם אפליקציית status-dirot) ---------- */
function subApts() {
  aptUnsub.forEach(u => u()); aptUnsub = [];
  for (const [b, pid] of Object.entries(LINKS)) {
    if (!pid) continue;
    aptUnsub.push(onSnapshot(doc(db, "projects", pid), s => { PROJ[pid] = s.exists() ? { id: pid, ...s.data() } : null; delete PERR[pid]; migrateSubs(); render(); }, e => { PERR[pid] = e.code || "error"; render(); }));
    aptUnsub.push(onSnapshot(collection(db, "projects", pid, "cells"), s => { const n = {}; for (const d of s.docs) { const x = d.data(); if (x && x.pid != null) n[cid(x.pid, x.tid, x.apt)] = x; } CELLS[pid] = n; render(); }, e => { PERR[pid] = e.code || "error"; render(); }));
  }
}
const aptsOf = p => (p.floors || []).flatMap(f => f.apts.map(a => a.n));
const cellOf = (p, tid, a) => ((CELLS[p.id] || {})[cid(p.id, tid, a)]) || { s: 0 };
function aptRole(p) { return p && USER ? (p.roles || {})[USER.email.toLowerCase()] || null : null; }
function aptCanEdit(p, t) { if (F.view) return false; const r = aptRole(p); if (!r) return false; if (r.role === "admin") return true; if (r.role !== "editor") return false; return !(r.trades || []).length || r.trades.includes(t.name); }
function aptStats(p, t) { const A = aptsOf(p); let done = 0, wip = 0, rel = 0; for (const a of A) { const v = cellOf(p, t.id, a).s; if (v === 3) continue; rel++; if (v === 2) done++; else if (v === 1) wip++; } return { done, wip, rel }; }
function vStatus(b) {
  const pid = LINKS[b], p = pid && PROJ[pid];
  let h = `<h1>סטטוס דירות · בצלאל ${b}</h1><div class="act" style="margin:4px 0 12px"><button data-panelclose>חזרה</button>${BLDS.filter(x => x !== b && LINKS[x]).map(x => `<button data-status="${x}">בצלאל ${x}</button>`).join("")}</div>`;
  if (!pid) { $("#main").innerHTML = h + `<div class="note">הבניין עוד לא קושר לפרויקט ב"סטטוס דירות". ${ME && ME.role === "mgr" ? 'קשרו אותו במסך "משתמשים".' : "בקשו מעידן לקשר."}</div>`; return; }
  if (PERR[pid]) { $("#main").innerHTML = h + `<div class="note">אין לכם הרשאה לפרויקט הזה ב"סטטוס דירות". ${ME && ME.role === "mgr" ? 'במסך "משתמשים" לחצו "סנכרון הרשאות".' : "בקשו מעידן לסנכרן הרשאות."}</div>`; return; }
  if (!p) { $("#main").innerHTML = h + `<div class="empty">טוען…</div>`; return; }
  const T = p.trades || [], t = T.find(x => x.id === F.trade);
  h += `<div class="tabs"><button class="${t ? "" : "on"}" data-trade="">כל המקצועות</button>${T.map(x => { const st = aptStats(p, x); return `<button class="${t && t.id === x.id ? "on" : ""}" data-trade="${esc(x.id)}">${esc(x.name)} ${st.done}/${st.rel}</button>`; }).join("")}</div>`;
  h += `<div class="lg">${ST_APT.map((n, i) => `<span><i class="a${i}"></i>${n}</span>`).join("")}</div>`;
  if (!t) {
    h += `<div class="mx"><table><thead><tr><th>דירה</th>${T.map(x => `<th><span>${esc(x.name)}</span></th>`).join("")}</tr></thead><tbody>` +
      (p.floors || []).map(f => f.apts.length ? `<tr class="fl"><td colspan="${T.length + 1}">${esc(f.label)}</td></tr>` + f.apts.map(a => `<tr><td><button class="alink" data-gotoapt="${esc(b + "|" + a.n)}">${esc(a.n)}</button></td>${T.map(x => `<td><i class="a${cellOf(p, x.id, a.n).s}" title="${esc(x.name)}"></i></td>`).join("")}</tr>`).join("") : "").join("") + `</tbody></table></div><p class="sub">לעדכון: בחרו מקצוע למעלה ולחצו על הדירה.</p>`;
  } else {
    const ed = aptCanEdit(p, t), st = aptStats(p, t);
    h += `<div class="kpis"><div class="kpi"><b>${st.done}/${st.rel}</b><span>${esc(t.name)} – הושלם</span></div><div class="kpi or"><b>${st.wip}</b><span>בביצוע</span></div><div class="kpi red"><b>${st.rel - st.done - st.wip}</b><span>לא התחיל</span></div></div>`;
    h += `<p class="sub">${ed ? "לחיצה על דירה מחליפה סטטוס: לא התחיל → בביצוע → הושלם → לא רלוונטי." : "צפייה בלבד."}</p><div class="elev">` +
      (p.floors || []).map(f => `<div class="flr"><div class="fll">${esc(f.label)}</div><div class="fla">${f.apts.length ? f.apts.map(a => `<button class="apt a${cellOf(p, t.id, a.n).s}" style="flex-grow:${a.w || 1}" ${ed ? `data-apt="${esc(a.n)}"` : "disabled"}>${esc(a.n)}</button>`).join("") : '<span class="sub">—</span>'}</div></div>`).join("") + `</div>`;
  }
  $("#main").innerHTML = h;
}
async function setApt(b, a) {
  const p = PROJ[LINKS[b]], t = p && (p.trades || []).find(x => x.id === F.trade); if (!t || !aptCanEdit(p, t)) return;
  const id = cid(p.id, t.id, a), prev = (CELLS[p.id] || {})[id] || null; const s = ((prev ? prev.s : 0) + 1) % 4;
  const next = { pid: p.id, tid: t.id, tn: t.name, apt: String(a), s, note: prev ? prev.note || "" : "", notes: prev && Array.isArray(prev.notes) ? prev.notes : [], at: Date.now(), by: USER.email.toLowerCase() };
  (CELLS[p.id] = CELLS[p.id] || {})[id] = next; render();
  try { await setDoc(doc(db, "projects", p.id, "cells", id), next); } catch (e) { toast("השמירה נכשלה – " + (e.code || "")); }
}
async function loadMyProjects() {
  try { const s = await getDocs(query(collection(db, "projects"), where("memberEmails", "array-contains", USER.email.toLowerCase()))); MYPROJ = s.docs.map(d => ({ id: d.id, name: d.data().name || d.id })); } catch (e) { MYPROJ = []; toast("לא נטענו פרויקטים: " + (e.code || "")); }
  if (F.panel === "admin") render();
}
async function syncRoles(quiet) {
  let n = 0;
  for (const b of BLDS) {
    const pid = LINKS[b], p = pid && PROJ[pid]; if (!p) continue;
    const roles = { ...(p.roles || {}) }; const rk = { viewer: 0, editor: 1, admin: 2 };
    for (const r of ROSTER) {
      const em = r.id; const ks = r.keys || [];
      const want = r.role === "mgr" ? "admin" : ks.includes(K(b, "דירות")) ? "editor" : ks.some(k => k.startsWith(b + "|")) ? "viewer" : null;
      if (!want) continue; const cur = roles[em];
      if (!cur || rk[want] > (rk[cur.role] ?? -1)) { roles[em] = { role: want, name: r.name || "", trades: [] }; n++; }
    }
    if (!n) continue;
    try { await updateDoc(doc(db, "projects", pid), { roles, memberEmails: Object.keys(roles) }); } catch (e) { if (!quiet) toast("אין הרשאה לעדכן את פרויקט בצלאל " + b + " (" + (e.code || "") + ")"); return; }
  }
  if (!quiet) toast(n ? `עודכנו ${n} הרשאות בסטטוס דירות` : "ההרשאות כבר מעודכנות");
}

/* ---------- משימה מהירה: AI משבץ לפי מה שנאמר ---------- */
const FBV = "12.6.0";
const SITE_KEY = "6Lds3z8uAAAAAEzfkbJHk4W-IMXm0P__ubcPpCYg"; // מפתח ציבורי (reCAPTCHA Enterprise) ל-App Check
const AI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3-flash-preview", "gemini-2.5-flash"];
let aiModel = null, aiCheck = false, aiErr = "";
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const myKeys = () => ME.role === "mgr" ? allKeys() : (ME.keys || []);
async function aiReady(name) {
  const [{ initializeAppCheck, ReCaptchaEnterpriseProvider }, AIM] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-app-check.js`), import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-ai.js`)]);
  if (!aiCheck) { initializeAppCheck(fbApp, { provider: new ReCaptchaEnterpriseProvider(SITE_KEY), isTokenAutoRefreshEnabled: true }); aiCheck = true; }
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = AIM;
  const ks = myKeys(), zones = [...new Set(ks.map(k => k.split("|")[1]))], blds = [...new Set(ks.map(k => k.split("|")[0]))];
  const item = Schema.object({ properties: {
    title: Schema.string({ description: "כותרת קצרה וברורה של המשימה בעברית, כולל מספר דירה אם נאמר" }),
    bld: Schema.enumString({ enum: blds }), zone: Schema.enumString({ enum: zones }),
    owner: Schema.enumString({ enum: ["none", ...Object.keys(PROFILES)] }),
    priority: Schema.enumString({ enum: PRI }), status: Schema.enumString({ enum: ["פתוח", "בטיפול", "חסם"] }),
    trade: Schema.enumString({ enum: ["none", ...tradesList()] }),
    sub: Schema.string({ description: "תת-גזרה: בדירות – מספר הדירה בלבד (למשל 12); בגזרה אחרת – אחת מתתי-הגזרות שלה; אחרת ריק" }),
    due: Schema.string({ description: "YYYY-MM-DD או ריק" }), notes: Schema.string(), focus: Schema.boolean() },
    optionalProperties: ["owner", "trade", "sub", "due", "notes", "focus"] });
  return getGenerativeModel(getAI(fbApp, { backend: new GoogleAIBackend() }), { model: name,
    generationConfig: { responseMimeType: "application/json", responseSchema: Schema.object({ properties: { tasks: Schema.array({ items: item }) } }), temperature: 0.1 } });
}
function aiPrompt(text, note = "") {
  const d = new Date(), ks = myKeys();
  const people = Object.entries(PROFILES).map(([k, p]) => `${k} = ${p.name} (${p.title}${p.role === "mgr" ? "" : "; גזרות: " + p.keys.join(", ")})`).join("\n");
  return `אתה עוזר לניהול ביצוע בפרויקט בנייה "בצלאל 3 ו-5" (שני בניינים: 3 ו-5). המשתמש אמר/כתב בעברית משימה אחת או יותר. פרק לרשימת משימות ושבץ כל אחת בבניין ובגזרה הנכונים.
היום: יום ${DAYS[d.getDay()]} ${today()}. שבוע העבודה: ראשון–שישי.
גזרות מותרות למשתמש (בניין|גזרה): ${ks.join(", ")}
תתי-גזרות: ${ks.map(k => { const [b, z] = k.split("|"); const L = subsOf(b, z); return L.length ? `${k}: ${isApt(z) ? "דירות " : ""}${L.join(", ")}` : ""; }).filter(Boolean).join(" ; ") || "אין"}
מקצועות (trade): ${tradesList().join(", ")} – בחר את המקצוע שמבצע את העבודה (למשל נזילה → אינסטלציה, חלון → אלומיניום, מתזים → כיבוי אש, הזמנה מספק → ספקים ואספקה).
אנשים (owner = המפתח):\n${people}
כללי שיבוץ:
- עבודה בתוך דירה (צבע, ריצוף, סניטריה, ארונות בדירה, נזילה בדירה, מיזוג בדירה, דירה N) → "דירות".
- ספקים, הזמנות, מועדי אספקה, מדידות ספק, לו"ז, מטבחים/ארונות/אלומיניום/דלתות/שיש מצד הספק → 'ספקים ולו"ז'.
- טופס 4, מכון התקנים, כיבוי אש, מעלית, יועצים, אישורים, ביקורות → "טופס 4".
- לובי כניסה → "לובי ראשי". חניון/מרתף → "מרתף -1" אלא אם נאמר מינוס 2. חצר, גינון, שבילים, גדרות, פיתוח → "פיתוח".
- בניין: לפי מה שנאמר ("בצלאל 5", "בבניין 5"). אם לא נאמר – בצלאל 3, אלא אם למשתמש יש גזרות רק בבניין אחר.
- owner: רק אם נאמר שם במפורש (למשל "שרועי יטפל", "לאמיל"). אחרת "none".
- priority: "גבוהה" אם נאמר דחוף/היום/קריטי/בהקדם; "נמוכה" אם נאמר לא דחוף; אחרת "רגילה".
- status: "חסם" אם המשימה תקועה וממתינה להחלטה/גורם אחר, או נאמר "חסם"/"להעלות לאמיל"; "בטיפול" אם נאמר שכבר מטפלים; אחרת "פתוח".
- due: רק אם נאמר מועד מפורש (מחר, יום ראשון, 10.12). חשב תאריך מדויק לפי היום. אם אין מועד או שהוא לא חד-משמעי – השאר ריק. אל תמציא תאריכים.
- focus: true רק אם נאמר "מוקד"/"לפוקוס".
- notes: פרטים נוספים שנאמרו ולא נכנסו לכותרת. אל תמציא פרטים.${note}
הטקסט:
"""${text}"""`;
}
function localParse(text) {
  const parts = text.split(/\n|[.;!?](?:\s|$)|(?:^|\s)\d+[)]\s|,?\s(?:ובנוסף|וגם|בנוסף)\s/).map(s => s.trim()).filter(s => s.length > 3);
  const ks = myKeys();
  return parts.map(s => {
    const b = /(?:בצלאל|בניין)\s*5/.test(s) && ks.some(k => k.startsWith("5|")) ? "5" : ks.some(k => k.startsWith("3|")) ? "3" : "5";
    const z = /טופס 4|מכון התקנים|כיבוי|מעלית|יועץ/.test(s) ? "טופס 4" : /ספק|אספק|הזמנ|מדיד/.test(s) ? 'ספקים ולו"ז' : /לובי/.test(s) ? "לובי ראשי" : /מינוס 2|-2/.test(s) ? "מרתף -2" : /מרתף|חניון/.test(s) ? "מרתף -1" : /פיתוח|גינון|חצר|גדר/.test(s) ? "פיתוח" : "דירות";
    const ow = Object.entries(PROFILES).find(([k, p]) => p.role !== "mgr" && s.includes(p.name));
    const am = s.match(/דירה\s*(\d+)/);
    return { owner: ow ? ow[0] : "", sub: am ? am[1] : "", title: s, bld: b, zone: z, priority: /דחוף|היום|קריטי/.test(s) ? "גבוהה" : "רגילה", status: /חסם|תקוע|מחכ/.test(s) ? "חסם" : "פתוח", due: "", notes: "" };
  });
}
async function aiTasks(text, note = "") {
  for (const m of (aiModel ? [aiModel] : AI_MODELS)) {
    try { const model = await aiReady(m); const r = await model.generateContent(aiPrompt(text, note)); const j = JSON.parse(r.response.text()); aiModel = m; return { list: j.tasks || [], ai: true }; }
    catch (e) { console.warn("AI", m, e); aiErr = (e && (e.code || e.message) || String(e)).slice(0, 160); if (aiModel) break; }
  }
  return { list: localParse(text), ai: false };
}
function normTask(x) {
  const ks = myKeys(); let key = K(x.bld, x.zone); let moved = false;
  if (!ks.includes(key)) { const alt = ks.find(k => k.endsWith("|" + x.zone)) || ks.find(k => k.startsWith(x.bld + "|")) || ks[0]; key = alt; moved = true; }
  const [b, z] = key.split("|");
  const byProf = x.owner && x.owner !== "none" && ROSTER.find(r => r.profile === x.owner);
  const zoneOwner = ROSTER.find(r => r.role !== "mgr" && r.profile !== "asad" && (r.keys || []).includes(key));
  const due = /^\d{4}-\d{2}-\d{2}$/.test(x.due || "") ? x.due : "";
  const subs = subsOf(b, z); const sx = String(x.sub || "").replace(/^דירה\s*/, "").trim(); const sub = subs.includes(sx) ? sx : "";
  const trade = tradesList().includes(x.trade) ? x.trade : classify((x.title || "") + " " + (x.notes || ""));
  return { id: uid(), title: String(x.title || "").trim(), bld: b, zone: z, sub, trade, owner: (byProf || zoneOwner || {}).id || (ME.role === "mgr" ? "" : USER.email.toLowerCase()),
    priority: PRI.includes(x.priority) ? x.priority : "רגילה", status: ["פתוח", "בטיפול", "חסם"].includes(x.status) ? x.status : "פתוח",
    notes: String(x.notes || "").trim(), due, focus: ME.role === "mgr" && !!x.focus, created: today(), closedAt: "", blockedAt: x.status === "חסם" ? today() : "", _moved: moved };
}
let AIP = [];
function aiDlg() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  openDlg(`<h2>✨ משימה מהירה</h2><p class="sub">כתבו או אמרו מה צריך לעשות – אפשר כמה משימות ברצף. הבינה המלאכותית תשבץ כל משימה בבניין, בגזרה ובאחראי, ואתם מאשרים.</p>
  <div class="fld"><textarea id="aiT" style="min-height:120px" placeholder="לדוגמה: דירה 12 בבצלאל 3 יש נזילה ליד מכונת הכביסה, דחוף. ובבצלאל 5 לבדוק עם מכון התקנים את המעלית עד יום שלישי."></textarea></div>
  <div class="act">${SR ? '<button id="aiMic">🎙️ הקלטה</button>' : ""}<button class="or" id="aiGo">✨ שבץ משימות</button><button id="aiX">ביטול</button></div>
  ${SR ? "" : '<p class="sub">טיפ: אפשר להכתיב עם המיקרופון שבמקלדת של הטלפון.</p>'}<div id="aiR"></div>`);
  $("#aiX").onclick = () => $("#dlg").close();
  if (SR) { let rec = null; $("#aiMic").onclick = e => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = "he-IL"; rec.interimResults = true; rec.continuous = true; const base = $("#aiT").value ? $("#aiT").value + " " : "";
    rec.onresult = ev => { let s = ""; for (const r of ev.results) s += r[0].transcript; $("#aiT").value = base + s; };
    rec.onend = () => { rec = null; e.target.textContent = "🎙️ הקלטה"; e.target.classList.remove("or"); };
    rec.onerror = ev => toast("ההקלטה נכשלה: " + ev.error);
    rec.start(); e.target.textContent = "⏹️ עצור"; e.target.classList.add("or"); }; }
  $("#aiGo").onclick = async e => {
    const text = $("#aiT").value.trim(); if (!text) return $("#aiT").focus();
    e.target.disabled = true; e.target.textContent = "משבץ…"; $("#aiR").innerHTML = "";
    const r = await aiTasks(text); e.target.disabled = false; e.target.textContent = "✨ שבץ שוב";
    AIP = r.list.map(normTask).filter(t => t.title);
    if (!AIP.length) { $("#aiR").innerHTML = '<div class="note">לא זוהתה משימה. נסו לנסח שוב.</div>'; return; }
    aiList(r.ai);
  };
}
function aiList(ai) {
  $("#aiR").innerHTML = `${ai ? "" : `<div class="note">הבינה המלאכותית לא זמינה כרגע – שובץ לפי מילות מפתח. בדקו לפני שמירה.<br><span dir="ltr" style="font-size:12px;color:var(--mut)">${esc(aiErr)}</span></div>`}<h2 style="margin-top:14px">${AIP.length} משימות לאישור</h2>` +
    AIP.map((t, i) => `<div class="task"><div class="head"><div><div class="t">${esc(t.title)}</div><div class="meta">בצלאל ${esc(t.bld)} · <b>${esc(t.zone)}</b>${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}${t.trade ? " · " + esc(t.trade) : ""} · ${esc(nameOf(t.owner) || "ללא אחראי")} · עדיפות ${esc(t.priority)}${t.due ? " · יעד " + dmy(t.due) : ""}${t.focus ? " · 📌 מוקד" : ""}</div>${t.notes ? `<div class="meta">${esc(t.notes)}</div>` : ""}${t._moved ? '<div class="meta" style="color:var(--red)">הגזרה הוחלפה לגזרה שמותרת לך</div>' : ""}${dupHint(t, [...tasks.filter(isOpen), ...AIP.slice(0, i)])}</div><span class="st s${ST.indexOf(t.status)}">${esc(t.status)}</span></div>
    <div class="acts"><button data-aied="${i}">עריכה</button><button data-aidel="${i}" style="color:var(--red)">הסר</button></div></div>`).join("") +
    `<div class="act"><button class="or big" id="aiSave">✓ הוסף ${AIP.length > 1 ? "את כל ה-" + AIP.length : "משימה"}</button></div>`;
  $("#aiSave").onclick = async () => { const L = AIP.map(({ _moved, ...t }) => t); $("#dlg").close(); for (const t of L) await put(t); toast(`נוספו ${L.length} משימות`); };
  $("#aiR").querySelectorAll("[data-aidel]").forEach(b => b.onclick = () => { AIP.splice(+b.dataset.aidel, 1); AIP.length ? aiList(ai) : ($("#aiR").innerHTML = ""); });
  $("#aiR").querySelectorAll("[data-aied]").forEach(b => b.onclick = () => { const { _moved, ...t } = AIP[+b.dataset.aied]; AIP.splice(+b.dataset.aied, 1); $("#dlg").close(); editDlg(t, null, true, () => aiReopen(ai)); });
}
function aiReopen(ai) { if (!AIP.length) return; openDlg(`<h2>✨ משימה מהירה</h2><div id="aiR"></div><div class="act"><button id="aiX">סגור</button></div>`); $("#aiX").onclick = () => $("#dlg").close(); aiList(ai); }

/* ================= צ'אט הכנסת משימות – בסגנון Notesapp ================= */
const CH = { ctx: { b: "", z: "", sub: "" }, pending: [], sys: [], pv: { items: [], idx: 0 }, stick: true };
const PHOTOS = {}; // pid -> dataURL
const ctxLabel = c => !c.b ? "כל הגזרות – הבינה המלאכותית תשבץ" : `בצלאל ${c.b}${c.z ? " · " + c.z : ""}${c.sub ? " · " + subLabel(c.z, c.sub) : ""}`;
function openChat(ctx) {
  CH.ctx = ctx || { b: "", z: "", sub: "" }; CH.sys = []; CH.stick = true; F.panel = "chat";
  $("#chatView").hidden = false; document.body.classList.add("chat-on"); render(); setTimeout(() => $("#cIn").focus(), 50);
}
function closeChat() { $("#chatView").hidden = true; document.body.classList.remove("chat-on"); F.panel = ""; render(); }
function chatTasks() {
  const c = CH.ctx; let L = tasks.filter(canSee);
  if (c.z) L = L.filter(t => t.key === K(c.b, c.z) && (!c.sub || t.sub === c.sub));
  else if (c.b) L = L.filter(t => t.bld === c.b);
  const at = t => t.at || Date.parse(t.created || "2000-01-01");
  L = L.sort((a, b) => at(a) - at(b)); return c.z ? L : L.slice(-60);
}
const hhmm = ms => { if (!ms) return ""; const d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const dayLbl = s => s === today() ? "היום" : dmy(s);
function photoHtml(t) {
  const ps = t.photos || []; if (!ps.length) return "";
  ps.forEach(loadPhoto);
  return `<div class="c-ph ${ps.length > 1 ? "multi" : ""}">${ps.slice(0, 4).map((p, i) => `<img data-cphoto="${esc(p)}" ${PHOTOS[p] ? `src="${PHOTOS[p]}"` : ""} alt="">${i === 3 && ps.length > 4 ? `<b>+${ps.length - 4}</b>` : ""}`).join("")}</div>`;
}
async function loadPhoto(pid) {
  if (PHOTOS[pid] !== undefined) return; PHOTOS[pid] = "";
  try { const s = await getDoc(doc(db, "gz_photos", pid)); if (s.exists()) { PHOTOS[pid] = s.data().data; document.querySelectorAll(`img[data-cphoto="${CSS.escape(pid)}"]`).forEach(i => i.src = PHOTOS[pid]); } } catch (e) { console.warn(e); }
}
function renderChat() {
  const c = CH.ctx; $("#cSub").textContent = ctxLabel(c);
  const L = chatTasks(), me = USER.email.toLowerCase(); let h = "", lastDay = "";
  if (!L.length && !CH.pending.length) h = `<div class="c-empty">${c.z ? "אין עדיין משימות כאן." : "כתבו, הקליטו או צלמו – כל הודעה הופכת למשימה ומשובצת אוטומטית לבניין, לגזרה, לדירה ולמקצוע."}<br><br>דוגמה: <i>"בדירה 12 נזילה ליד מכונת הכביסה, דחוף"</i></div>`;
  for (const t of L) {
    const d = t.created || ""; if (d !== lastDay) { h += `<div class="c-day"><span>${dayLbl(d)}</span></div>`; lastDay = d; }
    const mine = (t.createdBy || t.updatedBy || "").toLowerCase() === me, ed = canEdit(t), si = ST.indexOf(t.status);
    h += `<div class="c-msg ${mine ? "me" : ""}"><div class="c-bub ${t.photos && t.photos.length ? "has-img" : ""} ${t.status === "הושלם" ? "done" : ""}">${photoHtml(t)}
      <div class="c-txt" data-edit="${t.id}">${t.focus ? "📌 " : ""}${esc(t.title)}</div>
      <div class="c-tags">${[c.z ? "" : `בצלאל ${esc(t.bld)} · ${esc(t.zone)}`, t.sub && !c.sub ? `<b>${esc(subLabel(t.zone, t.sub))}</b>` : "", t.trade ? `<span class="trd">${esc(t.trade)}</span>` : "", t.owner ? esc(nameOf(t.owner)) : "", t.due ? `יעד ${dmy(t.due)}` : ""].filter(Boolean).join(" · ")}</div>
      ${t.notes ? `<div class="c-note">${esc(t.notes)}</div>` : ""}${planOf(t, t.week) ? `<div>${planBadge(t)}</div>` : ""}
      <div class="c-meta"><span class="st s${si}">${esc(t.status)}</span>${t.priority === "גבוהה" ? '<span class="hi">דחוף</span>' : ""}<span class="c-tm">${hhmm(t.at)}</span></div>
      ${ed ? `<div class="c-acts">${t.status !== "הושלם" ? `<button data-set="${t.id}|הושלם">✓ הושלם</button>${t.status !== "בטיפול" ? `<button data-set="${t.id}|בטיפול">בטיפול</button>` : ""}${t.status !== "חסם" ? `<button data-block="${t.id}">⛔ חסם</button>` : ""}` : `<button data-set="${t.id}|פתוח">פתח מחדש</button>`}<button data-edit="${t.id}">עריכה</button></div>` : ""}
    </div></div>`;
  }
  for (const p of CH.pending) h += `<div class="c-msg me"><div class="c-bub pending">${p.imgs.map(u => `<img src="${u}" alt="">`).join("")}${p.text ? `<div class="c-txt">${esc(p.text)}</div>` : ""}<div class="c-meta"><span class="spin"></span>משבץ…</div></div></div>`;
  for (const s of CH.sys) h += `<div class="c-sys">${s}</div>`;
  const f = $("#cFeed"), near = f.scrollHeight - f.scrollTop - f.clientHeight < 120;
  f.innerHTML = h; if (CH.stick || near) { f.scrollTop = f.scrollHeight; CH.stick = false; }
}
function ctxPicker() {
  const ks = myKeys(), blds = [...new Set(ks.map(k => k.split("|")[0]))], c = CH.ctx;
  openDlg(`<h2>איפה עובדים עכשיו?</h2><p class="sub">ההודעות ישובצו לכאן, אלא אם תכתבו מקום אחר. "כל הגזרות" – הבינה המלאכותית מחליטה לבד.</p>
  <div class="fld"><label>בניין</label><select id="xB"><option value="">כל הגזרות</option>${blds.map(b => `<option value="${b}" ${c.b === b ? "selected" : ""}>בצלאל ${b}</option>`).join("")}</select></div>
  <div class="fld"><label>גזרה</label><select id="xZ"></select></div><div class="fld" id="xSW"><label>תת-גזרה / דירה</label><select id="xS"></select></div>
  <div class="act"><button class="pri" id="xOk">אישור</button><button id="xNo">ביטול</button></div>`);
  const fz = () => { const b = $("#xB").value; $("#xZ").disabled = !b; $("#xZ").innerHTML = `<option value="">כל הגזרות בבניין</option>` + ks.filter(k => k.startsWith(b + "|")).map(k => k.split("|")[1]).map(z => `<option ${c.z === z ? "selected" : ""}>${esc(z)}</option>`).join(""); fs(); };
  const fs = () => { const b = $("#xB").value, z = $("#xZ").value, L = b && z ? subsOf(b, z) : []; $("#xSW").hidden = !L.length; $("#xS").innerHTML = `<option value="">הכול</option>` + L.map(x => `<option value="${esc(x)}" ${c.sub === x ? "selected" : ""}>${esc(subLabel(z, x))}</option>`).join(""); };
  fz(); $("#xB").onchange = fz; $("#xZ").onchange = fs; $("#xNo").onclick = () => $("#dlg").close();
  $("#xOk").onclick = () => { CH.ctx = { b: $("#xB").value, z: $("#xB").value ? $("#xZ").value : "", sub: $("#xSW").hidden ? "" : $("#xS").value }; CH.stick = true; $("#dlg").close(); renderChat(); };
}
function applyCtx(t) {
  const c = CH.ctx; if (!c.b) return t;
  if (!c.z) { if (t.bld !== c.b && myKeys().includes(K(c.b, t.zone))) t.bld = c.b; return t; }
  return t;
}
async function placeTasks(text, imgsByTask) {
  // imgsByTask: [{ text, imgs:[{data,w,h}], trade }]  – כל פריט עם תמונות הוא משימה אחת
  const c = CH.ctx, ctxNote = c.b ? `\nההקשר הנוכחי של המשתמש: בניין ${c.b}${c.z ? `, גזרה "${c.z}"` : ""}${c.sub ? `, ${isApt(c.z) ? "דירה" : "תת-גזרה"} ${c.sub}` : ""}. שבץ לשם כל משימה שבה לא נאמר במפורש בניין/גזרה/דירה אחרים.` : "";
  const out = [];
  const one = async (txt, forceSingle) => {
    if (!txt.trim()) return [];
    const r = await aiTasks(txt, ctxNote); let L = r.list.map(normTask).filter(t => t.title);
    if (!r.ai && c.z) L = L.map(t => { if (myKeys().includes(K(c.b, c.z))) { t.bld = c.b; t.zone = c.z; } return t; });
    if (forceSingle && L.length > 1) { const a = L[0]; a.title = txt.trim().slice(0, 120); L = [a]; }
    return L.map(t => { applyCtx(t); if (c.z && t.bld === c.b && t.zone === c.z && !t.sub && c.sub) t.sub = c.sub; if (!t.trade) t.trade = classify(t.title); return t; });
  };
  if (text) out.push(...(await one(text, false)));
  for (const it of imgsByTask || []) {
    let L = it.text ? await one(it.text, true) : [];
    let t = L[0] || normTask({ title: "תיעוד מצולם" + (c.sub ? " – " + subLabel(c.z, c.sub) : ""), bld: c.b || myKeys()[0].split("|")[0], zone: c.z || myKeys()[0].split("|")[1], sub: c.sub, priority: "רגילה", status: "פתוח" });
    if (c.sub && t.zone === c.z && !t.sub) t.sub = c.sub;
    if (it.trade) t.trade = it.trade;
    t._imgs = it.imgs; out.push(t);
  }
  const me = USER.email.toLowerCase(), saved = [], pool = tasks.filter(isOpen), sims = new Map();
  for (const t0 of out) {
    const sm = similarTo(t0, pool); if (sm.length) sims.set(t0.id, sm);
    const { _moved, _imgs, ...t } = t0; t.createdBy = me; t.at = Date.now(); t.photos = [];
    t.key = K(t.bld, t.zone);
    for (const im of _imgs || []) { const pid = "p" + uid().slice(1); try { await setDoc(doc(db, "gz_photos", pid), { task: t.id, key: t.key, data: im.data, w: im.w, h: im.h, at: Date.now(), by: me }); PHOTOS[pid] = im.data; t.photos.push(pid); } catch (e) { toast("התמונה לא נשמרה – " + (e.code || "")); } }
    await put(t); saved.push(t);
  }
  if (saved.length) CH.sys = [`✨ שובצו ${saved.length} משימות: ${saved.map(t => `<b>${esc(t.title)}</b> → בצלאל ${esc(t.bld)} · ${esc(t.zone)}${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}${t.trade ? " · " + esc(t.trade) : ""}`).join(" | ")} <button data-cundo="${saved.map(t => t.id).join(",")}">↩️ בטל</button>`];
  for (const t of saved) { const sm = sims.get(t.id); if (sm) CH.sys.push(`⚠️ <b>${esc(t.title)}</b> דומה ל: ${sm.map(x => "<b>" + esc(x.t.title) + "</b>").join(", ")} <button data-cundo="${t.id}">לא לשמור</button>`); }
  return saved;
}
async function chatSend() {
  const v = $("#cIn").value.trim(); if (!v) return;
  $("#cIn").value = ""; growC(); $("#cSend").disabled = true;
  const p = { text: v, imgs: [] }; CH.pending.push(p); CH.stick = true; renderChat();
  try { await placeTasks(v, []); } catch (e) { toast("שגיאה: " + (e.code || e.message)); $("#cIn").value = v; }
  CH.pending = CH.pending.filter(x => x !== p); CH.stick = true; renderChat();
}
const growC = () => { const t = $("#cIn"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 140) + "px"; $("#cSend").disabled = !t.value.trim(); };
/* ---- תמונות: דחיסה, תצוגה מקדימה, סימון ---- */
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
async function shrink(src, max = 1280) {
  const img = await loadImg(src); let w = img.naturalWidth, h = img.naturalHeight; const s = Math.min(1, max / Math.max(w, h)); w = Math.round(w * s); h = Math.round(h * s);
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
  let q = 0.72, d = cv.toDataURL("image/jpeg", q); while (d.length > 700000 && q > 0.35) { q -= 0.12; d = cv.toDataURL("image/jpeg", q); }
  if (d.length > 700000) return shrink(d, Math.round(max * 0.7));
  return { data: d, w, h };
}
function addFiles(files) {
  files = [...files].filter(f => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)); if (!files.length) return;
  const open = !$("#cPv").hidden; if (!open) CH.pv = { items: [], idx: 0 };
  const items = files.map(f => ({ file: f, url: URL.createObjectURL(f), caption: "", trade: "" }));
  if (!open && $("#cIn").value.trim()) { items[0].caption = $("#cIn").value.trim(); $("#cIn").value = ""; growC(); }
  CH.pv.items.push(...items); CH.pv.idx = CH.pv.items.length - items.length; $("#cPv").hidden = false; renderPv();
}
function renderPv() {
  const { items, idx } = CH.pv, it = items[idx]; if (!it) return closePv();
  $("#pvImg").src = it.edited || it.url; $("#pvCap").value = it.caption; $("#pvCount").textContent = items.length > 1 ? `${idx + 1} / ${items.length}` : "";
  $("#pvThumbs").innerHTML = (items.length > 1 ? items.map((x, i) => `<div class="th ${i === idx ? "on" : ""}" data-pvi="${i}" style="background-image:url('${x.edited || x.url}')"></div>`).join("") : "") + `<button class="add" id="pvAdd">+</button>`;
  $("#pvTrades").innerHTML = `<span class="lbl">מקצוע:</span>` + tradesList().map(t => `<button data-pvt="${esc(t)}" class="${it.trade === t ? "on" : ""}">${esc(t)}</button>`).join("") + (items.length > 1 && it.trade ? `<button data-pvt="__all" class="all">החל על כולן</button>` : "");
}
function closePv() { CH.pv.items.forEach(x => URL.revokeObjectURL(x.url)); CH.pv = { items: [], idx: 0 }; $("#cPv").hidden = true; $("#pvImg").removeAttribute("src"); }
async function pvSend() {
  const items = CH.pv.items.slice(); $("#cPv").hidden = true; CH.pv = { items: [], idx: 0 };
  const p = { text: items.map(x => x.caption).filter(Boolean).join(" · "), imgs: items.map(x => x.edited || x.url) }; CH.pending.push(p); CH.stick = true; renderChat();
  try { const L = []; for (const it of items) L.push({ text: it.caption.trim(), trade: it.trade, imgs: [await shrink(it.edited || it.url)] }); await placeTasks("", L); }
  catch (e) { toast("שגיאה בשמירת התמונות: " + (e.code || e.message)); }
  items.forEach(x => URL.revokeObjectURL(x.url)); CH.pending = CH.pending.filter(x => x !== p); CH.stick = true; renderChat();
}
/* עורך סימון (מבוסס על העורך של Notesapp) */
const ED = { ops: [], undo: [], W: 0, H: 0, img: null, draft: null, tool: "arrow", color: "#e53935", size: 1, resolve: null };
const ETOOLS = [["pen", "עט", "✎"], ["arrow", "חץ", "↗"], ["rect", "מלבן", "▭"], ["ellipse", "עיגול", "◯"], ["text", "טקסט", "T"], ["num", "מספור", "①"], ["bad", "ליקוי", "✗"], ["ok", "תקין", "✓"]];
const ECOL = ["#e53935", "#ffb300", "#43a047", "#1e88e5", "#ffffff", "#111111"], STR = [3, 6, 11], TXS = [30, 46, 66], STM = [46, 70, 100];
const isStamp = t => t === "num" || t === "ok" || t === "bad";
const eu = () => Math.max(ED.W, ED.H) / 1000;
function drawOp(x, o) {
  x.save(); x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = o.c; x.fillStyle = o.c; x.lineWidth = o.w || 1;
  if (o.t === "pen") { x.beginPath(); o.pts.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); if (o.pts.length === 1) x.lineTo(o.pts[0][0] + .1, o.pts[0][1]); x.stroke(); }
  else if (o.t === "arrow") { const a = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), L = Math.max(o.w * 4.2, 20); x.beginPath(); x.moveTo(o.x1, o.y1); x.lineTo(o.x2 - Math.cos(a) * L * .7, o.y2 - Math.sin(a) * L * .7); x.stroke(); x.beginPath(); x.moveTo(o.x2, o.y2); x.lineTo(o.x2 - L * Math.cos(a - .42), o.y2 - L * Math.sin(a - .42)); x.lineTo(o.x2 - L * Math.cos(a + .42), o.y2 - L * Math.sin(a + .42)); x.closePath(); x.fill(); }
  else if (o.t === "rect") x.strokeRect(Math.min(o.x1, o.x2), Math.min(o.y1, o.y2), Math.abs(o.x2 - o.x1), Math.abs(o.y2 - o.y1));
  else if (o.t === "ellipse") { x.beginPath(); x.ellipse((o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2, Math.abs(o.x2 - o.x1) / 2 || 1, Math.abs(o.y2 - o.y1) / 2 || 1, 0, 0, Math.PI * 2); x.stroke(); }
  else if (o.t === "text") { try { x.direction = "rtl"; } catch (e) {} x.font = `700 ${o.s}px Heebo, Arial`; x.textAlign = "center"; x.textBaseline = "middle"; x.lineWidth = o.s / 5; x.strokeStyle = o.c === "#ffffff" ? "#000" : "#fff"; x.strokeText(o.text, o.x, o.y); x.fillText(o.text, o.x, o.y); }
  else if (isStamp(o.t)) { const r = o.s / 2; x.beginPath(); x.arc(o.x, o.y, r, 0, Math.PI * 2); x.fill(); x.lineWidth = r * .14; x.strokeStyle = o.c === "#ffffff" ? "#111" : "#fff"; x.stroke();
    const fg = o.c === "#ffffff" || o.c === "#ffb300" ? "#111" : "#fff"; x.strokeStyle = fg; x.fillStyle = fg; x.lineWidth = r * .22;
    if (o.t === "ok") { x.beginPath(); x.moveTo(o.x - r * .45, o.y); x.lineTo(o.x - r * .1, o.y + r * .36); x.lineTo(o.x + r * .46, o.y - r * .3); x.stroke(); }
    else if (o.t === "bad") { x.beginPath(); x.moveTo(o.x - r * .36, o.y - r * .36); x.lineTo(o.x + r * .36, o.y + r * .36); x.moveTo(o.x + r * .36, o.y - r * .36); x.lineTo(o.x - r * .36, o.y + r * .36); x.stroke(); }
    else { x.font = `700 ${r * 1.2}px Heebo, Arial`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(String(o.n), o.x, o.y + r * .07); } }
  x.restore();
}
function edRender() { const c = $("#edC"), x = c.getContext("2d"); x.clearRect(0, 0, ED.W, ED.H); x.drawImage(ED.img, 0, 0, ED.W, ED.H); for (const o of ED.ops) drawOp(x, o); if (ED.draft) drawOp(x, ED.draft); }
function edFit() { const st = $("#edStage").getBoundingClientRect(), s = Math.min((st.width - 16) / ED.W, (st.height - 16) / ED.H), c = $("#edC"); c.style.width = Math.floor(ED.W * s) + "px"; c.style.height = Math.floor(ED.H * s) + "px"; }
function edBars() { $("#edTools").innerHTML = ETOOLS.map(([k, l, g]) => `<button data-et="${k}" class="${ED.tool === k ? "on" : ""}"><span class="gl">${g}</span><span>${l}</span></button>`).join(""); $("#edOpts").innerHTML = ECOL.map(c => `<button class="sw ${ED.color === c ? "on" : ""}" data-ec="${c}" style="background:${c}"></button>`).join("") + [0, 1, 2].map(i => `<button class="wd ${ED.size === i ? "on" : ""}" data-es="${i}"><i style="height:${[3, 6, 10][i]}px"></i></button>`).join(""); }
async function openEditor(src) {
  const img = await loadImg(src); const s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  Object.assign(ED, { img, W: Math.round(img.naturalWidth * s), H: Math.round(img.naturalHeight * s), ops: [], undo: [], draft: null });
  $("#cEd").hidden = false; edBars(); const c = $("#edC"); c.width = ED.W; c.height = ED.H; edFit(); edRender();
  return new Promise(r => { ED.resolve = r; });
}
function edClose(v) { $("#cEd").hidden = true; const r = ED.resolve; ED.resolve = null; if (r) r(v); }
function edPt(e) { const r = $("#edC").getBoundingClientRect(); return [(e.clientX - r.left) * ED.W / r.width, (e.clientY - r.top) * ED.H / r.height]; }
function bindChat() {
  $("#cBack").onclick = closeChat; $("#cHead").onclick = ctxPicker;
  $("#cIn").oninput = growC; $("#cIn").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer:fine)").matches) { e.preventDefault(); chatSend(); } };
  $("#cSend").onclick = chatSend; $("#cAtt").onclick = () => $("#cFile").click(); $("#cCam").onclick = () => $("#cCamIn").click();
  ["#cFile", "#cCamIn"].forEach(s => $(s).onchange = e => { addFiles(e.target.files); e.target.value = ""; });
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; let rec = null;
  if (!SR) $("#cMic").hidden = true; else $("#cMic").onclick = () => { if (rec) return rec.stop(); rec = new SR(); rec.lang = "he-IL"; rec.interimResults = true; rec.continuous = true; const base = $("#cIn").value ? $("#cIn").value + " " : "";
    rec.onresult = ev => { let s = ""; for (const r of ev.results) s += r[0].transcript; $("#cIn").value = base + s; growC(); }; rec.onend = () => { rec = null; $("#cMic").classList.remove("rec"); }; rec.onerror = ev => toast("ההקלטה נכשלה: " + ev.error); rec.start(); $("#cMic").classList.add("rec"); };
  $("#pvClose").onclick = closePv; $("#pvSend").onclick = pvSend;
  $("#pvCap").oninput = e => { const it = CH.pv.items[CH.pv.idx]; if (it) it.caption = e.target.value; };
  $("#pvRemove").onclick = () => { const it = CH.pv.items.splice(CH.pv.idx, 1)[0]; if (it) URL.revokeObjectURL(it.url); CH.pv.idx = Math.max(0, Math.min(CH.pv.idx, CH.pv.items.length - 1)); renderPv(); };
  $("#pvEdit").onclick = async () => { const it = CH.pv.items[CH.pv.idx]; if (!it) return; const r = await openEditor(it.edited || it.url); if (r) { it.edited = r; renderPv(); } };
  $("#cPv").onclick = e => { const t = e.target.closest("[data-pvi],[data-pvt],#pvAdd"); if (!t) return; if (t.id === "pvAdd") return $("#cFile").click();
    if (t.dataset.pvi) { CH.pv.idx = +t.dataset.pvi; return renderPv(); } const it = CH.pv.items[CH.pv.idx]; const v = t.dataset.pvt;
    if (v === "__all") { CH.pv.items.forEach(x => x.trade = it.trade); toast("הוחל על כל התמונות"); } else it.trade = it.trade === v ? "" : v; renderPv(); };
  $("#edTools").onclick = e => { const b = e.target.closest("button"); if (b) { ED.tool = b.dataset.et; edBars(); } };
  $("#edOpts").onclick = e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.ec) ED.color = b.dataset.ec; if (b.dataset.es) ED.size = +b.dataset.es; edBars(); };
  $("#edUndo").onclick = () => { if (ED.undo.length) { ED.ops = ED.undo.pop(); edRender(); } };
  $("#edClear").onclick = () => { if (ED.ops.length) { ED.undo.push(ED.ops.slice()); ED.ops = []; edRender(); } };
  $("#edCancel").onclick = () => edClose(null);
  $("#edDone").onclick = () => { if (!ED.ops.length) return edClose(null); ED.draft = null; edRender(); edClose($("#edC").toDataURL("image/jpeg", 0.88)); };
  const cv = $("#edC");
  cv.onpointerdown = e => { e.preventDefault(); const [px, py] = edPt(e), u = eu(), t = ED.tool;
    if (t === "text") { const v = prompt("טקסט על התמונה:"); if (v && v.trim()) { ED.undo.push(ED.ops.slice()); ED.ops.push({ t: "text", c: ED.color, s: TXS[ED.size] * u, x: px, y: py, text: v.trim() }); edRender(); } return; }
    if (isStamp(t)) { ED.undo.push(ED.ops.slice()); const o = { t, c: ED.color, s: STM[ED.size] * u, x: px, y: py }; if (t === "num") o.n = ED.ops.filter(z => z.t === "num").length + 1; ED.ops.push(o); edRender(); return; }
    try { cv.setPointerCapture(e.pointerId); } catch (x) {} const w = STR[ED.size] * u;
    ED.draft = t === "pen" ? { t, c: ED.color, w, pts: [[px, py]] } : { t, c: ED.color, w, x1: px, y1: py, x2: px, y2: py }; edRender(); };
  cv.onpointermove = e => { const d = ED.draft; if (!d) return; e.preventDefault(); const [px, py] = edPt(e); if (d.pts) d.pts.push([px, py]); else { d.x2 = px; d.y2 = py; } edRender(); };
  cv.onpointerup = cv.onpointercancel = () => { const d = ED.draft; if (!d) return; ED.draft = null; if (d.pts || Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 4 * eu()) { ED.undo.push(ED.ops.slice()); ED.ops.push(d); } edRender(); };
  window.addEventListener("resize", () => { if (!$("#cEd").hidden) edFit(); });
  $("#cLb").onclick = () => { $("#cLb").hidden = true; };
}
async function undoPlaced(ids) {
  for (const id of ids) { const t = tasks.find(x => x.id === id); for (const p of (t && t.photos) || []) await deleteDoc(doc(db, "gz_photos", p)).catch(() => {}); await del(id); }
  CH.sys = ["↩️ המשימות בוטלו."]; renderChat();
}
function showPhoto(pid) { if (!PHOTOS[pid]) return; $("#cLbImg").src = PHOTOS[pid]; $("#cLb").hidden = false; }


/* ================= לו"ז שבועי ודיווח יומי – מובנה באפליקציית הגזרות (נפרד מאפליקציית הלו"ז) ================= */
const PL = { ws: "", checks: {}, unsub: [], b: "", view: "today", day: -1 };
const DS6 = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳"], DN6 = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי"];
const RS = { done: ["✓", "בוצע"], partial: ["½", "חלקי"], not: ["✕", "לא בוצע"] }, RV = { ok: ["👍", "תקין"], bad: ["👎", "לא תקין"] };
const VAPID = "BA8ngH6mrrKiGuHA1-qFSjhXpYe2LcIGKYhYK4a5Hgwmn_7f6EC47stxosl8s0WUsRfX2qigKVAXErP3fyHuJNo";
const isoD = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const addD = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return isoD(d); };
function weekOfD(d) { d = new Date(d); d.setHours(0, 0, 0, 0); if (d.getDay() === 6) d.setDate(d.getDate() + 1); else d.setDate(d.getDate() - d.getDay()); return isoD(d); }
const todayIdx = () => { const g = new Date().getDay(); return g === 6 ? -1 : g; };
const isCtl = () => !!(ME && ME.ctl && !F.view);
const ckKey = (ws, tid, i) => ws + "_" + tid + "_" + i;
const planOf = (t, ws = PL.ws) => t.week === ws && Array.isArray(t.days) && t.days.some(Boolean) ? t.days : null;
function subPlan(ws) {
  PL.unsub.forEach(u => u()); PL.unsub = []; PL.ws = ws || PL.ws || weekOfD(new Date()); PL.checks = {};
  const put1 = (part) => s => { s.docs.forEach(d => PL.checks[d.id] = d.data()); if (part) part.ids = s.docs.map(d => d.id); if (!$("#dlg").open) render(); };
  if (ME.role === "mgr" || ME.ctl) PL.unsub.push(onSnapshot(query(collection(db, "gz_checks"), where("week", "==", PL.ws)), s => { const n = {}; s.docs.forEach(d => n[d.id] = d.data()); PL.checks = n; if (!$("#dlg").open) render(); }, e => console.warn(e)));
  else for (const k of (ME.keys || []).slice(0, 30)) PL.unsub.push(onSnapshot(query(collection(db, "gz_checks"), where("week", "==", PL.ws), where("key", "==", k)), put1(), e => console.warn(e)));
}
function ckOf(t, i, ws = PL.ws) { return PL.checks[ckKey(ws, t.id, i)] || {}; }
function planBadge(t) {
  const d = planOf(t, t.week); if (!d) return canEdit(t) ? `<button class="lzb add" data-plan="${t.id}">📅 לו"ז</button>` : "";
  const cur = t.week === PL.ws;
  const ds = d.map((v, i) => { if (!v) return ""; const k = cur ? ckOf(t, i) : {}; const c = k.s === "done" ? "ok" : k.s === "not" ? "no" : k.s ? "pt" : ""; return `<i class="${c}">${DS6[i]}${k.s ? RS[k.s][0] : ""}${k.v ? RV[k.v][0] : ""}</i>`; }).join("");
  return `<button class="lzb" data-plan="${t.id}" title="לו"ז שבוע ${dmy(t.week)}">📅${cur ? "" : " " + dmy(t.week)} ${ds}</button>`;
}
function planDlg(t) {
  const ws0 = weekOfD(new Date()), weeks = [ws0, addD(ws0, 7), addD(ws0, 14)]; if (t.week && !weeks.includes(t.week)) weeks.unshift(t.week);
  let wk = t.week && weeks.includes(t.week) ? t.week : ws0; const cur = () => planOf(t, wk) || [0, 0, 0, 0, 0, 0];
  const draw = () => { $("#plW").innerHTML = weeks.map(w => `<option value="${w}" ${w === wk ? "selected" : ""}>שבוע ${dmy(w)}–${dmy(addD(w, 5))}</option>`).join("");
    $("#plD").innerHTML = DS6.map((d, i) => `<label class="dchk"><input type="checkbox" data-pld="${i}" ${cur()[i] ? "checked" : ""}> ${d} ${dmy(addD(wk, i))}</label>`).join(""); };
  openDlg(`<h2>📅 שיבוץ בלו"ז השבועי</h2><p class="sub">${esc(t.title)} · בצלאל ${esc(t.bld)} · ${esc(t.zone)}${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}</p>
  <div class="fld"><label>שבוע</label><select id="plW"></select></div><div class="fld"><label>ימי עבודה</label><div class="chips" id="plD"></div></div>
  <div class="act"><button class="pri" id="plS">שמור</button><button id="plC">ביטול</button>${t.week ? '<button id="plR" style="color:var(--red);margin-inline-start:auto">הסר מהלו"ז</button>' : ""}</div>`);
  draw(); $("#plW").onchange = e => { wk = e.target.value; draw(); }; $("#plC").onclick = () => $("#dlg").close();
  $("#plS").onclick = () => { const days = DS6.map((_, i) => !!document.querySelector(`[data-pld="${i}"]`).checked); if (!days.some(Boolean)) return toast("סמנו לפחות יום אחד"); $("#dlg").close(); put({ ...t, week: wk, days }); toast('שובץ בלו"ז'); };
  if ($("#plR")) $("#plR").onclick = () => { $("#dlg").close(); put({ ...t, week: "", days: [] }); toast('הוסר מהלו"ז'); };
}
async function writeCk(t, i, patch) {
  const id = ckKey(PL.ws, t.id, i), ex = PL.checks[id], me = USER.email.toLowerCase();
  if ("s" in patch || "note" in patch) Object.assign(patch, { by: me, at: Date.now() });
  if ("v" in patch || "vnote" in patch) Object.assign(patch, { vby: me, vat: Date.now() });
  PL.checks[id] = { ...(ex || {}), ...patch }; render();
  try { await setDoc(doc(db, "gz_checks", id), ex ? patch : { week: PL.ws, tid: t.id, day: i, key: t.key, ...patch }, { merge: true }); }
  catch (e) { toast(e.code === "permission-denied" ? "אין לך הרשאה לדיווח הזה" : "השמירה נכשלה"); }
  // כשכל ימי המשימה דווחו "בוצע" – המשימה נסגרת
  if (patch.s === "done" && canEdit(t) && isOpen(t)) { const d = planOf(t) || []; if (d.every((v, j) => !v || (j === i ? true : (PL.checks[ckKey(PL.ws, t.id, j)] || {}).s === "done"))) { put({ ...t, status: "הושלם", closedAt: today() }); toast("כל הימים בוצעו – המשימה נסגרה ✓"); } }
}
function planTasks(b) { return tasks.filter(t => (isCtl() || canSee(t)) && planOf(t) && (!b || t.bld === b)); }
function prepView() {
  const open = tasks.filter(t => isOpen(t) && t.bld === PL.b && !F.view && canEdit(t) && !planOf(t));
  const inWeek = planTasks(PL.b);
  let h = `<p class="sub">משימות פתוחות בבצלאל ${PL.b} שעוד לא שובצו לשבוע ${dmy(PL.ws)}. לחיצה על יום משבצת את המשימה לשבוע הזה (${inWeek.length} כבר בלו"ז).</p>`;
  const groups = {}; for (const t of open) (groups[t.zone] = groups[t.zone] || []).push(t);
  if (!open.length) return h + '<div class="empty">כל המשימות הפתוחות כבר משובצות, או שאין משימות פתוחות.</div>';
  return h + `<div class="mx"><table class="lzt"><thead><tr><th>משימה</th>${DS6.map((d, i) => `<th>${d}<small>${dmy(addD(PL.ws, i))}</small></th>`).join("")}</tr></thead><tbody>` +
    Object.entries(groups).map(([z, ts]) => `<tr class="fl"><td colspan="7">${esc(z)} (${ts.length})</td></tr>` + ts.map(t => `<tr><td class="lzx">${t.sub ? `<b>${esc(subLabel(t.zone, t.sub))}</b> · ` : ""}${esc(t.title)}${t.trade ? ` <span class="trd">${esc(t.trade)}</span>` : ""}${t.week && t.week !== PL.ws ? ` <small class="sub">(שבוע ${dmy(t.week)})</small>` : ""}</td>${DS6.map((_, i) => `<td class="edc" data-pc="${t.id}|${i}"></td>`).join("")}</tr>`).join("")).join("") + `</tbody></table></div>`;
}
function togglePlanDay(t, i) {
  let days = t.week === PL.ws && Array.isArray(t.days) ? [...t.days] : [false, false, false, false, false, false];
  while (days.length < 6) days.push(false); days[i] = !days[i];
  const any = days.some(Boolean); put({ ...t, week: any ? PL.ws : "", days: any ? days : [] });
}
async function carryOver() {
  const prev = addD(PL.ws, -7), me = USER.email.toLowerCase();
  let ck = {}; try { const s = await getDocs(query(collection(db, "gz_checks"), where("week", "==", prev))); s.docs.forEach(d => ck[d.id] = d.data()); } catch (e) {}
  const L = tasks.filter(t => t.week === prev && isOpen(t) && t.bld === PL.b && canEdit(t));
  const moves = L.map(t => ({ t, days: (t.days || []).map((v, i) => v && (ck[ckKey(prev, t.id, i)] || {}).s !== "done") })).filter(x => x.days.some(Boolean));
  if (!moves.length) return toast(`אין משבוע ${dmy(prev)} משימות פתוחות שלא בוצעו`);
  if (!confirm(`להעביר ${moves.length} משימות שלא בוצעו משבוע ${dmy(prev)} לשבוע ${dmy(PL.ws)}, באותם ימים?`)) return;
  for (const x of moves) await put({ ...x.t, week: PL.ws, days: x.days, notes: (x.t.notes ? x.t.notes + " · " : "") + `הועבר משבוע ${dmy(prev)}` });
  toast(`הועברו ${moves.length} משימות`);
}
function planAiDlg() {
  openDlg(`<h2>✨ הכנת לו"ז מטקסט</h2><p class="sub">הדביקו או כתבו את תוכנית השבוע (למשל מסיכום ישיבה או מוואטסאפ). כל שורה/משפט יהפוך למשימה, ישובץ בגזרה, בדירה ובמקצוע, ובימים שנאמרו (א׳–ו׳). מה שלא נאמר לו יום – ייכנס בלי ימים.</p>
  <div class="fld"><label>שבוע</label><b>${dmy(PL.ws)}–${dmy(addD(PL.ws, 5))} · בצלאל ${PL.b}</b></div>
  <div class="fld"><textarea id="paT" style="min-height:180px" placeholder="לדוגמה:&#10;א׳-ב׳ איטום מרפסות דירות 19 ו-21 (ציקו)&#10;ג׳ אספקת מטבחים – משאית ומנוף&#10;כל השבוע תיקוני טיח בממ&quot;דים"></textarea></div>
  <div class="act"><button class="or" id="paGo">✨ צור לו"ז</button><button id="paX">ביטול</button></div><div id="paR" class="sub"></div>`);
  $("#paX").onclick = () => $("#dlg").close();
  $("#paGo").onclick = async e => {
    const lines = $("#paT").value.split(/\n+/).map(x => x.trim()).filter(x => x.length > 2); if (!lines.length) return;
    e.target.disabled = true;
    try {
      const m = await import("./bridge.js?v=6");
      const res = await m.sendToZones({ title: `לו"ז שבועי בצלאל ${PL.b}`, week: PL.ws, items: lines.map(x => ({ text: x, trade: "", blob: null, done: false, hintBld: PL.b, extra: { source: "plan-text" } })), onProgress: s => { $("#paR").textContent = s; } });
      $("#dlg").close(); toast(`נוספו ${res.length} משימות ללו"ז`); PL.view = "week"; render();
    } catch (x) { $("#paR").textContent = "נכשל: " + (x.message || x.code); e.target.disabled = false; }
  };
}
function planShare() {
  const L = planTasks(PL.b); if (!L.length) return toast('אין משימות בלו"ז');
  let m = `📅 *לו"ז שבועי – בצלאל ${PL.b}* (${dmy(PL.ws)}–${dmy(addD(PL.ws, 5))})\n`;
  DS6.forEach((d, i) => { const D = L.filter(t => t.days[i]); if (!D.length) return; m += `\n*יום ${DN6[i]} ${dmy(addD(PL.ws, i))}:*\n` + D.map(t => `• ${t.title}${t.sub ? ` (${subLabel(t.zone, t.sub)})` : ""} – ${t.zone}${t.owner ? " · " + nameOf(t.owner) : ""}`).join("\n") + "\n"; });
  msgDlg('📤 לו"ז שבועי', m);
}
function vPlan() {
  const bs = isMgr() || isCtl() ? BLDS : [...new Set(vkeys().map(k => k.split("|")[0]))]; if (!bs.includes(PL.b)) PL.b = bs[0] || "3";
  const ti = PL.ws === weekOfD(new Date()) ? todayIdx() : -1; if (PL.day < 0 || PL.day > 5) PL.day = ti >= 0 ? ti : 0;
  let h = `<h1>📅 לו"ז שבועי</h1><div class="act" style="margin:4px 0 10px"><button data-panelclose>חזרה</button>${bs.length > 1 ? bs.map(x => `<button class="${x === PL.b ? "pri" : ""}" data-plb="${x}">בצלאל ${x}</button>`).join("") : ""}<button id="bellBtn">🔔 התראת בוקר</button></div>
  <div class="act" style="margin:0 0 10px;align-items:center"><button data-plw="-7">◀</button><b>שבוע ${dmy(PL.ws)}–${dmy(addD(PL.ws, 5))}</b><button data-plw="7">▶</button>${PL.ws !== weekOfD(new Date()) ? '<button data-plw="0">השבוע</button>' : ""}</div>
  <div class="tabs mode"><button class="${PL.view === "today" ? "on" : ""}" data-plv="today">📋 דיווח יומי</button><button class="${PL.view === "week" ? "on" : ""}" data-plv="week">🗓️ טבלה שבועית</button><button class="${PL.view === "prep" ? "on" : ""}" data-plv="prep">🧩 הכנת לו"ז</button></div>`;
  const canPlan = !F.view && (ME.role === "mgr" || (ME.keys || []).some(k => k.startsWith(PL.b + "|")));
  if (canPlan) h += `<div class="act" style="margin:0 0 10px"><button class="or" data-pladd="1">＋ משימה ללו"ז</button><button class="wa" data-plai="1">✨ הכנה מטקסט</button><button data-plcarry="1">↪ העבר "לא בוצע" משבוע קודם</button><button data-plshare="1">📤 וואטסאפ</button></div>`;
  const L = planTasks(PL.b);
  if (PL.view === "week") {
    const groups = {}; for (const t of L) (groups[t.trade || "ללא מקצוע"] = groups[t.trade || "ללא מקצוע"] || []).push(t);
    h += `<div class="mx"><table class="lzt"><thead><tr><th>משימה</th>${DS6.map((d, i) => `<th class="${i === ti ? "td" : ""}">${d}<small>${dmy(addD(PL.ws, i))}</small></th>`).join("")}</tr></thead><tbody>` +
      (Object.entries(groups).map(([g, ts]) => `<tr class="fl"><td colspan="7">${esc(g)}</td></tr>` + ts.map(t => `<tr><td class="lzx"><button class="alink" data-gotot="${t.id}">${esc(t.zone)}${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}</button> ${esc(t.title)}</td>${DS6.map((_, i) => { const ed = !F.view && canEdit(t) ? ` data-pc="${t.id}|${i}" class="edc` : ' class="'; if (!t.days[i]) return `<td${ed}"></td>`; const k = ckOf(t, i); return `<td${ed} on ${k.s === "done" ? "ok" : k.s === "not" ? "no" : k.s ? "pt" : ""}">${k.s ? RS[k.s][0] : "X"}${k.v ? `<small>${RV[k.v][0]}</small>` : ""}</td>`; }).join("")}</tr>`).join("")).join("") || `<tr><td colspan="7" class="sub">אין משימות משובצות לשבוע הזה. משבצים מכפתור 📅 שעל כל משימה.</td></tr>`) +
      `</tbody></table></div><p class="sub">X מתוכנן · ✓ בוצע · ½ חלקי · ✕ לא בוצע · 👍/👎 אימות הבקר. לחיצה על משבצת מוסיפה/מורידה יום · לחיצה על הגזרה פותחת את המשימה.</p>`;
  } else if (PL.view === "prep") {
    h += prepView();
  } else {
    h += `<div class="tabs subs">${DS6.map((d, i) => `<button class="${PL.day === i ? "on" : ""}" data-pld2="${i}">${d} ${dmy(addD(PL.ws, i))}${i === ti ? " · היום" : ""} <b class="cnt">${L.filter(t => t.days[i]).length}</b></button>`).join("")}</div>`;
    const D = L.filter(t => t.days[PL.day]);
    h += D.map(t => { const k = ckOf(t, PL.day), rep = !F.view && canEdit(t), ver = isCtl();
      return `<div class="task ${k.s === "done" ? "done" : ""}"><div class="head"><div><div class="t">${esc(t.title)}</div><div class="meta">בצלאל ${esc(t.bld)} · ${esc(t.zone)}${t.sub ? " · <b>" + esc(subLabel(t.zone, t.sub)) + "</b>" : ""}${t.trade ? ` · <span class="trd">${esc(t.trade)}</span>` : ""} · ${esc(nameOf(t.owner))}</div></div>${k.s ? `<span class="st ${k.s === "done" ? "s3" : k.s === "not" ? "s2" : "s1"}">${RS[k.s][1]}</span>` : '<span class="st s0">טרם דווח</span>'}</div>
      ${k.note ? `<div class="meta">📝 ${esc(k.note)} <small>(${esc(nameOf(k.by))})</small></div>` : ""}${k.v ? `<div class="meta">${RV[k.v][0]} אימות: ${RV[k.v][1]}${k.vnote ? " – " + esc(k.vnote) : ""} <small>(${esc(nameOf(k.vby))})</small></div>` : ""}
      <div class="acts">${rep ? Object.entries(RS).map(([s, [g, l]]) => `<button class="${k.s === s ? "pri" : ""}" data-rep="${t.id}|${s}">${g} ${l}</button>`).join("") + `<button data-repn="${t.id}">📝 הערה</button>` : ""}
      ${ver ? `<span class="sub" style="align-self:center">אימות:</span>` + Object.entries(RV).map(([v, [g, l]]) => `<button class="${k.v === v ? "pri" : ""}" data-ver="${t.id}|${v}">${g} ${l}</button>`).join("") : ""}</div></div>`; }).join("") || `<div class="empty">אין משימות משובצות ליום ${DN6[PL.day]}.</div>`;
  }
  $("#main").innerHTML = h;
  $("#bellBtn").onclick = enableBell;
}
async function enableBell() {
  const ios = /iphone|ipad/i.test(navigator.userAgent), standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (ios && !standalone) return msgDlg("🔔 התראות באייפון", 'באייפון התראות עובדות רק אחרי התקנה: ב-Safari לחצו על כפתור השיתוף ← "הוספה למסך הבית", פתחו את האפליקציה מהאייקון ולחצו שוב על 🔔.');
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return toast("הדפדפן לא תומך בהתראות");
  try {
    const ms = await import("https://www.gstatic.com/firebasejs/12.6.0/firebase-messaging.js"); if (!(await ms.isSupported())) return toast("הדפדפן לא תומך בהתראות");
    if ((await Notification.requestPermission()) !== "granted") return toast("ההתראות חסומות בהגדרות הדפדפן");
    const reg = await navigator.serviceWorker.ready;
    const tok = await ms.getToken(ms.getMessaging(fbApp), { vapidKey: VAPID, serviceWorkerRegistration: reg }); if (!tok) throw new Error("no token");
    await setDoc(doc(db, "gz_tokens", tok.slice(-60).replace(/[^A-Za-z0-9_-]/g, "_")), { email: USER.email.toLowerCase(), token: tok, at: Date.now(), ua: navigator.userAgent.slice(0, 120) });
    ms.onMessage(ms.getMessaging(fbApp), p => { const n = p.notification || {}; toast((n.title || "") + " — " + (n.body || "")); });
    toast("🔔 הופעל: כל בוקר ב-06:00 (א׳–ו׳) תקבלו את משימות היום");
  } catch (e) { console.warn(e); toast("לא הצלחתי להפעיל התראות (" + (e.code || e.message) + ")"); }
}
/* ---------- דיאלוגים ---------- */
function openDlg(h) { $("#dlgb").innerHTML = h; $("#dlg").showModal(); }
function editDlg(t, preset, fresh, onDone, planInit) {
  const isNew = !t || !!fresh; const myKeys = ME.role === "mgr" ? allKeys() : ME.keys;
  const [pb, pz] = (preset || myKeys[0]).split("|");
  t = t || { id: uid(), title: "", bld: pb, zone: pz, sub: F.sub && preset === F.zone ? F.sub : "", trade: F.tr && preset === F.zone ? F.tr : "", owner: ME.role === "mgr" ? "" : USER.email.toLowerCase(), priority: "רגילה", status: "פתוח", notes: "", due: "", focus: false, created: today(), closedAt: "", blockedAt: "" };
  const blds = [...new Set(myKeys.map(k => k.split("|")[0]))];
  openDlg(`<h2>${isNew ? "משימה חדשה" : "עריכת משימה"}</h2>
  <div class="fld"><label>כותרת</label><input id="fT" value="${esc(t.title)}" placeholder="מה צריך לעשות"></div>
  <div class="row2"><div class="fld"><label>בניין</label><select id="fB" ${blds.length < 2 ? "disabled" : ""}>${blds.map(b => `<option value="${b}" ${t.bld === b ? "selected" : ""}>בצלאל ${b}</option>`).join("")}</select></div><div class="fld"><label>אזור</label><select id="fZ"></select></div></div>
  <div class="row2"><div class="fld" id="fSubW"><label>תת-גזרה</label><select id="fSub"></select></div><div class="fld"><label>מקצוע</label><select id="fTr"><option value="">— ללא —</option>${[...new Set([...tradesList(), ...(t.trade ? [t.trade] : [])])].map(x => `<option ${t.trade === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div></div>
  <div class="row2"><div class="fld"><label>אחראי</label><select id="fO"></select></div><div class="fld"><label>עדיפות</label><select id="fP">${PRI.map(p => `<option ${t.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select></div></div>
  <div class="row2"><div class="fld"><label>סטטוס</label><select id="fS">${ST.map(s => `<option ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></div><div class="fld"><label>יעד</label><input type="date" id="fD" value="${esc(t.due)}"></div></div>
  <div class="fld"><label>הערות שטח</label><textarea id="fN">${esc(t.notes)}</textarea></div>
  <div class="fld"><label>📅 לו"ז שבועי</label><div class="row2"><select id="fW"></select><div class="chips" id="fDays"></div></div></div>
  <div class="act"><button class="pri" id="fSave">שמור</button><button id="fCancel">ביטול</button>${isNew ? "" : `<button id="fDel" style="color:var(--red);margin-inline-start:auto">מחק</button>`}</div>`);
  const fillZ = () => { const b = $("#fB").value; $("#fZ").innerHTML = myKeys.filter(k => k.startsWith(b + "|")).map(k => k.split("|")[1]).map(z => `<option ${t.zone === z ? "selected" : ""}>${esc(z)}</option>`).join(""); fillO(); fillS(); };
  const fillS = () => { const b = $("#fB").value, z = $("#fZ").value, L = subsOf(b, z); $("#fSubW").hidden = !L.length; $("#fSub").innerHTML = `<option value="">— כללי (כל ${esc(z)}) —</option>` + L.map(x => `<option value="${esc(x)}" ${t.sub === x ? "selected" : ""}>${esc(subLabel(z, x))}</option>`).join(""); };
  const fillO = () => { const k = K($("#fB").value, $("#fZ").value); const c = ROSTER.filter(r => r.role === "mgr" || (r.keys || []).includes(k)); const def = c.some(r => r.id === t.owner) ? t.owner : (c.find(r => r.role !== "mgr") || c[0] || {}).id; $("#fO").innerHTML = c.map(r => `<option value="${esc(r.id)}" ${def === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join(""); };
  const ws0 = weekOfD(new Date()); let fw = (planInit && planInit.week) || t.week || "";
  const wopts = [...new Set([fw, ws0, addD(ws0, 7), addD(ws0, 14)].filter(Boolean))];
  let fdays = t.week === fw && Array.isArray(t.days) ? [...t.days] : [false, false, false, false, false, false];
  const drawW = () => { $("#fW").innerHTML = `<option value="">— לא בלו"ז —</option>` + wopts.map(w => `<option value="${w}" ${w === fw ? "selected" : ""}>שבוע ${dmy(w)}</option>`).join("");
    $("#fDays").innerHTML = fw ? DS6.map((d, i) => `<label class="dchk"><input type="checkbox" data-fd="${i}" ${fdays[i] ? "checked" : ""}> ${d} ${dmy(addD(fw, i))}</label>`).join("") : ""; };
  drawW(); $("#fW").onchange = e => { fw = e.target.value; fdays = t.week === fw && Array.isArray(t.days) ? [...t.days] : [false, false, false, false, false, false]; drawW(); };
  fillZ(); $("#fB").onchange = fillZ; $("#fZ").onchange = () => { fillO(); fillS(); }; $("#fCancel").onclick = () => { $("#dlg").close(); if (onDone) onDone(); };
  if ($("#fDel")) $("#fDel").onclick = () => { if ($("#fDel").dataset.sure) { $("#dlg").close(); del(t.id); } else { $("#fDel").dataset.sure = 1; $("#fDel").textContent = "לחצו שוב למחיקה"; } };
  $("#fT").onblur = () => { if (!$("#fTr").value) { const c = classify($("#fT").value); if (c) $("#fTr").value = c; } };
  $("#fSave").onclick = () => { const title = $("#fT").value.trim(); if (!title) return $("#fT").focus(); const s = $("#fS").value;
    const n = { ...t, title, bld: $("#fB").value, zone: $("#fZ").value, sub: $("#fSubW").hidden ? "" : $("#fSub").value, trade: $("#fTr").value, owner: $("#fO").value || "", priority: $("#fP").value, status: s, due: $("#fD").value, notes: $("#fN").value.trim() };
    if (s === "הושלם" && t.status !== "הושלם") n.closedAt = today(); if (s !== "הושלם") n.closedAt = ""; if (s === "חסם" && t.status !== "חסם") n.blockedAt = today();
    const dd = DS6.map((_, i) => !!(document.querySelector(`[data-fd="${i}"]`) || {}).checked); if (fw && dd.some(Boolean)) { n.week = fw; n.days = dd; } else { n.week = ""; n.days = []; }
    $("#dlg").close(); put(n); toast("נשמר"); if (onDone) onDone(); };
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
  const b = writeBatch(db); L.forEach(t => b.set(doc(db, "gz_tasks", t.id), t)); await b.commit(); toast("נטענו " + L.length + " משימות");
}
/* ---------- אירועים ---------- */
document.addEventListener("click", e => {
  const T = e.target.closest("button,[data-zone],[data-status],[data-cphoto],[data-pc]"); if (!T) return; const d = T.dataset;
  if (T.id === "logout") return signOut(auth);
  if (T.id === "admin") { F.panel = "admin"; MYPROJ = null; return render(); }
  if (T.id === "zonesBtn") { F.panel = "zones"; return render(); }
  if (T.id === "dupsBtn") { F.panel = "dups"; F.view = ""; render(); return window.scrollTo(0, 0); }
  if ("dupall" in d) { DUPALL = !DUPALL; return render(); }
  if (d.dupmerge) return mergeGroup(d.dupmerge);
  if (d.dupign) return ignoreGroup(d.dupign);
  if (d.dupunig) return unignorePair(d.dupunig);
  if (d.dupundo) return undoMerge([d.dupundo]);
  if (d.znew || d.zsave || d.zdel || d.zrm) return zAct(d, T);
  if ("sub" in d) { F.sub = d.sub; return render(); }
  if ("mode" in d) { F.mode = d.mode; return render(); }
  if ("tr" in d) { F.tr = d.tr; return render(); }
  if (d.zcell) { const [r, c] = d.zcell.split("§"); F.sub = r; F.tr = c; F.mode = ""; return render(); }
  if (d.trsave) { const L = [...new Set($("#trL").value.split(/[,،\n]/).map(x => x.trim()).filter(Boolean))]; return setDoc(doc(db, "gz_meta", "main"), { trades: L }, { merge: true }).then(() => toast("נשמר")).catch(() => toast("אין הרשאה")); }
  if (d.aptc) { const [b, tid, a] = d.aptc.split("|"); return setAptCell(b, tid, a); }
  if (d.gotoapt) { const [b, a] = d.gotoapt.split("|"); F.panel = ""; F.zone = K(b, "דירות"); F.sub = a; return render(); }
  if (d.viewas) { F.view = d.viewas; F.zone = ""; F.sub = ""; F.panel = ""; return render(); }
  if (d.status) { F.panel = "apt" + d.status; F.trade = ""; return render(); }
  if ("trade" in d) { F.trade = d.trade; return render(); }
  if (d.apt) return setApt(F.panel.slice(3), d.apt);
  if (T.id === "seed") { T.disabled = true; return seed().catch(() => toast("אין הרשאה")); }
  if (d.act) { if (d.act === "morning") msgDlg("☀️ סטטוס בוקר", morning()); else if (d.act === "evening") msgDlg("🌙 סיכום ערב", evening()); else F.panel = F.panel === d.act ? "" : d.act; return render(); }
  if ("panelclose" in d) { F.panel = ""; return render(); }
  if (d.zone) { F.zone = F.zone === d.zone ? "" : d.zone; F.sub = ""; F.tr = ""; F.mode = ""; return render(); }
  if ("closezone" in d) { F.zone = ""; return render(); }
  if (d.tab) { F.zone = d.tab; F.sub = ""; F.tr = ""; F.mode = ""; return render(); }
  if (d.ai) return aiDlg();
  if (d.plan) return planDlg(tasks.find(t => t.id === d.plan));
  if (d.lozp) { F.panel = "loz"; PL.day = -1; return render(); }
  if (d.plb) { PL.b = d.plb; return render(); }
  if (d.plw) { subPlan(d.plw === "0" ? weekOfD(new Date()) : addD(PL.ws, +d.plw)); PL.day = -1; return render(); }
  if (d.plv) { PL.view = d.plv; return render(); }
  if (d.pc) { const [id, i] = d.pc.split("|"); const t = tasks.find(x => x.id === id); if (t) togglePlanDay(t, +i); return; }
  if (d.pladd) { const k = myKeys().find(x => x.startsWith(PL.b + "|")) || myKeys()[0]; return editDlg(null, k, false, null, { week: PL.ws }); }
  if (d.plai) return planAiDlg();
  if (d.plcarry) return carryOver();
  if (d.plshare) return planShare();
  if ("pld2" in d) { PL.day = +d.pld2; return render(); }
  if (d.rep) { const [id, st] = d.rep.split("|"); const t = tasks.find(x => x.id === id); const k = ckOf(t, PL.day); return writeCk(t, PL.day, { s: k.s === st ? "" : st }); }
  if (d.repn) { const t = tasks.find(x => x.id === d.repn); const k = ckOf(t, PL.day); const v = prompt("הערה לדיווח:", k.note || ""); if (v !== null) writeCk(t, PL.day, { note: v.trim() }); return; }
  if (d.ver) { const [id, v] = d.ver.split("|"); const t = tasks.find(x => x.id === id); const k = ckOf(t, PL.day); let vn = k.vnote || ""; if (v === "bad" && k.v !== "bad") { vn = prompt("מה לא תקין?", vn) || ""; } return writeCk(t, PL.day, { v: k.v === v ? "" : v, vnote: vn }); }
  if (d.gotot) { const t = tasks.find(y => y.id === d.gotot); if (t) { F.panel = ""; F.zone = t.key; F.sub = t.sub || ""; F.mode = ""; F.tr = ""; } return render(); }
  if ("chat" in d) { const [b, z, sub] = (d.chat || "").split("|"); return openChat({ b: b || "", z: z || "", sub: sub || "" }); }
  if (d.cundo) return undoPlaced(d.cundo.split(","));
  if (d.cphoto) { loadPhoto(d.cphoto); return setTimeout(() => showPhoto(d.cphoto), PHOTOS[d.cphoto] ? 0 : 900); }
  if (d.add) return editDlg(null, d.add);
  if (d.edit) return editDlg(tasks.find(t => t.id === d.edit));
  if (d.set) { const [id, s] = d.set.split("|"); const t = { ...tasks.find(x => x.id === id), status: s }; t.closedAt = s === "הושלם" ? today() : ""; return put(t); }
  if (d.block) { put({ ...tasks.find(x => x.id === d.block), status: "חסם", blockedAt: today() }); return toast("⛔ עלה לאמיל"); }
  if (d.focus) { const t = tasks.find(x => x.id === d.focus); return put({ ...t, focus: !t.focus }); }
  if (d.ctl) { const r = ROSTER.find(x => x.id === d.ctl); return (async () => { for (const x of samePerson(d.ctl)) await updateDoc(doc(db, "gz_roster", x.id), { ctl: !r.ctl }).catch(() => toast("אין הרשאה")); })(); }
  if (d.uedit) return userDlg(d.uedit);
  if (d.unassign) { if (T.dataset.sure) return deleteDoc(doc(db, "gz_roster", d.unassign)).catch(() => toast("אין הרשאה")); T.dataset.sure = 1; T.textContent = "לחצו שוב לאישור"; }
});
document.addEventListener("change", async e => { const lb = e.target.dataset && e.target.dataset.link;
  const dk = e.target.dataset && e.target.dataset.dupkeep; if (dk) { const i = dk.lastIndexOf("|"); DUPSEL[dk.slice(0, i)] = dk.slice(i + 1); return render(); }
  const za = e.target.dataset && e.target.dataset.zadd;
  if (za && e.target.value) { try { for (const r of samePerson(e.target.value)) await updateDoc(doc(db, "gz_roster", r.id), { keys: arrayUnion(za) }); toast("האחראי שויך"); syncRoles(true); } catch (x) { toast("אין הרשאה"); } return; }
  if (lb) { try { await setDoc(doc(db, "gz_meta", "main"), { links: { ...LINKS, [lb]: e.target.value } }, { merge: true }); toast("נשמר"); } catch (x) { toast("אין הרשאה"); } return; }
  if (e.target.id === "viewAs") { F.view = e.target.value; F.zone = ""; F.sub = ""; F.panel = ""; render(); } });

/* ---------- הפעלה ---------- */
bindChat();
if (!configured) render();
else {
  if (isSignInWithEmailLink(auth, location.href)) {
    let em = ""; try { em = localStorage.getItem("bstat-em") || ""; } catch (x) {}
    if (!em) em = (prompt("לאישור הכניסה – הקלידו שוב את האימייל:") || "").trim().toLowerCase();
    if (em) signInWithEmailLink(auth, em, location.href).then(() => history.replaceState(null, "", location.pathname)).catch(() => { loginMsg = "הקישור לא תקף או שפג תוקפו – בקשו קישור חדש."; render(); });
  }
  onAuthStateChanged(auth, async u => {
    USER = u; ME = null; tasks = []; ALLT = []; DUPSEL = {}; dupCache = null; if (taskUnsub) taskUnsub(); taskUnsub = null; taskSig = ""; unsub.forEach(x => x()); unsub = []; aptUnsub.forEach(x => x()); aptUnsub = []; PL.unsub.forEach(x => x()); PL.unsub = []; PROJ = {}; CELLS = {}; PERR = {}; LINKS = {};
    if (!u) return render();
    const em = u.email.toLowerCase();
    unsub.push(onSnapshot(doc(db, "gz_roster", em), s => {
      const had = !!ME;
      if (s.exists()) ME = { id: s.id, ...s.data() };
      else if (SUPER.includes(em)) { ME = { id: em, ...PROFILES.idan, profile: "idan" }; setDoc(doc(db, "gz_roster", em), { ...PROFILES.idan, profile: "idan" }).catch(e => console.warn(e)); }
      else ME = null;
      if (ME && !had) { const keep = unsub.shift(); subscribe(); unsub.unshift(keep); }
      render();
    }, e => { console.warn(e); RULES_ERR = e.code === "permission-denied"; render(); }));
  });
}
