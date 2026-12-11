import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, GoogleAuthProvider, signInWithPopup, signInWithRedirect, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, onSnapshot, setDoc, updateDoc, arrayUnion, arrayRemove, deleteDoc, getDocs, query, where, writeBatch } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { BLDS as BZ_BLDS, ZONES, ST, PRI, K, ALLKEYS, DEFZ, DEFT, TKW, PROFILES, SUPER, cleanTitle, isJunkLine, headerCtx, sameTitle, encodePhoto } from "./shared.js?v=16";

const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const dmy = s => s ? s.slice(8, 10) + "." + s.slice(5, 7) : "";
const uid = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- מבנה הפרויקט ---------- */
/* ---------- פרויקטים: בצלאל 3 ו-5 הוא הפרויקט הראשון; פרויקטים נוספים נשמרים ב-gz_meta/main.sites ----------
   לכל בניין מזהה ייחודי (בבצלאל "3" ו-"5", בפרויקט חדש "b…"), ולכן המפתחות bld|zone וכללי האבטחה לא משתנים */
let BLDS = BZ_BLDS.slice(), SITES_META = {}, ALLT = [];
const BZ = { id: "bz", name: "בצלאל 3 ו-5", blds: [{ id: "3", name: "בצלאל 3" }, { id: "5", name: "בצלאל 5" }] };
const sitesAll = () => [BZ, ...Object.entries(SITES_META).map(([id, x]) => ({ id, ...x, blds: x.blds || [] })).sort((a, b) => (a.at || 0) - (b.at || 0))];
const bName = b => { for (const x of sitesAll()) { const y = x.blds.find(z => z.id === b); if (y) return y.name; } return "בניין " + b; };
const isSuperMe = () => !!USER && SUPER.includes(USER.email.toLowerCase());
const sitesVisible = () => !ME ? [] : (ME.role === "mgr" || ME.ctl) ? sitesAll() : sitesAll().filter(x => (ME.keys || []).some(k => x.blds.some(y => y.id === k.split("|")[0])));
const curSite = () => sitesAll().find(x => x.id === F.site) || BZ;
const siteName = () => curSite().name;
// הפרויקט הנוכחי קובע את הבניינים (BLDS) ואת המשימות שמוצגות (tasks)
function applySite() {
  const vis = sitesVisible(); if (vis.length && !vis.some(x => x.id === F.site)) F.site = vis[0].id;
  BLDS = curSite().blds.map(x => x.id); tasks = ALLT.filter(t => BLDS.includes(t.bld));
  if (!BLDS.includes(PL.b)) PL.b = BLDS[0] || "";
  try { localStorage.setItem("gz_site", F.site); } catch (e) {}
}
let STRUCT = {}; // gz_meta/main.zones: { "3": [{ n, subs: [] }], ... }
const zonesOf = b => (STRUCT[b] && STRUCT[b].length) ? STRUCT[b].map(z => z.n) : (DEFZ[b] || []);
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

let USER = null, ME = null, ROSTER = [], tasks = [], unsub = [], F = { site: (() => { try { return localStorage.getItem("gz_site") || "bz"; } catch (e) { return "bz"; } })(), zone: "", panel: "", view: "", trade: "", sub: "", mode: "", tr: "" };
let RULES_ERR = false, LINKS = {}, PROJ = {}, CELLS = {}, PERR = {}, aptUnsub = [], MYPROJ = null, loginMsg = "";
const isMgr = () => ME && ME.role === "mgr" && !F.view;
const viewer = () => !F.view ? ME : F.view.startsWith("p:") ? { id: F.view, ...PROFILES[F.view.slice(2)] } : ROSTER.find(r => r.id === F.view);
const vkeys = () => ((viewer() || {}).keys || []).filter(k => BLDS.includes(k.split("|")[0]));
const canSee = t => isMgr() || (ME && ME.ctl && !F.view) || vkeys().includes(t.key);
// מנהל ממשיך לערוך גם במצב "צפה כ…" (פותח ומטפל במשימות של האחראי); אחראי גזרה – רק בגזרות שלו
const canEdit = t => !!ME && (ME.role === "mgr" || (!F.view && (ME.keys || []).includes(t.key)));
const isOpen = t => t.status !== "הושלם";
const rank = t => (t.status === "חסם" ? 0 : 1) * 10 + (t.focus ? 0 : 1) * 5 + PRI.indexOf(t.priority);
const nameOf = em => (ROSTER.find(r => r.id === em) || {}).name || em || "";
const toast = m => { const d = document.createElement("div"); d.textContent = m; d.style.cssText = "position:fixed;bottom:84px;inset-inline:16px;margin:auto;max-width:420px;background:#0F172A;color:#fff;padding:10px 14px;border-radius:10px;z-index:20;text-align:center"; document.body.appendChild(d); setTimeout(() => d.remove(), 2400); };

/* ---------- כתיבה ---------- */
/* משימה חדשה – setDoc. משימה קיימת – updateDoc רק לשדות שהשתנו מול העותק שממנו התחילה העריכה (base),
   כדי ששני משתמשים שמשנים שדות שונים באותה משימה לא ידרסו זה את זה. */
const sameVal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function taskDiff(t, base) {
  const up = {};
  for (const [k, v] of Object.entries(t)) if (k !== "id" && !k.startsWith("_") && v !== undefined && !sameVal(v, base[k])) up[k] = v;
  return up;
}
async function put(t, base = tasks.find(x => x.id === t.id)) {
  t.key = K(t.bld, t.zone);
  try {
    if (!base) { t.updated = today(); t.updatedBy = USER.email; t.createdBy = t.createdBy || USER.email.toLowerCase(); t.created = t.created || today(); t.at = t.at || Date.now(); await setDoc(doc(db, "gz_tasks", t.id), t); return; }
    const up = taskDiff(t, base); if (!Object.keys(up).length) return;
    up.updated = today(); up.updatedBy = USER.email;
    await updateDoc(doc(db, "gz_tasks", t.id), up);
  } catch (e) { toast((e.code === "not-found" ? "המשימה נמחקה בינתיים" : "אין הרשאה או אין חיבור") + " – " + (e.code || "")); }
}
async function del(id) {
  const t = tasks.find(x => x.id === id) || { id, photos: [] };
  try { await deleteDoc(doc(db, "gz_tasks", id)); } catch (e) { return toast("אין הרשאה למחיקה"); }
  await delPhotos(t);
}
// מחיקת התמונות של משימה שנמחקה: מה שרשום ב-photos וגם כל מסמך ב-gz_photos שמצביע עליה (task)
async function delPhotos(t) {
  const ids = new Set(t.photos || []);
  try { const q = ME.role === "mgr" ? query(collection(db, "gz_photos"), where("task", "==", t.id)) : query(collection(db, "gz_photos"), where("task", "==", t.id), where("key", "==", t.key));
    (await getDocs(q)).docs.forEach(d => ids.add(d.id)); } catch (e) { console.warn("photos", e); }
  for (const p of ids) { await deleteDoc(doc(db, "gz_photos", p)).catch(e => console.warn("photo", p, e)); delete PHOTOS[p]; delete THUMB[p]; }
}

/* ---------- מינויים לנתונים ---------- */
function subscribe() {
  unsub.forEach(u => u()); unsub = [];
  unsub.push(onSnapshot(collection(db, "gz_roster"), s => { ROSTER = s.docs.map(d => ({ id: d.id, ...d.data() })); ME = ROSTER.find(r => r.id === USER.email.toLowerCase()) || ME; applySite(); subTasks(); liveRender(); }, e => console.warn(e)));
  unsub.push(onSnapshot(doc(db, "gz_meta", "main"), s => { const md = s.exists() ? s.data() : {}; LINKS = md.links || {}; STRUCT = md.zones || {}; TRADES = md.trades || null; SITES_META = md.sites || {}; applySite(); subApts(); liveRender(); }, e => console.warn(e)));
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
  if (keys && !keys.length) { ALLT = []; applySite(); taskUnsub = () => {}; return; }
  const onErr = e => toast("שגיאת הרשאות: " + e.code), redraw = liveRender;
  if (!keys) { taskUnsub = onSnapshot(collection(db, "gz_tasks"), s => { ALLT = s.docs.map(d => ({ ...d.data(), id: d.id })); applySite(); migrateSubs(); redraw(); }, onErr); return; }
  const parts = {}; // מאזין נפרד לכל גזרה – תואם לכללי האבטחה
  const us = keys.map(k => onSnapshot(query(collection(db, "gz_tasks"), where("key", "==", k)), s => { parts[k] = s.docs.map(d => ({ ...d.data(), id: d.id })); ALLT = Object.values(parts).flat(); applySite(); redraw(); }, onErr));
  taskUnsub = () => us.forEach(u => u());
}

/* ---------- תצוגה ---------- */
function viewOpts() {
  const seen = new Set(); let o = "";
  for (const r of ROSTER.filter(r => r.role !== "mgr" && (r.keys || []).some(k => BLDS.includes(k.split("|")[0])))) { if (seen.has(r.profile + r.name)) continue; seen.add(r.profile + r.name); o += `<option value="${esc(r.id)}" ${F.view === r.id ? "selected" : ""}>צפה כ: ${esc(r.name)}</option>`; }
  if (curSite().id === "bz") for (const [k, p] of Object.entries(PROFILES)) if (p.role !== "mgr" && !ROSTER.some(r => r.profile === k)) o += `<option value="p:${k}" ${F.view === "p:" + k ? "selected" : ""}>צפה כ: ${esc(p.name)} (לא שויך)</option>`;
  return o;
}
function topbar() {
  const bn = document.getElementById("brandN"); if (bn) bn.textContent = ME ? siteName() : "בצלאל 3 ו-5"; document.title = (ME ? siteName() : "בצלאל 3 ו-5") + " · גזרות";
  if (!ME) { $("#me").innerHTML = ""; return; }
  let h = `<span class="pill ${ME.role === "mgr" ? "or" : ME.x ? "tl" : ""}">${esc(ME.name)} · ${esc(ME.title)}</span>`;
  const vis = sitesVisible();
  if (vis.length > 1 || isSuperMe()) h += `<select id="siteSel" style="width:auto;min-height:38px;font-weight:700" aria-label="פרויקט">${vis.map(x => `<option value="${esc(x.id)}" ${x.id === curSite().id ? "selected" : ""}>🏗 ${esc(x.name)}</option>`).join("")}${isSuperMe() ? '<option value="__new">＋ פרויקט חדש…</option>' : ""}</select>`;
  if (ME.role === "mgr") h += `<select id="viewAs" style="width:auto;min-height:38px"><option value="">תמונת מצב מלאה</option>${viewOpts()}</select><button id="zonesBtn" style="min-height:38px">גזרות ואחראים</button><button id="admin" style="min-height:38px">משתמשים</button>`;
  h += `<a href="../photo-notes/" target="_blank" rel="noopener" class="nlink" title="פתקי שטח עם תמונות – משם מעבירים הכול לגזרות בלחיצה">📝 Notesapp</a><button id="logout" style="min-height:38px">יציאה</button>`;
  $("#me").innerHTML = h;
}
/* ---------- רינדור יציב: גלילה, הקלדה ועדכונים של אחרים ---------- */
let lastSig = null, jumpZone = false, forceY = null, zoneBackY = null, pendingLive = false;
const SCROLLY = {}; // מקום הגלילה של כל מסך – "חזרה" חוזרת אליו
const screenSig = () => F.panel + "§" + F.view;
// שדה בפוקוס או עם טקסט שלא נשמר בתוך #main – לא בונים את המסך מחדש מתחתיו
function busyInput() {
  const m = $("#main"), a = document.activeElement;
  if (a && m.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  return [...m.querySelectorAll("input,textarea")].some(el => el.type === "checkbox" || el.type === "radio" ? el.checked !== el.defaultChecked : el.value !== el.defaultValue);
}
function updBadge(on) {
  let b = document.getElementById("upd");
  if (!on) { if (b) b.hidden = true; return; }
  if (!b) { b = document.createElement("button"); b.id = "upd"; b.type = "button"; b.textContent = "🔄 יש עדכונים – לחיצה לרענון";
    b.style.cssText = "position:fixed;bottom:calc(env(safe-area-inset-bottom) + 140px);inset-inline:0;margin:0 auto;width:max-content;max-width:90vw;z-index:7;background:var(--tl);color:#fff;border-color:var(--tl);border-radius:999px;box-shadow:0 2px 10px rgba(0,0,0,.2)";
    b.onclick = e => { e.stopPropagation(); render(); }; document.body.appendChild(b); }
  b.hidden = false;
}
// רינדור שמגיע מעדכון במסד (snapshot): נדחה כשדיאלוג פתוח או כשמקלידים, ושומר את מקום הגלילה
function liveRender() {
  if ($("#dlg").open || busyInput()) { pendingLive = true; updBadge(true); return; }
  render();
}
const flushLive = () => setTimeout(() => { if (pendingLive) liveRender(); }, 0);
$("#dlg").addEventListener("close", flushLive);
$("#main").addEventListener("focusout", flushLive);
const markSaved = el => { if (el) { el.defaultValue = el.value; } flushLive(); };
function render() {
  const sig = screenSig(), y = window.scrollY;
  if (lastSig !== null && sig !== lastSig) SCROLLY[lastSig] = y;
  const target = forceY !== null ? forceY : sig === lastSig ? y : (SCROLLY[sig] || 0);
  forceY = null; lastSig = sig; pendingLive = false; updBadge(false);
  renderView();
  if (F.panel === "chat") return;
  if (Math.abs(window.scrollY - target) > 1) window.scrollTo(0, target);
  if (jumpZone) { jumpZone = false; const el = document.getElementById("zl"); // גלילה לגזרה רק כשהמשתמש עצמו פתח אותה
    if (el) window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - ($(".top") ? $(".top").offsetHeight : 0) - 8)); }
}
function renderView() {
  topbar(); $("#bar").hidden = !ME;
  if (!configured) return vSetup();
  if (!USER) return vLogin();
  if (!ME) return vPending();
  document.querySelectorAll(".bar button").forEach(b => b.classList.toggle("on", b.dataset.act === F.panel));
  const mine = tasks.filter(canSee);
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
  const L = tasks; let h = `<h1>תמונת מצב – ${esc(siteName())}</h1><p class="sub">${esc(ME.desc)}</p><div class="act"><button class="wa big" data-chat="">💬 הכנסת משימות</button><button class="or big" data-add="${esc(allKeys()[0] || "")}">＋ טופס משימה</button><button class="big" data-lozp="1">📅 לו"ז השבוע</button>${XPB}</div>` + (allKeys().length ? "" : `<div class="note">📁 הפרויקט עוד ריק. מתחילים במסך "גזרות ואחראים": מוסיפים גזרות לכל בניין ומשייכים אחראים. אחר כך מכניסים משימות.<div class="act" style="margin-top:8px"><button class="or" id="zonesBtn2">🗂 גזרות ואחראים</button></div></div>`) + kpis(L);
  if (!allKeys().length) {}
  else if (!L.length && curSite().id !== "bz") h += `<div class="note">אין עדיין משימות בפרויקט.</div>`;
  else if (!L.length) h += `<div class="note">אין עדיין משימות. <button id="seed" class="or" style="margin-inline-start:8px">טען נתוני פתיחה</button></div>`;
  const bl = L.filter(t => t.status === "חסם").sort((a, b) => (a.blockedAt || "").localeCompare(b.blockedAt || ""));
  if (bl.length) h += `<h2>⛔ חסמים – לטיפול אמיל היום</h2>` + bl.map(card).join("");
  h += `<h2>אזורים</h2><div class="board">` + BLDS.map(b => `<div class="bld"><h3>${bName(b)}</h3>${aptRow(b)}${[...new Set([...zonesOf(b), ...L.filter(t => t.bld === b).map(t => t.zone)])].map(z => { const zt = L.filter(t => t.key === K(b, z)); const o = zt.filter(isOpen).length, k = zt.filter(t => t.status === "חסם").length; const x = z === 'ספקים ולו"ז' || z === "טופס 4";
    return `<div class="zone ${x ? "x" : ""}" data-zone="${esc(K(b, z))}"><div><b>${esc(z)}</b><div class="who">${esc(ownerFor(b, z))}${zonePct(L, K(b, z)) !== null ? ` · <span class="pct">${zonePct(L, K(b, z))}% הושלם</span>` : ""}</div></div><div class="n">${o}</div><div class="b">${k ? k + " חסמים" : ""}</div><button class="addz" data-add="${esc(K(b, z))}" aria-label="משימה חדשה ב${esc(z)}">＋</button></div>`; }).join("")}</div>`).join("") + `</div>`;
  h += teamBox();
  if (F.zone) { const [b, z] = F.zone.split("|"); h += `<h2 id="zl">${bName(b)} · ${esc(z)}${F.sub ? " · " + esc(subLabel(z, F.sub)) : ""}</h2><div class="act" style="margin:0 0 10px"><button class="wa" data-chat="${esc(F.zone + "|" + F.sub)}">💬 הכנסת משימות</button><button class="or" data-add="${esc(F.zone)}">＋ טופס</button>${XPB}<button data-closezone>סגור</button></div>` + zoneBody(L, F.zone); }
  $("#main").innerHTML = h;
}
function vZone(L) {
  const v = viewer(); const ks = vkeys(); if (!ks.includes(F.zone)) { F.zone = ks[0] || ""; F.sub = ""; }
  if (!ks.length) { $("#main").innerHTML = `<h1>${esc(v.name)}</h1><div class="note">עדיין לא שויכו ${F.view ? "לו" : "לך"} גזרות. ${F.view ? 'משייכים במסך "גזרות ואחראים".' : "בקשו מעידן לשייך."}</div>`; return; }
  const multiB = new Set(ks.map(k => k.split("|")[0])).size > 1;
  let h = (F.view ? `<div class="note">מצב צפייה: כך ${esc(v.name)} רואה את האפליקציה. ${ME.role === "mgr" ? "כמנהל אפשר לפתוח כל משימה, לעדכן ולערוך." : "עריכה כבויה."}</div>` : "") + (curSite().id === "bz" ? `<h1>${esc(v.name)} – ${esc(v.title)}</h1><p class="sub">${esc(v.desc)}</p>` : `<h1>${esc(v.name)} – ${esc(siteName())}</h1>`) + kpis(L);
  const bs = [...new Set(ks.map(k => k.split("|")[0]))];
  h += `<div class="act" style="margin:6px 0 0">${bs.map(b => `<button data-status="${b}">📊 סטטוס דירות${bs.length > 1 ? " · " + bName(b) : ""}</button>`).join("")}</div>`;
  h += `<div class="tabs">${ks.map(k => { const [b, z] = k.split("|"); const n = L.filter(t => t.key === k && isOpen(t)).length; return `<button class="${F.zone === k ? "on" : ""}" data-tab="${esc(k)}">${multiB ? bName(b) + " · " : ""}${esc(z)} (${n})</button>`; }).join("")}</div>`;
  const ZL = zoneTasks(L, F.zone); const [zb, zz] = F.zone.split("|");
  h += `<div class="act" style="margin:0 0 12px">${F.view && ME.role !== "mgr" ? "" : `<button class="wa big" data-chat="${esc(F.zone + "|" + F.sub)}">💬 הכנסת משימות${F.sub ? " · " + esc(subLabel(zz, F.sub)) : ""}</button><button class="big" data-lozp="1">📅 לו"ז</button><button class="or big" data-add="${esc(F.zone)}">＋ משימה חדשה ב${esc(F.sub ? subLabel(zz, F.sub) : zz || "")}</button>`}${XPB}</div>` + zoneBody(L, F.zone);
  $("#main").innerHTML = h;
}
function vList(title, L, emptyMsg) { $("#main").innerHTML = `<h1>${title}</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button>${XPB}</div>` + (L.sort((a, b) => rank(a) - rank(b)).map(card).join("") || `<div class="empty">${emptyMsg}</div>`); }
// "נוספה 11.12 · 21:05 · ע״י רועי" – תאריך הוספה ומי הוסיף (במשימות ישנות בלי createdBy – רק התאריך)
const realAt = t => typeof t.at === "number" && t.at > 1e12 ? t.at : 0;
const addedTxt = t => { const d = t.created || (realAt(t) ? isoD(new Date(t.at)) : ""); if (!d) return ""; const y = d.slice(0, 4) !== today().slice(0, 4) ? "." + d.slice(2, 4) : "";
  return `נוספה ${dmy(d)}${y}${realAt(t) ? " · " + hhmm(t.at) : ""}${t.createdBy ? " · ע״י " + nameOf(t.createdBy) : ""}`; };
const addedLine = t => { const x = addedTxt(t); return x ? `<div class="meta added">➕ ${esc(x)}</div>` : ""; };
function card(t) {
  const si = ST.indexOf(t.status), ed = canEdit(t), mgr = isMgr(); const late = t.due && isOpen(t) && t.due < today();
  return `<div class="task ${t.status === "חסם" ? "blk" : ""} ${t.status === "הושלם" ? "done" : ""}"><div class="head" data-open="${t.id}"><div><div class="t">${t.focus ? '<span class="star">📌 </span>' : ""}${esc(t.title)}</div>
  <div class="meta">${esc(bName(t.bld))} · ${esc(t.zone)}${t.sub ? " · <b>" + esc(subLabel(t.zone, t.sub)) + "</b>" : ""}${t.trade ? ` · <span class="trd">${esc(t.trade)}</span>` : ""} · ${esc(nameOf(t.owner))} · עדיפות ${esc(t.priority)}${t.due ? ` · <span style="${late ? "color:var(--red);font-weight:800" : ""}">יעד ${dmy(t.due)}</span>` : ""}${t.status === "חסם" && t.blockedAt ? ` · חסם מ-${dmy(t.blockedAt)}` : ""}</div>${t.notes ? `<div class="meta">${esc(t.notes)}</div>` : ""}${addedLine(t)}</div><span class="st s${si}">${esc(t.status)}</span></div><div class="badges">${t.photos && t.photos.length ? `<button class="phb" data-cphoto="${esc(t.photos[0])}">📷 ${t.photos.length}</button>` : ""}${planBadge(t)}</div>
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
  if (curSite().id !== "bz") { // פרויקט חדש: הצוות = מי שמשויך לגזרות בפרויקט
    const ppl = ROSTER.filter(r => r.role !== "mgr" && (r.keys || []).some(k => BLDS.includes(k.split("|")[0])));
    const rows = ppl.map(r => `<div class="tm"><div><b>${esc(r.name || r.id)}</b> <span class="sub">${esc(r.title || "")}</span><div class="meta">${esc((r.keys || []).filter(k => BLDS.includes(k.split("|")[0])).map(kLab).join(" | "))}</div></div><div class="n">${tasks.filter(t => isOpen(t) && t.owner === r.id).length}</div><button data-viewas="${esc(r.id)}">צפה</button></div>`).join("");
    return `<h2>הצוות <span class="sub">(משימות פתוחות לכל אחד)</span></h2>${rows ? `<div class="team">${rows}</div>` : '<div class="empty">עוד לא שויכו אחראים לפרויקט. משייכים במסך "גזרות ואחראים".</div>'}`;
  }
  const rows = Object.entries(PROFILES).filter(([k]) => k !== "idan").map(([k, p]) => {
    const rs = ROSTER.filter(r => r.profile === k); const keys = rs.length ? [...new Set(rs.flatMap(r => r.keys || []))] : [];
    const zones = p.role === "mgr" ? "כל הגזרות" : keys.length ? keys.map(x => x.replace("|", " · ")).join(" | ") : "—";
    const open = tasks.filter(t => isOpen(t) && rs.some(r => r.id === t.owner)).length;
    return `<div class="tm ${rs.length ? "" : "miss"}"><div><b>${esc(p.name)}</b> <span class="sub">${esc(p.title)}</span><div class="meta">${rs.length ? esc(zones) : "⚠️ לא שויך אימייל – לא יכול להיכנס"}</div></div><div class="n">${open}</div><button data-viewas="${esc(rs[0] ? rs[0].id : "p:" + k)}">צפה</button></div>`; }).join("");
  return `<h2>הצוות <span class="sub">(משימות פתוחות לכל אחד)</span></h2><div class="team">${rows}</div>`;
}
const samePerson = em => { const r = ROSTER.find(x => x.id === em); return r ? ROSTER.filter(x => x.profile === r.profile && x.name === r.name) : [{ id: em }]; };
async function setZones(b, list) { try { await setDoc(doc(db, "gz_meta", "main"), { zones: { [b]: list } }, { merge: true }); } catch (e) { toast("אין הרשאה"); } }
const zlist = b => (STRUCT[b] && STRUCT[b].length) ? STRUCT[b].map(z => ({ n: z.n, subs: z.subs || [] })) : (DEFZ[b] || []).map(n => ({ n, subs: [] }));
function vZones() {
  let h = `<h1>גזרות ואחראים</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button>${XPB}</div>
  <h2>מקצועות</h2><div class="note">רשימת המקצועות שמהם נבנה סטטוס כל אזור. הבינה המלאכותית משייכת כל משימה למקצוע מהרשימה.</div>
  <div class="fld"><textarea id="trL" style="min-height:70px">${esc(tradesList().join(", "))}</textarea></div><div class="act"><button data-trsave="1">שמור מקצועות</button></div>
  <h2>גזרות</h2><div class="note">כאן מוסיפים גזרות ותתי-גזרות ומשייכים אחראים. אחראי רואה ועורך רק את הגזרות שלו. בגזרת "דירות" תתי-הגזרות הן הדירות עצמן, והן נמשכות אוטומטית מסטטוס דירות.</div>`;
  const people = ROSTER.filter(r => r.role !== "mgr");
  h += `<div class="note">פרויקט: <b>${esc(siteName())}</b> · ${curSite().blds.map(x => esc(x.name)).join(", ")}${isSuperMe() && curSite().id !== "bz" ? ' <button class="sm" data-bldadd="1" style="margin-inline-start:8px">＋ בניין</button>' : ""}</div>`;
  for (const b of BLDS) {
    h += `<h2>${bName(b)}</h2>`;
    for (const z of zlist(b)) {
      const key = K(b, z.n), own = people.filter(r => (r.keys || []).includes(key)), cnt = tasks.filter(t => t.key === key).length;
      h += `<div class="task zed"><div class="head"><div class="t">${esc(z.n)}</div>${cnt ? `<span class="sub">${cnt} משימות</span>` : `<button class="sm" data-zdel="${esc(key)}" style="color:var(--red)">מחק גזרה</button>`}</div>
      <div class="ulab">אחראים</div><div class="chips">${own.map(r => `<span class="pchip">${esc(r.name)} <small dir="ltr">${esc(r.id)}</small><button data-zrm="${esc(r.id + "§" + key)}" aria-label="הסר">✕</button></span>`).join("") || '<span class="sub">⚠️ אין אחראי</span>'}
      <select data-zadd="${esc(key)}" style="width:auto"><option value="">＋ הוסף אחראי…</option>${people.filter(r => !own.includes(r)).map(r => `<option value="${esc(r.id)}">${esc(r.name)} (${esc(r.id)})</option>`).join("")}</select></div>
      <div class="ulab">תתי-גזרות</div>${isApt(z.n) ? `<div class="sub">${aptList(b).length ? aptList(b).length + " דירות – מסונכרן מסטטוס דירות" : "קשרו את הבניין לסטטוס דירות במסך משתמשים"}</div>` :
      `<div class="row2"><div class="fld"><input data-zsubs="${esc(key)}" value="${esc(z.subs.join(", "))}" placeholder="למשל: קומה 1, קומה 2, חדר אשפה (מופרד בפסיקים)"></div><div><button data-zsave="${esc(key)}">שמור תתי-גזרות</button></div></div>`}</div>`;
    }
    h += `<div class="row2"><div class="fld"><input id="nz${b}" placeholder="שם גזרה חדשה ב${bName(b)}"></div><div><button class="or" data-znew="${b}">＋ הוסף גזרה</button></div></div>`;
  }
  $("#main").innerHTML = h;
}
async function zAct(d, T) {
  if (d.znew) { const b = d.znew, n = $("#nz" + b).value.trim(); if (!n || n.includes("|")) return toast("שם לא תקין"); const L = zlist(b); if (L.some(z => z.n === n)) return toast("כבר קיימת"); L.push({ n, subs: [] }); await setZones(b, L); const inp = $("#nz" + b); if (inp) { inp.value = ""; markSaved(inp); } return toast("נוספה גזרה"); }
  if (d.zsave) { const [b, n] = d.zsave.split("|"); const v = document.querySelector(`[data-zsubs="${CSS.escape(d.zsave)}"]`).value; const L = zlist(b); const z = L.find(x => x.n === n); z.subs = [...new Set(v.split(/[,،\n]/).map(x => x.trim()).filter(Boolean))]; await setZones(b, L); markSaved(document.querySelector(`[data-zsubs="${CSS.escape(d.zsave)}"]`)); return toast("נשמר"); }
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
  let h = `<h1>משתמשים והרשאות</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button>${XPB}</div>
  <div class="note">מוסיפים עובד לפי האימייל שלו ושולחים לו את הקישור. הוא נכנס עם Google או עם קישור למייל – באותו אימייל. אין סיסמאות. לחיצה על "✏️ הרשאות" ליד כל משתמש פותחת: תפקיד, גזרות, בקר לו"ז והרשאה בסטטוס דירות.</div>
  <div class="row2"><div class="fld"><label>אימייל</label><input id="aE" type="email" dir="ltr" placeholder="roi@example.com"></div><div class="fld"><label>תבנית (לא חובה)</label><select id="aP"><option value="">— משתמש חדש —</option>${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}">${esc(p.name)} – ${esc(p.title)}</option>`).join("")}</select></div></div>
  <div class="act"><button class="pri" id="aAdd">＋ הוסף משתמש</button></div>
  <h2>קישור ל"סטטוס דירות"</h2><div class="note">בוחרים לכל בניין את הפרויקט שלו באפליקציית סטטוס דירות. אחר כך "סנכרון הרשאות": מנהלים יקבלו ניהול, אחראי הדירות בבניין שלהם יקבלו עריכה, וכל השאר צפייה.</div>
  <div class="row2">${BLDS.map(b => `<div class="fld"><label>${bName(b)}</label><select data-link="${b}"><option value="">— לא מקושר —</option>${(MYPROJ || []).map(x => `<option value="${esc(x.id)}" ${LINKS[b] === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}${LINKS[b] && !(MYPROJ || []).some(x => x.id === LINKS[b]) ? `<option value="${esc(LINKS[b])}" selected>${esc(LINKS[b])}</option>` : ""}</select></div>`).join("")}</div>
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
const kLab = k => { const [b, z] = k.split("|"); return bName(b) + " · " + z; };
function userDlg(em, seed) {
  const r = { ...(ROSTER.find(x => x.id === em) || seed || { id: em }) }, ks = new Set(r.keys || []), self = em === USER.email.toLowerCase(), sup = SUPER.includes(em);
  const linked = BLDS.filter(b => LINKS[b] && PROJ[LINKS[b]]);
  openDlg(`<h2>הרשאות – ${esc(r.name || em)}</h2><div class="meta" dir="ltr" style="text-align:right">${esc(em)}</div>
  <div class="row2"><div class="fld"><label>שם</label><input id="uN" value="${esc(r.name || "")}"></div><div class="fld"><label>תפקיד / תיאור</label><input id="uT" value="${esc(r.title || "")}" placeholder="למשל: מנהל עבודה"></div></div>
  <div class="fld"><label>רמת הרשאה</label><select id="uR" ${self || sup ? "disabled" : ""}><option value="zone" ${r.role !== "mgr" ? "selected" : ""}>אחראי גזרה – רואה ועורך רק את הגזרות המסומנות</option><option value="mgr" ${r.role === "mgr" ? "selected" : ""}>מנהל – רואה ועורך הכל, כולל משתמשים והגדרות</option></select>${self ? '<div class="sub">אי אפשר לשנות את רמת ההרשאה של עצמך.</div>' : ""}</div>
  <label class="dchk"><input type="checkbox" id="uC" ${r.ctl ? "checked" : ""}> בקר לו"ז – רואה את כל המשימות ומאשר דיווחים</label>
  <div id="uZ"><div class="ulab" style="margin-top:10px">גזרות באחריותו</div>${BLDS.map(b => `<div class="sub" style="margin-top:6px"><b>${bName(b)}</b> <button class="sm" data-uall="${b}">סמן הכל</button></div><div>${zonesOf(b).map(z => { const k = K(b, z); return `<label class="dchk"><input type="checkbox" data-uk="${esc(k)}" ${ks.has(k) ? "checked" : ""}> ${esc(z)}</label>`; }).join("")}</div>`).join("")}</div>
  ${linked.length ? `<div class="ulab" style="margin-top:10px">סטטוס דירות</div>${linked.map(b => { const p = PROJ[LINKS[b]], cur = (p.roles || {})[em], own = p.owner && p.owner === em, cv = cur ? cur.role : "none", sv = cv === autoAp(b, r.role, [...ks]) ? "auto" : cv;
    return `<div class="fld"><label>${bName(b)}${cur ? ` <span class="sub">(כרגע: ${APR[cur.role] || cur.role})</span>` : ""}</label><select data-uap="${b}" ${own ? "disabled" : ""}>${[["auto", "אוטומטי לפי הגזרות"], ["admin", "מנהל"], ["editor", "עריכה"], ["viewer", "צפייה בלבד"], ["none", "ללא גישה"]].map(([v, l]) => `<option value="${v}" ${v === sv ? "selected" : ""}>${l}</option>`).join("")}</select>${own ? '<div class="sub">בעלים של הפרויקט – תמיד מנהל.</div>' : ""}</div>`; }).join("")}
  <div class="sub">"אוטומטי": מנהל ← מנהל, מי שאחראי על "דירות" בבניין ← עריכה, אחראי על גזרה אחרת בבניין ← צפייה.</div>` : ""}
  <div class="act" style="margin-top:12px"><button class="pri" id="uS">שמור</button><button onclick="document.getElementById('dlg').close()">ביטול</button></div>`);
  const sync = () => { $("#uZ").style.opacity = $("#uR").value === "mgr" ? .45 : 1; }; $("#uR").onchange = sync; sync();
  $("#dlgb").querySelectorAll("[data-uall]").forEach(bt => bt.onclick = () => { const b = bt.dataset.uall, cbs = [...$("#dlgb").querySelectorAll("[data-uk]")].filter(c => c.dataset.uk.startsWith(b + "|")), on = !cbs.every(c => c.checked); cbs.forEach(c => c.checked = on); });
  $("#uS").onclick = async e => { e.target.disabled = true;
    const role = sup ? "mgr" : $("#uR").value, keys = [...$("#dlgb").querySelectorAll("[data-uk]:checked")].map(c => c.dataset.uk).concat((r.keys || []).filter(k => !BLDS.includes(k.split("|")[0]))); // גזרות בפרויקטים אחרים נשמרות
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
      $("#dlg").close(); toast(fails.length ? "נשמר. סטטוס דירות ב" + fails.map(bName).join(", ") + " – אין הרשאה לעדכן" : "ההרשאות נשמרו");
    } catch (x) { e.target.disabled = false; toast("אין הרשאה"); } };
}

/* ---------- סטטוס דירות (נתונים משותפים עם אפליקציית status-dirot) ---------- */
function subApts() {
  aptUnsub.forEach(u => u()); aptUnsub = [];
  for (const [b, pid] of Object.entries(LINKS)) {
    if (!pid) continue;
    aptUnsub.push(onSnapshot(doc(db, "projects", pid), s => { PROJ[pid] = s.exists() ? { id: pid, ...s.data() } : null; delete PERR[pid]; migrateSubs(); liveRender(); }, e => { PERR[pid] = e.code || "error"; liveRender(); }));
    aptUnsub.push(onSnapshot(collection(db, "projects", pid, "cells"), s => { const n = {}; for (const d of s.docs) { const x = d.data(); if (x && x.pid != null) n[cid(x.pid, x.tid, x.apt)] = x; } CELLS[pid] = n; liveRender(); }, e => { PERR[pid] = e.code || "error"; liveRender(); }));
  }
}
const aptsOf = p => (p.floors || []).flatMap(f => f.apts.map(a => a.n));
const cellOf = (p, tid, a) => ((CELLS[p.id] || {})[cid(p.id, tid, a)]) || { s: 0 };
function aptRole(p) { return p && USER ? (p.roles || {})[USER.email.toLowerCase()] || null : null; }
function aptCanEdit(p, t) { if (F.view) return false; const r = aptRole(p); if (!r) return false; if (r.role === "admin") return true; if (r.role !== "editor") return false; return !(r.trades || []).length || r.trades.includes(t.name); }
function aptStats(p, t) { const A = aptsOf(p); let done = 0, wip = 0, rel = 0; for (const a of A) { const v = cellOf(p, t.id, a).s; if (v === 3) continue; rel++; if (v === 2) done++; else if (v === 1) wip++; } return { done, wip, rel }; }
function vStatus(b) {
  const pid = LINKS[b], p = pid && PROJ[pid];
  let h = `<h1>סטטוס דירות · ${bName(b)}</h1><div class="act" style="margin:4px 0 12px"><button data-panelclose>חזרה</button>${BLDS.filter(x => x !== b && LINKS[x]).map(x => `<button data-status="${x}">${bName(x)}</button>`).join("")}${XPB}</div>`;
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
  if (F.panel === "admin") liveRender();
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
    try { await updateDoc(doc(db, "projects", pid), { roles, memberEmails: Object.keys(roles) }); } catch (e) { if (!quiet) toast("אין הרשאה לעדכן את פרויקט " + bName(b) + " (" + (e.code || "") + ")"); return; }
  }
  if (!quiet) toast(n ? `עודכנו ${n} הרשאות בסטטוס דירות` : "ההרשאות כבר מעודכנות");
}

/* ---------- משימה מהירה: AI משבץ לפי מה שנאמר ---------- */
const FBV = "12.6.0";
const SITE_KEY = "6Lds3z8uAAAAAEzfkbJHk4W-IMXm0P__ubcPpCYg"; // מפתח ציבורי (reCAPTCHA Enterprise) ל-App Check
const AI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3-flash-preview", "gemini-2.5-flash"];
let aiModel = null, aiCheck = false, aiErr = "";
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const myKeys = () => ME.role === "mgr" ? allKeys() : (ME.keys || []).filter(k => BLDS.includes(k.split("|")[0]));
// אנשים לשיבוץ: מי שמשויך לגזרות בפרויקט הנוכחי, ומנהלים (owner = המפתח profile, או האימייל)
function aiPeople() { const seen = new Set(); return ROSTER.filter(r => r.role === "mgr" || (r.keys || []).some(k => BLDS.includes(k.split("|")[0]))).filter(r => { const k = r.profile || r.id; if (seen.has(k)) return false; seen.add(k); return true; }); }
async function aiReady(name) {
  const [{ initializeAppCheck, ReCaptchaEnterpriseProvider }, AIM] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-app-check.js`), import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-ai.js`)]);
  if (!aiCheck) { initializeAppCheck(fbApp, { provider: new ReCaptchaEnterpriseProvider(SITE_KEY), isTokenAutoRefreshEnabled: true }); aiCheck = true; }
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = AIM;
  const ks = myKeys(), zones = [...new Set(ks.map(k => k.split("|")[1]))], blds = [...new Set(ks.map(k => k.split("|")[0]))];
  const item = Schema.object({ properties: {
    title: Schema.string({ description: "כותרת קצרה וברורה של המשימה בעברית, כולל מספר דירה אם נאמר" }),
    bld: Schema.enumString({ enum: blds }), zone: Schema.enumString({ enum: zones }),
    owner: Schema.enumString({ enum: ["none", ...new Set([...Object.keys(PROFILES), ...aiPeople().map(r => r.profile || r.id)])] }),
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
  const people = aiPeople().map(r => `${r.profile || r.id} = ${r.name || r.id} (${r.title || ""}${r.role === "mgr" ? "" : "; גזרות: " + (r.keys || []).filter(k => BLDS.includes(k.split("|")[0])).join(", ")})`).join("\n");
  const bl = curSite().blds.map(x => `${x.id} = ${x.name}`).join(", ");
  return `אתה עוזר לניהול ביצוע בפרויקט בנייה "${siteName()}". בניינים (bld = המזהה): ${bl}. המשתמש אמר/כתב בעברית משימה אחת או יותר. פרק לרשימת משימות ושבץ כל אחת בבניין ובגזרה הנכונים.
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
- בניין: לפי מה שנאמר (שם הבניין או המספר שלו). bld הוא המזהה מהרשימה. אם לא נאמר – ${BLDS[0]}, אלא אם למשתמש יש גזרות רק בבניין אחר.
- גזרה: רק מהגזרות המותרות. הכללים הבאים הם דוגמאות לשיבוץ, ורק אם הגזרה קיימת בפרויקט.
- owner: רק אם נאמר שם במפורש (למשל "שרועי יטפל", "לאמיל"). אחרת "none".
- priority: "גבוהה" אם נאמר דחוף/היום/קריטי/בהקדם; "נמוכה" אם נאמר לא דחוף; אחרת "רגילה".
- status: "חסם" אם המשימה תקועה וממתינה להחלטה/גורם אחר, או נאמר "חסם"/"להעלות לאמיל"; "בטיפול" אם נאמר שכבר מטפלים; אחרת "פתוח".
- due: רק אם נאמר מועד מפורש (מחר, יום ראשון, 10.12). חשב תאריך מדויק לפי היום. אם אין מועד או שהוא לא חד-משמעי – השאר ריק. אל תמציא תאריכים.
- focus: true רק אם נאמר "מוקד"/"לפוקוס".
- notes: פרטים נוספים שנאמרו ולא נכנסו לכותרת. אל תמציא פרטים.
- התעלם מכותרות, קווי הפרדה, תאריך הישיבה, נוכחים והערות 'לאימות'. משימה היא פעולה שמישהו צריך לבצע. אם שורה היא כותרת של יום או בניין, השתמש בה רק כהקשר (בניין ותאריך) למשימות שמתחתיה.
- title בלי כוכביות, # או סימני עיצוב אחרים.${note}
הטקסט:
"""${text}"""`;
}
function localParse(text) {
  const lines = String(text).split(/\n/), multi = lines.filter(l => l.trim()).length >= 3, ks = myKeys(), out = [];
  let ctx = { bld: "" }; // כותרת יום/בניין משמשת רק כהקשר למשימות שמתחתיה
  for (const line of lines) {
    if (isJunkLine(line, { long: multi })) { const h = headerCtx(line); if (h && h.bld) ctx = { bld: h.bld }; continue; }
    const parts = line.split(/[.;!?](?:\s|$)|(?:^|\s)\d+[)]\s|,?\s(?:ובנוסף|וגם|בנוסף)\s/).map(s => s.trim()).filter(s => s.length > 3 && !isJunkLine(s, { long: false }));
    for (const s of parts) {
      const byName = curSite().blds.find(x => s.includes(x.name)), eb = byName ? byName.id : ((s.match(/(?:בצלאל|בניין)\s*(\d+)/) || [])[1] || ctx.bld);
      const b = eb && ks.some(k => k.startsWith(eb + "|")) ? eb : (ks[0] || "").split("|")[0];
      const z = /טופס 4|מכון התקנים|כיבוי|מעלית|יועץ/.test(s) ? "טופס 4" : /ספק|אספק|הזמנ|מדיד/.test(s) ? 'ספקים ולו"ז' : /לובי/.test(s) ? "לובי ראשי" : /מינוס 2|-2/.test(s) ? "מרתף -2" : /מרתף|חניון/.test(s) ? "מרתף -1" : /פיתוח|גינון|חצר|גדר/.test(s) ? "פיתוח" : "דירות";
      const ow = Object.entries(PROFILES).find(([k, p]) => p.role !== "mgr" && s.includes(p.name));
      const am = s.match(/דירה\s*(\d+)/);
      out.push({ owner: ow ? ow[0] : "", sub: am ? am[1] : "", title: s, bld: b, zone: z, priority: /דחוף|היום|קריטי/.test(s) ? "גבוהה" : "רגילה", status: /חסם|תקוע|מחכ/.test(s) ? "חסם" : "פתוח", due: "", notes: "" });
    }
  }
  return out;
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
  const byProf = x.owner && x.owner !== "none" && (ROSTER.find(r => r.profile === x.owner) || ROSTER.find(r => r.id === x.owner));
  const zoneOwner = ROSTER.find(r => r.role !== "mgr" && r.profile !== "asad" && (r.keys || []).includes(key));
  const due = /^\d{4}-\d{2}-\d{2}$/.test(x.due || "") ? x.due : "";
  const subs = subsOf(b, z); const sx = String(x.sub || "").replace(/^דירה\s*/, "").trim(); const sub = subs.includes(sx) ? sx : "";
  const trade = tradesList().includes(x.trade) ? x.trade : classify((x.title || "") + " " + (x.notes || ""));
  return { id: uid(), title: cleanTitle(x.title), bld: b, zone: z, sub, trade, owner: (byProf || zoneOwner || {}).id || (ME.role === "mgr" ? "" : USER.email.toLowerCase()),
    priority: PRI.includes(x.priority) ? x.priority : "רגילה", status: ["פתוח", "בטיפול", "חסם"].includes(x.status) ? x.status : "פתוח",
    notes: String(x.notes || "").replace(/\*+/g, "").trim(), due, focus: ME.role === "mgr" && !!x.focus, created: today(), closedAt: "", blockedAt: x.status === "חסם" ? today() : "", _moved: moved };
}
/* סינון אחרי normTask: כותרות, קווים, "לאימות" וכו' לא נשמרים כמשימות */
const prepTasks = list => (list || []).filter(x => !isJunkLine(x.title)).map(normTask).filter(t => t.title && !isJunkLine(t.title));
/* כפילות: כותרת דומה (sameTitle – מילים דומות ואותם מספרים) באותו בניין, גם אם שובצה לגזרה אחרת –
   מול כל המשימות הפתוחות ומול משימות קודמות באותו ייבוא */
function dupOf(t, earlier) {
  const same = o => o.bld === t.bld && (!t.sub || !o.sub || t.sub === o.sub || o.zone !== t.zone) && sameTitle(o.title, t.title);
  const ex = tasks.find(o => isOpen(o) && same(o)), pr = (earlier || []).find(o => !o._skip && same(o));
  const _dup = ex ? "קיימת כבר: " + ex.title : pr ? "מופיעה פעמיים בטקסט" : ""; return { _dup, _skip: !!_dup };
}
const markDups = L => { L.forEach((t, i) => Object.assign(t, dupOf(t, L.slice(0, i)))); return L; };
const stripTmp = t => Object.fromEntries(Object.entries(t).filter(([k]) => !k.startsWith("_")));
let AIP = [], AIS = { ai: true, save: null, cancel: null }; // save: שמירה מותאמת (צ'אט); ברירת מחדל – put לכל משימה
function aiDlg() {
  if (!myKeys().length) return noZones();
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
    AIP = markDups(prepTasks(r.list)); AIS = { ai: r.ai, save: null, cancel: null };
    if (!AIP.length) { $("#aiR").innerHTML = '<div class="note">לא זוהתה משימה. נסו לנסח שוב.</div>'; return; }
    aiList(r.ai);
  };
}
function aiList(ai = AIS.ai) {
  AIS.ai = ai;
  const keep = AIP.filter(t => !t._skip), noOwn = keep.filter(t => !t.owner).length, noTr = keep.filter(t => !t.trade).length, dups = AIP.filter(t => t._dup).length;
  const miss = v => `<span style="color:var(--red);font-weight:700">⚠️ ${v}</span>`;
  $("#aiR").innerHTML = `${ai ? "" : `<div class="note">הבינה המלאכותית לא זמינה כרגע – שובץ לפי מילות מפתח. בדקו לפני שמירה.<br><span dir="ltr" style="font-size:12px;color:var(--mut)">${esc(aiErr)}</span></div>`}<h2 style="margin-top:14px">${AIP.length} משימות לאישור</h2>` +
    (noOwn || noTr || dups ? `<div class="note" id="aiCnt">${[noOwn ? `<b style="color:var(--red)">${noOwn} בלי אחראי</b>` : "", noTr ? `<b style="color:var(--red)">${noTr} בלי מקצוע</b>` : "", dups ? `${dups} כפולות? (לא יישמרו אלא אם תבחרו)` : ""].filter(Boolean).join(", ")}</div>` : "") +
    AIP.map((t, i) => `<div class="task" style="${t._skip ? "opacity:.55;" : ""}${!t._skip && (!t.owner || !t.trade) ? "border-color:#FCA5A5;" : ""}"><div class="head"><div><div class="t">${t._dup ? '<span class="st s2" style="margin-inline-end:6px">כפולה?</span>' : ""}${esc(t.title)}</div><div class="meta">${esc(bName(t.bld))} · <b>${esc(t.zone)}</b>${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""} · ${t.trade ? esc(t.trade) : miss("ללא מקצוע")} · ${t.owner ? esc(nameOf(t.owner)) : miss("ללא אחראי")} · עדיפות ${esc(t.priority)}${t.due ? " · יעד " + dmy(t.due) : ""}${t.focus ? " · 📌 מוקד" : ""}</div>${t.notes ? `<div class="meta">${esc(t.notes)}</div>` : ""}${t._dup ? `<div class="meta">${esc(t._dup)}</div>` : ""}${t._moved ? '<div class="meta" style="color:var(--red)">הגזרה הוחלפה לגזרה שמותרת לך</div>' : ""}</div><span class="st s${ST.indexOf(t.status)}">${esc(t.status)}</span></div>
    <div class="acts">${t._dup ? `<button data-aiskip="${i}">${t._skip ? "שמור בכל זאת" : "אל תשמור"}</button>` : ""}<button data-aied="${i}">עריכה</button><button data-aidel="${i}" style="color:var(--red)">הסר</button></div></div>`).join("") +
    `<div class="act"><button class="or big" id="aiSave" ${keep.length ? "" : "disabled"}>✓ הוסף ${keep.length > 1 ? "את כל ה-" + keep.length : keep.length ? "משימה" : "(אין משימות לשמירה)"}</button></div>`;
  $("#aiSave").onclick = async () => { const L = AIP.filter(t => !t._skip).map(stripTmp), save = AIS.save; AIP = []; $("#dlg").close();
    if (save) return save(L); for (const t of L) await put(t); toast(`נוספו ${L.length} משימות`); };
  $("#aiR").querySelectorAll("[data-aiskip]").forEach(b => b.onclick = () => { const t = AIP[+b.dataset.aiskip]; t._skip = !t._skip; aiList(); });
  $("#aiR").querySelectorAll("[data-aidel]").forEach(b => b.onclick = () => { AIP.splice(+b.dataset.aidel, 1); AIP.length ? aiList() : ($("#aiR").innerHTML = ""); });
  $("#aiR").querySelectorAll("[data-aied]").forEach(b => b.onclick = () => { const i = +b.dataset.aied, t = stripTmp(AIP[i]); $("#dlg").close();
    editDlg(t, null, true, () => aiReopen(), null, n => { AIP[i] = Object.assign(n, dupOf(n, AIP.slice(0, i))); }); });
}
$("#dlg").addEventListener("cancel", () => { if (AIP.length && AIS.cancel) { const c = AIS.cancel; AIS.cancel = null; AIP = []; c(); } });
function aiReopen() { if (!AIP.length) return; openDlg(`<h2>✨ משימות לאישור</h2><div id="aiR"></div><div class="act"><button id="aiX">ביטול</button></div>`); $("#aiX").onclick = () => { $("#dlg").close(); if (AIS.cancel) AIS.cancel(); }; aiList(); }

/* ================= צ'אט הכנסת משימות – בסגנון Notesapp ================= */
const CH = { ctx: { b: "", z: "", sub: "" }, pending: [], sys: [], pv: { items: [], idx: 0 }, stick: true };
const PHOTOS = {}, THUMB = {}; // pid -> dataURL (מלאה / מוקטנת)
const ctxLabel = c => !c.b ? "כל הגזרות – הבינה המלאכותית תשבץ" : `${bName(c.b)}${c.z ? " · " + c.z : ""}${c.sub ? " · " + subLabel(c.z, c.sub) : ""}`;
function openChat(ctx) {
  if (!myKeys().length) return noZones();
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
  ps.slice(0, 4).forEach(loadThumb); // ברשימה ובצ'אט – רק התמונה המוקטנת; המלאה נטענת בלחיצה
  return `<div class="c-ph ${ps.length > 1 ? "multi" : ""}">${ps.slice(0, 4).map((p, i) => { const src = THUMB[p] || PHOTOS[p]; return `<img data-cphoto="${esc(p)}" ${src ? `src="${src}"` : ""} alt="" loading="lazy">${i === 3 && ps.length > 4 ? `<b>+${ps.length - 4}</b>` : ""}`; }).join("")}</div>`;
}
const setImgs = (pid, src) => document.querySelectorAll(`img[data-cphoto="${CSS.escape(pid)}"]`).forEach(i => { if (!i.getAttribute("src")) i.src = src; });
// thumb בלבד: קריאת REST עם mask על השדה thumb (ה-SDK תמיד מוריד את כל המסמך). תמונה ישנה בלי thumb, או כשה-REST לא זמין – נטענת המלאה כמו קודם.
async function loadThumb(pid) {
  if (THUMB[pid] !== undefined || PHOTOS[pid]) return; THUMB[pid] = "";
  let v = "";
  try {
    const tok = await auth.currentUser.getIdToken();
    const r = await fetch(`https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/gz_photos/${encodeURIComponent(pid)}?mask.fieldPaths=thumb`, { headers: { Authorization: "Bearer " + tok } });
    if (r.ok) { const j = await r.json(); v = (((j.fields || {}).thumb) || {}).stringValue || ""; }
  } catch (e) { console.warn("thumb", e); }
  if (!v) { await loadPhoto(pid); v = PHOTOS[pid] || ""; }
  THUMB[pid] = v; if (v) setImgs(pid, v);
}
const PLOAD = {}; // טעינות מלאות שבדרך – לא טוענים פעמיים
function loadPhoto(pid) {
  if (PHOTOS[pid]) return Promise.resolve(PHOTOS[pid]);
  return PLOAD[pid] || (PLOAD[pid] = (async () => {
    try { const s = await getDoc(doc(db, "gz_photos", pid)); if (s.exists()) { const x = s.data(); PHOTOS[pid] = x.data; if (x.thumb && !THUMB[pid]) THUMB[pid] = x.thumb; setImgs(pid, x.thumb || x.data); } } catch (e) { console.warn(e); }
    delete PLOAD[pid]; return PHOTOS[pid] || "";
  })());
}
function renderChat() {
  const c = CH.ctx; $("#cSub").textContent = ctxLabel(c);
  const L = chatTasks(), me = USER.email.toLowerCase(); let h = "", lastDay = "";
  if (!L.length && !CH.pending.length) h = `<div class="c-empty">${c.z ? "אין עדיין משימות כאן." : "כתבו, הקליטו או צלמו – כל הודעה הופכת למשימה ומשובצת אוטומטית לבניין, לגזרה, לדירה ולמקצוע."}<br><br>דוגמה: <i>"בדירה 12 נזילה ליד מכונת הכביסה, דחוף"</i></div>`;
  for (const t of L) {
    const d = t.created || ""; if (d !== lastDay) { h += `<div class="c-day"><span>${dayLbl(d)}</span></div>`; lastDay = d; }
    const mine = (t.createdBy || t.updatedBy || "").toLowerCase() === me, ed = canEdit(t), si = ST.indexOf(t.status);
    h += `<div class="c-msg ${mine ? "me" : ""}"><div class="c-bub ${t.photos && t.photos.length ? "has-img" : ""} ${t.status === "הושלם" ? "done" : ""}">${photoHtml(t)}
      <div class="c-txt" data-open="${t.id}">${t.focus ? "📌 " : ""}${esc(t.title)}</div>
      <div class="c-tags">${[c.z ? "" : `${esc(bName(t.bld))} · ${esc(t.zone)}`, t.sub && !c.sub ? `<b>${esc(subLabel(t.zone, t.sub))}</b>` : "", t.trade ? `<span class="trd">${esc(t.trade)}</span>` : "", t.owner ? esc(nameOf(t.owner)) : "", t.due ? `יעד ${dmy(t.due)}` : ""].filter(Boolean).join(" · ")}</div>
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
  <div class="fld"><label>בניין</label><select id="xB"><option value="">כל הגזרות</option>${blds.map(b => `<option value="${b}" ${c.b === b ? "selected" : ""}>${bName(b)}</option>`).join("")}</select></div>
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
  const out = []; let usedAi = true;
  const one = async (txt, forceSingle) => {
    if (!txt.trim()) return [];
    const r = await aiTasks(txt, ctxNote); usedAi = usedAi && r.ai; let L = prepTasks(r.list);
    if (!r.ai && c.z) L = L.map(t => { if (myKeys().includes(K(c.b, c.z))) { t.bld = c.b; t.zone = c.z; } return t; });
    if (forceSingle && L.length > 1) { const a = L[0]; a.title = cleanTitle(txt).slice(0, 120); L = [a]; }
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
  // טקסט שמייצר יותר מ-3 משימות, או שיש בו כפילות – רשימת אישור לפני שמירה (כמו במשימה מהירה)
  if (text && !(imgsByTask || []).length) {
    if (!out.length) { CH.sys = ["לא זוהתה משימה בטקסט (כותרות, קווים ושורות ישיבה מסוננים)."]; return []; }
    markDups(out);
    if (out.length > 3 || out.some(t => t._dup)) return new Promise(res => {
      AIP = out; AIS = { ai: usedAi, save: async L => { res(await saveChatTasks(L)); renderChat(); }, cancel: () => { if (!$("#cIn").value.trim()) { $("#cIn").value = text; growC(); } res([]); } };
      openDlg(`<h2>✨ ${out.length} משימות מהטקסט</h2><p class="sub">בדקו, ערכו או הסירו לפני השמירה. כפולות מסומנות ולא נשמרות אלא אם תבחרו.</p><div id="aiR"></div><div class="act"><button id="aiX">ביטול</button></div>`);
      $("#aiX").onclick = () => { $("#dlg").close(); AIS.cancel(); }; aiList(usedAi);
    });
  }
  return saveChatTasks(out);
}
async function saveChatTasks(out) {
  const me = USER.email.toLowerCase(), saved = [];
  for (const t0 of out) {
    const { _imgs, ...rest } = t0, t = stripTmp(rest); t.createdBy = me; t.at = Date.now(); t.photos = [];
    t.key = K(t.bld, t.zone);
    for (const im of _imgs || []) { const pid = "p" + uid().slice(1); try { await setDoc(doc(db, "gz_photos", pid), { task: t.id, key: t.key, data: im.data, thumb: im.thumb, w: im.w, h: im.h, at: Date.now(), by: me }); PHOTOS[pid] = im.data; THUMB[pid] = im.thumb; t.photos.push(pid); } catch (e) { toast("התמונה לא נשמרה – " + (e.code || "")); } }
    await put(t); saved.push(t);
  }
  if (saved.length) CH.sys = [`✨ שובצו ${saved.length} משימות: ${saved.map(t => `<b>${esc(t.title)}</b> → ${esc(bName(t.bld))} · ${esc(t.zone)}${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}${t.trade ? " · " + esc(t.trade) : ""}`).join(" | ")} <button data-cundo="${saved.map(t => t.id).join(",")}">↩️ בטל</button>`];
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
// גרסה מלאה (1280, עד ~250KB) + thumb (320, עד ~25KB) – נשמרים באותו מסמך ב-gz_photos
async function shrink(src) { return encodePhoto(await loadImg(src)); }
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
  for (const id of ids) await del(id); // del מוחק גם את התמונות
  CH.sys = ["↩️ המשימות בוטלו."]; renderChat();
}
// פתיחת תמונה: מציגים מיד את המוקטנת (אם יש), טוענים את המלאה ומחליפים כשהיא מוכנה (onload) – בלי המתנה קבועה
let lbPid = "";
async function showPhoto(pid) {
  const lb = $("#cLb"), im = $("#cLbImg"); lbPid = pid;
  if (THUMB[pid] || PHOTOS[pid]) im.src = THUMB[pid] || PHOTOS[pid]; else im.removeAttribute("src");
  lb.hidden = false; lb.classList.add("loading");
  const full = await loadPhoto(pid);
  if (lbPid !== pid || lb.hidden) return;
  if (!full) { lb.classList.remove("loading"); if (!im.getAttribute("src")) { lb.hidden = true; toast("התמונה לא נטענה"); } return; }
  const pre = new Image(); pre.onload = pre.onerror = () => { if (lbPid === pid && !lb.hidden) { im.src = full; lb.classList.remove("loading"); } }; pre.src = full;
}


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
  const put1 = (part) => s => { s.docs.forEach(d => PL.checks[d.id] = d.data()); if (part) part.ids = s.docs.map(d => d.id); liveRender(); };
  if (ME.role === "mgr" || ME.ctl) PL.unsub.push(onSnapshot(query(collection(db, "gz_checks"), where("week", "==", PL.ws)), s => { const n = {}; s.docs.forEach(d => n[d.id] = d.data()); PL.checks = n; liveRender(); }, e => console.warn(e)));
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
  openDlg(`<h2>📅 שיבוץ בלו"ז השבועי</h2><p class="sub">${esc(t.title)} · ${esc(bName(t.bld))} · ${esc(t.zone)}${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}</p>
  <div class="fld"><label>שבוע</label><select id="plW"></select></div><div class="fld"><label>ימי עבודה</label><div class="chips" id="plD"></div></div>
  <div class="act"><button class="pri" id="plS">שמור</button><button id="plC">ביטול</button>${t.week ? '<button id="plR" style="color:var(--red);margin-inline-start:auto">הסר מהלו"ז</button>' : ""}</div>`);
  draw(); $("#plW").onchange = e => { wk = e.target.value; draw(); }; $("#plC").onclick = () => $("#dlg").close();
  $("#plS").onclick = () => { const days = DS6.map((_, i) => !!document.querySelector(`[data-pld="${i}"]`).checked); if (!days.some(Boolean)) return toast("סמנו לפחות יום אחד"); $("#dlg").close(); put({ ...t, week: wk, days }, t); toast('שובץ בלו"ז'); };
  if ($("#plR")) $("#plR").onclick = () => { $("#dlg").close(); put({ ...t, week: "", days: [] }, t); toast('הוסר מהלו"ז'); };
}
async function writeCk(t, i, patch) {
  const id = ckKey(PL.ws, t.id, i), ex = PL.checks[id], me = USER.email.toLowerCase();
  if ("s" in patch || "note" in patch) Object.assign(patch, { by: me, at: Date.now() });
  if ("v" in patch || "vnote" in patch) Object.assign(patch, { vby: me, vat: Date.now() });
  PL.checks[id] = { ...(ex || {}), ...patch }; render();
  try { await setDoc(doc(db, "gz_checks", id), ex ? patch : { week: PL.ws, tid: t.id, day: i, key: t.key, ...patch }, { merge: true }); }
  catch (e) { toast(e.code === "permission-denied" ? "אין לך הרשאה לדיווח הזה" : "השמירה נכשלה"); }
  // כשכל ימי המשימה דווחו "בוצע" – המשימה נסגרת
  if (patch.s === "done" && canEdit(t) && isOpen(t)) { const d = planOf(t) || []; if (d.every((v, j) => !v || (j === i ? true : (PL.checks[ckKey(PL.ws, t.id, j)] || {}).s === "done"))) { put({ ...t, status: "הושלם", closedAt: today() }, t); toast("כל הימים בוצעו – המשימה נסגרה ✓"); } }
}
function planTasks(b) { return tasks.filter(t => (isCtl() || canSee(t)) && planOf(t) && (!b || t.bld === b)); }
function prepView() {
  const open = tasks.filter(t => isOpen(t) && t.bld === PL.b && canEdit(t) && !planOf(t));
  const inWeek = planTasks(PL.b);
  let h = `<p class="sub">משימות פתוחות ב${bName(PL.b)} שעוד לא שובצו לשבוע ${dmy(PL.ws)}. לחיצה על יום משבצת את המשימה לשבוע הזה (${inWeek.length} כבר בלו"ז).</p>`;
  const groups = {}; for (const t of open) (groups[t.zone] = groups[t.zone] || []).push(t);
  if (!open.length) return h + '<div class="empty">כל המשימות הפתוחות כבר משובצות, או שאין משימות פתוחות.</div>';
  return h + `<div class="mx"><table class="lzt"><thead><tr><th>משימה</th>${DS6.map((d, i) => `<th>${d}<small>${dmy(addD(PL.ws, i))}</small></th>`).join("")}</tr></thead><tbody>` +
    Object.entries(groups).map(([z, ts]) => `<tr class="fl"><td colspan="7">${esc(z)} (${ts.length})</td></tr>` + ts.map(t => `<tr><td class="lzx">${t.sub ? `<b>${esc(subLabel(t.zone, t.sub))}</b> · ` : ""}<span class="opn" data-open="${t.id}">${esc(t.title)}</span>${t.trade ? ` <span class="trd">${esc(t.trade)}</span>` : ""}${t.week && t.week !== PL.ws ? ` <small class="sub">(שבוע ${dmy(t.week)})</small>` : ""}</td>${DS6.map((_, i) => `<td class="edc" data-pc="${t.id}|${i}"></td>`).join("")}</tr>`).join("")).join("") + `</tbody></table></div>`;
}
function togglePlanDay(t, i) {
  let days = t.week === PL.ws && Array.isArray(t.days) ? [...t.days] : [false, false, false, false, false, false];
  while (days.length < 6) days.push(false); days[i] = !days[i];
  const any = days.some(Boolean); put({ ...t, week: any ? PL.ws : "", days: any ? days : [] }, t);
}
async function carryOver() {
  const prev = addD(PL.ws, -7), me = USER.email.toLowerCase();
  let ck = {}; try { const s = await getDocs(query(collection(db, "gz_checks"), where("week", "==", prev))); s.docs.forEach(d => ck[d.id] = d.data()); } catch (e) {}
  const L = tasks.filter(t => t.week === prev && isOpen(t) && t.bld === PL.b && canEdit(t));
  const moves = L.map(t => ({ t, days: (t.days || []).map((v, i) => v && (ck[ckKey(prev, t.id, i)] || {}).s !== "done") })).filter(x => x.days.some(Boolean));
  if (!moves.length) return toast(`אין משבוע ${dmy(prev)} משימות פתוחות שלא בוצעו`);
  if (!confirm(`להעביר ${moves.length} משימות שלא בוצעו משבוע ${dmy(prev)} לשבוע ${dmy(PL.ws)}, באותם ימים?`)) return;
  for (const x of moves) await put({ ...x.t, week: PL.ws, days: x.days, notes: (x.t.notes ? x.t.notes + " · " : "") + `הועבר משבוע ${dmy(prev)}` }, x.t);
  toast(`הועברו ${moves.length} משימות`);
}
function planAiDlg() {
  openDlg(`<h2>✨ הכנת לו"ז מטקסט</h2><p class="sub">הדביקו או כתבו את תוכנית השבוע (למשל מסיכום ישיבה או מוואטסאפ). כל שורה/משפט יהפוך למשימה, ישובץ בגזרה, בדירה ובמקצוע, ובימים שנאמרו (א׳–ו׳). מה שלא נאמר לו יום – ייכנס בלי ימים.</p>
  <div class="fld"><label>שבוע</label><b>${dmy(PL.ws)}–${dmy(addD(PL.ws, 5))} · ${bName(PL.b)}</b></div>
  <div class="fld"><textarea id="paT" style="min-height:180px" placeholder="לדוגמה:&#10;א׳-ב׳ איטום מרפסות דירות 19 ו-21 (ציקו)&#10;ג׳ אספקת מטבחים – משאית ומנוף&#10;כל השבוע תיקוני טיח בממ&quot;דים"></textarea></div>
  <div class="act"><button class="or" id="paGo">✨ צור לו"ז</button><button id="paX">ביטול</button></div><div id="paR" class="sub"></div>`);
  $("#paX").onclick = () => $("#dlg").close();
  $("#paGo").onclick = async e => {
    const lines = $("#paT").value.split(/\n+/).map(x => x.trim()).filter(x => x.length > 2); if (!lines.length) return;
    e.target.disabled = true;
    try {
      const m = await import("./bridge.js?v=22");
      const res = await m.sendToZones({ title: `לו"ז שבועי ${bName(PL.b)}`, week: PL.ws, items: lines.map(x => ({ text: x, trade: "", blob: null, done: false, hintBld: PL.b, extra: { source: "plan-text" } })), onProgress: s => { $("#paR").textContent = s; } });
      $("#dlg").close(); toast(`נוספו ${res.length} משימות ללו"ז${(res.skipped || []).length ? ` · ${res.skipped.length} שורות סוננו (כותרות/כפולות)` : ""}`); PL.view = "week"; render();
    } catch (x) { $("#paR").textContent = "נכשל: " + (x.message || x.code); e.target.disabled = false; }
  };
}
function planShare() {
  const L = planTasks(PL.b); if (!L.length) return toast('אין משימות בלו"ז');
  let m = `📅 *לו"ז שבועי – ${bName(PL.b)}* (${dmy(PL.ws)}–${dmy(addD(PL.ws, 5))})\n`;
  DS6.forEach((d, i) => { const D = L.filter(t => t.days[i]); if (!D.length) return; m += `\n*יום ${DN6[i]} ${dmy(addD(PL.ws, i))}:*\n` + D.map(t => `• ${t.title}${t.sub ? ` (${subLabel(t.zone, t.sub)})` : ""} – ${t.zone}${t.owner ? " · " + nameOf(t.owner) : ""}`).join("\n") + "\n"; });
  msgDlg('📤 לו"ז שבועי', m);
}
function vPlan() {
  const bs = isMgr() || isCtl() ? BLDS : [...new Set(vkeys().map(k => k.split("|")[0]))]; if (!bs.includes(PL.b)) PL.b = bs[0] || "3";
  const ti = PL.ws === weekOfD(new Date()) ? todayIdx() : -1; if (PL.day < 0 || PL.day > 5) PL.day = ti >= 0 ? ti : 0;
  let h = `<h1>📅 לו"ז שבועי</h1><div class="act" style="margin:4px 0 10px"><button data-panelclose>חזרה</button>${bs.length > 1 ? bs.map(x => `<button class="${x === PL.b ? "pri" : ""}" data-plb="${x}">${bName(x)}</button>`).join("") : ""}<button id="bellBtn">🔔 התראת בוקר</button>${XPB}</div>
  <div class="act" style="margin:0 0 10px;align-items:center"><button data-plw="-7">◀</button><b>שבוע ${dmy(PL.ws)}–${dmy(addD(PL.ws, 5))}</b><button data-plw="7">▶</button>${PL.ws !== weekOfD(new Date()) ? '<button data-plw="0">השבוע</button>' : ""}</div>
  <div class="tabs mode"><button class="${PL.view === "today" ? "on" : ""}" data-plv="today">📋 דיווח יומי</button><button class="${PL.view === "week" ? "on" : ""}" data-plv="week">🗓️ טבלה שבועית</button><button class="${PL.view === "prep" ? "on" : ""}" data-plv="prep">🧩 הכנת לו"ז</button></div>`;
  const canPlan = ME.role === "mgr" || (!F.view && (ME.keys || []).some(k => k.startsWith(PL.b + "|")));
  if (canPlan) h += `<div class="act" style="margin:0 0 10px"><button class="or" data-pladd="1">＋ משימה ללו"ז</button><button class="wa" data-plai="1">✨ הכנה מטקסט</button><button data-plcarry="1">↪ העבר "לא בוצע" משבוע קודם</button><button data-plshare="1">📤 וואטסאפ</button></div>`;
  const L = planTasks(PL.b);
  if (PL.view === "week") {
    const groups = {}; for (const t of L) (groups[t.trade || "ללא מקצוע"] = groups[t.trade || "ללא מקצוע"] || []).push(t);
    h += `<div class="mx"><table class="lzt"><thead><tr><th>משימה</th>${DS6.map((d, i) => `<th class="${i === ti ? "td" : ""}">${d}<small>${dmy(addD(PL.ws, i))}</small></th>`).join("")}</tr></thead><tbody>` +
      (Object.entries(groups).map(([g, ts]) => `<tr class="fl"><td colspan="7">${esc(g)}</td></tr>` + ts.map(t => `<tr><td class="lzx"><button class="alink" data-gotot="${t.id}">${esc(t.zone)}${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}</button> <span class="opn" data-open="${t.id}">${esc(t.title)}</span></td>${DS6.map((_, i) => { const ed = canEdit(t) ? ` data-pc="${t.id}|${i}" class="edc` : ' class="'; if (!t.days[i]) return `<td${ed}"></td>`; const k = ckOf(t, i); return `<td${ed} on ${k.s === "done" ? "ok" : k.s === "not" ? "no" : k.s ? "pt" : ""}">${k.s ? RS[k.s][0] : "X"}${k.v ? `<small>${RV[k.v][0]}</small>` : ""}</td>`; }).join("")}</tr>`).join("")).join("") || `<tr><td colspan="7" class="sub">אין משימות משובצות לשבוע הזה. משבצים מכפתור 📅 שעל כל משימה.</td></tr>`) +
      `</tbody></table></div><p class="sub">X מתוכנן · ✓ בוצע · ½ חלקי · ✕ לא בוצע · 👍/👎 אימות הבקר. לחיצה על משבצת מוסיפה/מורידה יום · לחיצה על הגזרה פותחת את המשימה.</p>`;
  } else if (PL.view === "prep") {
    h += prepView();
  } else {
    h += `<div class="tabs subs">${DS6.map((d, i) => `<button class="${PL.day === i ? "on" : ""}" data-pld2="${i}">${d} ${dmy(addD(PL.ws, i))}${i === ti ? " · היום" : ""} <b class="cnt">${L.filter(t => t.days[i]).length}</b></button>`).join("")}</div>`;
    const D = L.filter(t => t.days[PL.day]);
    h += D.map(t => { const k = ckOf(t, PL.day), rep = canEdit(t), ver = isCtl();
      return `<div class="task ${k.s === "done" ? "done" : ""}"><div class="head" data-open="${t.id}"><div><div class="t">${esc(t.title)}</div><div class="meta">${esc(bName(t.bld))} · ${esc(t.zone)}${t.sub ? " · <b>" + esc(subLabel(t.zone, t.sub)) + "</b>" : ""}${t.trade ? ` · <span class="trd">${esc(t.trade)}</span>` : ""} · ${esc(nameOf(t.owner))}</div></div>${k.s ? `<span class="st ${k.s === "done" ? "s3" : k.s === "not" ? "s2" : "s1"}">${RS[k.s][1]}</span>` : '<span class="st s0">טרם דווח</span>'}</div>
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
/* ================= הדפסה וייצוא ================= */
const fdate = s => s ? s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4) : "";
const nowTxt = () => { const d = new Date(); return fdate(isoD(d)) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const ST_FILL = { "בטיפול": "wip", "חסם": "bad", "הושלם": "ok" };
const TASK_HEAD = ["בניין", "גזרה", "דירה / תת-גזרה", "משימה", "מקצוע", "אחראי", "סטטוס", "עדיפות", "יעד", "מוקד", "נוספה", "נוספה ע״י", "עודכנה", "חסם מ-", "הושלמה", 'לו"ז', "הערות", "תמונות"];
const planTxt = t => { const d = Array.isArray(t.days) ? t.days.map((v, i) => v ? DS6[i] : "").filter(Boolean) : []; return t.week && d.length ? `שבוע ${dmy(t.week)}: ${d.join(" ")}` : ""; };
const byPlace = (a, b) => String(a.bld).localeCompare(String(b.bld)) || String(a.zone).localeCompare(String(b.zone), "he") || String(a.sub || "").localeCompare(String(b.sub || ""), "he", { numeric: true }) || rank(a) - rank(b);
function taskSheet(name, title, L, sub = "") {
  L = L.slice().sort(byPlace);
  return { name, title, sub: sub || `${L.length} משימות`, head: TASK_HEAD, printCols: [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 13, 16], wide: 3, widths: [9, 14, 12, 46, 14, 14, 10, 9, 11, 6, 15, 14, 11, 11, 11, 18, 40, 7],
    rows: L.map(t => [bName(t.bld), t.zone, subLabel(t.zone, t.sub), t.title, t.trade || "", nameOf(t.owner), t.status, t.priority || "", fdate(t.due), t.focus ? "📌" : "", fdate(t.created) + (realAt(t) ? " " + hhmm(t.at) : ""), t.createdBy ? nameOf(t.createdBy) : "", fdate(t.updated), t.status === "חסם" ? fdate(t.blockedAt) : "", t.status === "הושלם" ? fdate(t.closedAt) : "", planTxt(t), t.notes || "", (t.photos || []).length || ""]),
    fills: L.map(t => { const f = Array(TASK_HEAD.length).fill(null); f[6] = ST_FILL[t.status] || null; if (t.due && isOpen(t) && t.due < today()) f[8] = "bad"; return f; }) };
}
function zoneSummarySheet(keys) {
  const rows = [], fills = [];
  for (const b of BLDS) for (const z of [...new Set([...zonesOf(b), ...tasks.filter(t => t.bld === b).map(t => t.zone)])]) {
    const k = K(b, z); if (keys && !keys.includes(k)) continue;
    const L = tasks.filter(t => t.key === k), c = s => L.filter(t => t.status === s).length, done = c("הושלם");
    rows.push([bName(b), z, ownerFor(b, z), L.length, c("פתוח"), c("בטיפול"), c("חסם"), done, L.length ? Math.round(done / L.length * 100) + "%" : ""]);
    fills.push([null, null, null, null, null, null, c("חסם") ? "bad" : null, null, null]);
  }
  return { name: "סיכום אזורים", title: "סיכום לפי אזור", sub: siteName(), head: ["בניין", "גזרה", "אחראים", 'סה"כ', "פתוחות", "בטיפול", "חסמים", "הושלמו", "% הושלם"], rows, fills };
}
function teamSheet() {
  if (curSite().id !== "bz") { const ppl = ROSTER.filter(r => r.role !== "mgr" && (r.keys || []).some(k => BLDS.includes(k.split("|")[0])));
    return { name: "צוות", title: "הצוות ומשימות לכל אחד", sub: siteName(), head: ["שם", "תפקיד", "גזרות", "אימייל", "פתוחות", "חסמים", "הושלמו"], rows: ppl.map(r => { const m = tasks.filter(t => t.owner === r.id);
      return [r.name || r.id, r.title || "", (r.keys || []).filter(k => BLDS.includes(k.split("|")[0])).map(kLab).join(" · "), r.id, m.filter(isOpen).length, m.filter(t => t.status === "חסם").length, m.filter(t => !isOpen(t)).length]; }) }; }
  const rows = Object.entries(PROFILES).map(([k, p]) => { const rs = ROSTER.filter(r => r.profile === k), keys = [...new Set(rs.flatMap(r => r.keys || []))];
    const mine = tasks.filter(t => rs.some(r => r.id === t.owner));
    return [p.name, p.title || "", p.role === "mgr" ? "כל הגזרות" : keys.map(kLab).join(" · "), rs.map(r => r.id).join(", ") || "לא שויך אימייל", mine.filter(isOpen).length, mine.filter(t => t.status === "חסם").length, mine.filter(t => !isOpen(t)).length]; });
  return { name: "צוות", title: "הצוות ומשימות לכל אחד", head: ["שם", "תפקיד", "גזרות", "אימייל", "פתוחות", "חסמים", "הושלמו"], rows };
}
function zoneMatrixSheet(key) {
  const [b, z] = key.split("|"), ZT = tasks.filter(t => t.key === key), order = tradesList();
  const cols = [...new Set(ZT.map(t => t.trade || ""))].sort((a, c) => (a === "" ? 999 : order.indexOf(a) < 0 ? 500 : order.indexOf(a)) - (c === "" ? 999 : order.indexOf(c) < 0 ? 500 : order.indexOf(c)));
  const subs = subsOf(b, z), rowsK = [...(ZT.some(t => !t.sub || !subs.includes(t.sub)) ? [""] : []), ...subs], FL = [null, "wip", "bad", "ok"];
  const rows = [], fills = [];
  for (const r of rowsK) { const inRow = t => r === "" ? (!t.sub || !subs.includes(t.sub)) : t.sub === r; const fr = [null];
    rows.push([r === "" ? "כללי" : subLabel(z, r), ...cols.map(c => { const x = ZT.filter(t => inRow(t) && (t.trade || "") === c), st = tState(x), o = x.filter(isOpen).length;
      fr.push(st < 0 ? null : FL[st]); return st < 0 ? "" : st === 3 ? `✓ ${x.length}/${x.length}` : `${o} פתוחות · ${TS_LBL[st]}`; })]); fills.push(fr); }
  return { name: "סטטוס " + z, title: `סטטוס האזור · ${bName(b)} · ${z}`, sub: "לפי מקצוע", head: [isApt(z) ? "דירה" : "תת-גזרה", ...cols.map(c => c || "ללא מקצוע")], rows, fills };
}
function aptSheets(b) {
  const p = PROJ[LINKS[b]]; if (!p) return [];
  const T = p.trades || [], FL = [null, "wip", "ok", "na"], rows = [], fills = [], groups = new Set();
  for (const f of p.floors || []) { if (!f.apts.length) continue; groups.add(rows.length); rows.push([f.label]); fills.push(null);
    for (const a of f.apts) { rows.push([a.n, ...T.map(x => ST_APT[cellOf(p, x.id, a.n).s]), (aptPct(b, a.n) || []).join("/")]); fills.push([null, ...T.map(x => FL[cellOf(p, x.id, a.n).s]), null]); } }
  const sum = T.map(x => { const s = aptStats(p, x); return [x.name, s.done, s.wip, s.rel - s.done - s.wip, s.rel, s.rel ? Math.round(s.done / s.rel * 100) + "%" : ""]; });
  return [{ name: `סטטוס דירות ${b}`, title: `סטטוס דירות · ${bName(b)}`, sub: "דירה × מקצוע", head: ["דירה", ...T.map(x => x.name), "הושלם/רלוונטי"], rows, fills, groups },
    { name: `סיכום מקצועות ${b}`, title: `סיכום מקצועות · ${bName(b)}`, head: ["מקצוע", "הושלם", "בביצוע", "לא התחיל", "רלוונטי", "% הושלם"], rows: sum }];
}
function planWeekSheet(b) {
  const L = planTasks(b), groups = new Set(), rows = [], fills = [], FL = { done: "ok", partial: "wip", not: "bad" };
  const by = {}; for (const t of L) (by[t.trade || "ללא מקצוע"] = by[t.trade || "ללא מקצוע"] || []).push(t);
  for (const [g, ts] of Object.entries(by)) { groups.add(rows.length); rows.push([g]); fills.push(null);
    for (const t of ts.sort(byPlace)) { const fr = [null, null, null];
      rows.push([t.title, `${t.zone}${t.sub ? " · " + subLabel(t.zone, t.sub) : ""}`, nameOf(t.owner), ...DS6.map((_, i) => { if (!t.days[i]) { fr.push(null); return ""; } const k = ckOf(t, i); fr.push(k.s ? FL[k.s] : "plan");
        return (k.s ? RS[k.s][1] : "מתוכנן") + (k.v ? " · " + RV[k.v][1] : "") + (k.note ? "\n" + k.note : ""); })]); fills.push(fr); } }
  return { name: `לוז ${b} ${dmy(PL.ws)}`, title: `לו"ז שבועי · ${bName(b)}`, sub: `שבוע ${fdate(PL.ws)}–${fdate(addD(PL.ws, 5))}`, head: ["משימה", "גזרה", "אחראי", ...DS6.map((d, i) => `${d} ${dmy(addD(PL.ws, i))}`)], rows, fills, groups, wide: 0, widths: [40, 18, 13, 14, 14, 14, 14, 14, 14] };
}
function planDaySheet(b, i) {
  const D = planTasks(b).filter(t => t.days[i]).sort(byPlace);
  return { name: `דיווח ${DN6[i]} ${dmy(addD(PL.ws, i))}`, title: `דיווח יומי · ${bName(b)} · יום ${DN6[i]} ${fdate(addD(PL.ws, i))}`, head: ["משימה", "גזרה", "דירה / תת-גזרה", "מקצוע", "אחראי", "דיווח", "הערה", "דיווח ע״י", "אימות בקר", "הערת אימות"],
    rows: D.map(t => { const k = ckOf(t, i); return [t.title, t.zone, subLabel(t.zone, t.sub), t.trade || "", nameOf(t.owner), k.s ? RS[k.s][1] : "טרם דווח", k.note || "", k.by ? nameOf(k.by) : "", k.v ? RV[k.v][1] : "", k.vnote || ""]; }),
    fills: D.map(t => { const k = ckOf(t, i), f = Array(10).fill(null); f[5] = k.s === "done" ? "ok" : k.s === "partial" ? "wip" : k.s === "not" ? "bad" : null; f[8] = k.v === "ok" ? "ok" : k.v === "bad" ? "bad" : null; return f; }) };
}
function zonesSheet() {
  const people = ROSTER.filter(r => r.role !== "mgr"), rows = [];
  for (const b of BLDS) for (const z of zlist(b)) { const k = K(b, z.n), own = people.filter(r => (r.keys || []).includes(k));
    rows.push([bName(b), z.n, own.map(r => r.name).join(", ") || "⚠️ אין אחראי", own.map(r => r.id).join(", "), isApt(z.n) ? `${aptList(b).length} דירות` : z.subs.join(", "), tasks.filter(t => t.key === k).length]); }
  return { name: "גזרות ואחראים", title: "גזרות ואחראים", head: ["בניין", "גזרה", "אחראים", "אימייל", "תתי-גזרות", "משימות"], rows };
}
const tradesSheet = () => ({ name: "מקצועות", title: "רשימת המקצועות", head: ["#", "מקצוע", "משימות פתוחות"], rows: tradesList().map((t, i) => [i + 1, t, tasks.filter(x => isOpen(x) && x.trade === t).length]) });
function usersSheet() {
  const L = ROSTER.slice().sort((a, b) => (a.role === "mgr" ? 0 : 1) - (b.role === "mgr" ? 0 : 1) || (a.name || "").localeCompare(b.name || "", "he"));
  return { name: "משתמשים", title: "משתמשים והרשאות", sub: `${L.length} משתמשים`, head: ["שם", "אימייל", "תפקיד", "תיאור", 'בקר לו"ז', "גזרות", "סטטוס דירות"],
    rows: L.map(r => [r.name || "", r.id, r.role === "mgr" ? "מנהל" : "אחראי גזרה", r.title || "", r.ctl ? "כן" : "", r.role === "mgr" ? "כל הגזרות" : (r.keys || []).map(kLab).join(" · "),
      BLDS.map(b => { const p = LINKS[b] && PROJ[LINKS[b]], x = p && (p.roles || {})[r.id]; return p ? `ב${b}: ${x ? APR[x.role] || x.role : "ללא"}` : ""; }).filter(Boolean).join(" · ")]) };
}
// מה אפשר לייצא מהמסך הנוכחי
function xpSets() {
  const S = [], add = (label, fn, hint = "") => S.push({ label, fn, hint }), mine = tasks.filter(canSee), P = F.panel, mgr = isMgr();
  if (P === "blocks") add("חסמים פתוחים", () => [taskSheet("חסמים", "חסמים פתוחים", mine.filter(t => t.status === "חסם"))]);
  else if (P === "focus") add("משימות מוקד", () => [taskSheet("מוקד", "משימות המוקד", mine.filter(t => t.focus && isOpen(t)))]);
  else if (P === "loz") {
    add(`לו"ז שבועי – ${bName(PL.b)}`, () => [planWeekSheet(PL.b)], `שבוע ${dmy(PL.ws)}, כולל דיווחים ואימות`);
    if (PL.day >= 0) add(`דיווח יומי – יום ${DN6[PL.day]}`, () => [planDaySheet(PL.b, PL.day)]);
    add(`דיווח לכל ימי השבוע`, () => { const A = DS6.map((_, i) => planDaySheet(PL.b, i)), L = A.filter(s => s.rows.length); return L.length ? L : A.slice(0, 1); }, "גיליון לכל יום");
    add(`כל המשימות בלו"ז השבוע`, () => [taskSheet("משימות בלוז", `משימות בלו"ז · ${bName(PL.b)}`, planTasks(PL.b), `שבוע ${dmy(PL.ws)}`)]);
  } else if (P.startsWith("apt")) { const b = P.slice(3); if (PROJ[LINKS[b]]) { add(`סטטוס דירות – ${bName(b)}`, () => [aptSheets(b)[0]], "דירה × מקצוע, צבעים לפי סטטוס"); add("סיכום לפי מקצוע", () => [aptSheets(b)[1]]); } }
  else if (P === "zones") { add("גזרות ואחראים", () => [zonesSheet()]); add("רשימת מקצועות", () => [tradesSheet()]); }
  else if (P === "admin") add("משתמשים והרשאות", () => [usersSheet()]);
  else {
    if (F.zone) { const [b, z] = F.zone.split("|"), zl = `${bName(b)} · ${z}${F.sub ? " · " + subLabel(z, F.sub) : ""}${F.tr ? " · " + F.tr : ""}`;
      add(`משימות – ${zl}`, () => [taskSheet(z, `משימות · ${zl}`, zoneTasks(mine, F.zone))], F.sub || F.tr ? "לפי הסינון שבחרתם" : "");
      add(`סטטוס האזור – ${z}`, () => [zoneMatrixSheet(F.zone)], "תת-גזרה × מקצוע"); }
    add(mgr ? "כל המשימות הפתוחות" : "כל המשימות הפתוחות שלי", () => [taskSheet("פתוחות", "משימות פתוחות", mine.filter(isOpen))]);
    add(mgr ? "כל המשימות (כולל שהושלמו)" : "כל המשימות שלי (כולל שהושלמו)", () => [taskSheet("כל המשימות", "כל המשימות", mine)]);
    add("חסמים פתוחים", () => [taskSheet("חסמים", "חסמים פתוחים", mine.filter(t => t.status === "חסם"))]);
    add("משימות מוקד", () => [taskSheet("מוקד", "משימות המוקד", mine.filter(t => t.focus && isOpen(t)))]);
    add("משימות באיחור", () => [taskSheet("באיחור", "משימות שעבר להן היעד", mine.filter(t => isOpen(t) && t.due && t.due < today()))]);
    add("סיכום לפי אזור", () => [zoneSummarySheet(mgr ? null : vkeys())]);
    if (mgr) add("הצוות", () => [teamSheet()]);
  }
  return S;
}
// חוברת מלאה – כל נתון שיש לך הרשאה אליו, גיליון לכל אחד
function allSheets() {
  const mgr = isMgr(), mine = tasks.filter(canSee), bs = mgr || isCtl() ? BLDS : [...new Set(vkeys().map(k => k.split("|")[0]))];
  const out = [taskSheet("פתוחות", "משימות פתוחות", mine.filter(isOpen)), taskSheet("כל המשימות", "כל המשימות", mine), taskSheet("חסמים", "חסמים פתוחים", mine.filter(t => t.status === "חסם")),
    taskSheet("מוקד", "משימות המוקד", mine.filter(t => t.focus && isOpen(t))), zoneSummarySheet(mgr ? null : vkeys())];
  if (mgr) out.push(teamSheet());
  for (const b of bs) out.push(planWeekSheet(b));
  for (const b of bs) out.push(...aptSheets(b));
  if (mgr) out.push(zonesSheet(), tradesSheet(), usersSheet());
  return out;
}
const xpName = label => `${siteName().replace(/["'׳״]/g, "").replace(/[^\p{L}\p{N} ._-]+/gu, " ").trim()} - ${label.replace(/["'׳״]/g, "").replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60)} - ${fdate(today())}.xlsx`;
async function xpExcel(label, sheets) { if (!sheets.length) return toast("אין נתונים לייצוא"); const { xlsx, deliver } = await import("./export.js?v=1"); const r = await deliver(xlsx(sheets), xpName(label)); if (r === "downloaded") toast("הקובץ ירד ✓"); }
async function xpPrint(sheets) { if (!sheets.length) return toast("אין נתונים להדפסה"); const { printSheets } = await import("./export.js?v=1"); printSheets(sheets, `הופק ע״י ${ME ? ME.name : ""} · ${nowTxt()}`); }
function xpDlg() {
  const S = xpSets(), mgr = ME && ME.role === "mgr" && !F.view;
  openDlg(`<h2>🖨️ הדפסה וייצוא</h2><p class="sub">Excel נפתח באקסל או ב-Google Sheets. בהדפסה אפשר גם לבחור "שמירה כ-PDF".</p>
    ${S.map((s, i) => `<div class="xp-row"><b>${esc(s.label)}${s.hint ? `<small>${esc(s.hint)}</small>` : ""}</b><button data-xx="${i}">📊 Excel</button><button data-xpr="${i}">🖨️ הדפסה</button></div>`).join("") || '<div class="empty">אין במסך הזה נתונים לייצוא.</div>'}
    <div class="xp-row"><b>📦 הכל בקובץ Excel אחד<small>${mgr ? 'משימות, חסמים, מוקד, סיכום אזורים, צוות, לו"ז, סטטוס דירות, גזרות, מקצועות ומשתמשים' : 'המשימות שלך, סיכום, לו"ז וסטטוס דירות'} – גיליון לכל נתון</small></b><button class="or" data-xall="1">📊 Excel</button></div>
    <div class="act"><button id="xpX">סגירה</button></div>`);
  const run = async (b, f) => { b.disabled = true; try { await f(); } catch (e) { console.error(e); toast("הייצוא נכשל – " + (e.message || e)); } finally { b.disabled = false; } };
  $("#dlgb").querySelectorAll("[data-xx]").forEach(b => b.onclick = () => run(b, () => { const s = S[+b.dataset.xx]; return xpExcel(s.label, s.fn()); }));
  $("#dlgb").querySelectorAll("[data-xpr]").forEach(b => b.onclick = () => { const s = S[+b.dataset.xpr]; $("#dlg").close(); run(b, () => xpPrint(s.fn())); });
  $("#dlgb").querySelector("[data-xall]").onclick = e => run(e.currentTarget, () => xpExcel("דוח מלא", allSheets()));
  $("#xpX").onclick = () => $("#dlg").close();
}
const XPB = `<button data-xp="1">🖨️ הדפסה / ייצוא</button>`;

/* ================= פרויקטים ================= */
const noZones = () => { toast('אין עדיין גזרות בפרויקט – מוסיפים במסך "גזרות ואחראים"'); if (ME.role === "mgr") { F.panel = "zones"; render(); } };
function switchSite(id) {
  F.site = id; F.zone = ""; F.sub = ""; F.tr = ""; F.mode = ""; F.panel = ""; F.view = ""; F.trade = ""; CH.ctx = { b: "", z: "", sub: "" };
  applySite(); render(); window.scrollTo(0, 0);
}
const newBldId = used => { let id; do { id = "b" + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 4); } while (used.has(id)); used.add(id); return id; };
const allBldIds = () => new Set(sitesAll().flatMap(x => x.blds.map(y => y.id)));
const splitNames = v => [...new Set(String(v || "").split(/[,،\n]/).map(x => x.trim()).filter(Boolean))];
function newSiteDlg() {
  if (!isSuperMe()) return toast("רק עידן יכול לפתוח פרויקט חדש");
  openDlg(`<h2>🏗 פרויקט חדש</h2><p class="sub">הפרויקט נפתח ריק. אחרי הפתיחה מוסיפים גזרות ומשייכים אחראים במסך "גזרות ואחראים". אחראי יראה רק פרויקטים שבהם יש לו גזרות.</p>
    <div class="fld"><label>שם הפרויקט</label><input id="nsN" placeholder="למשל: מינץ 16"></div>
    <div class="fld"><label>בניינים (מופרדים בפסיקים)</label><input id="nsB" placeholder="למשל: מינץ 16 · או: בניין A, בניין B"><div class="sub">אם יש בניין אחד – אפשר להשאיר ריק, והוא יקבל את שם הפרויקט.</div></div>
    <div class="act"><button class="or" id="nsOk">פתח פרויקט</button><button id="nsX">ביטול</button></div>`);
  $("#nsX").onclick = () => $("#dlg").close();
  $("#nsOk").onclick = async e => {
    const name = $("#nsN").value.trim(); if (!name) { toast("חסר שם פרויקט"); return $("#nsN").focus(); }
    if (sitesAll().some(x => x.name === name)) return toast("כבר יש פרויקט בשם הזה");
    const names = splitNames($("#nsB").value), used = allBldIds(), blds = (names.length ? names : [name]).map(n => ({ id: newBldId(used), name: n }));
    const id = "s" + Date.now().toString(36); e.target.disabled = true;
    try { await setDoc(doc(db, "gz_meta", "main"), { sites: { [id]: { name, blds, at: Date.now(), by: USER.email.toLowerCase() } } }, { merge: true });
      SITES_META = { ...SITES_META, [id]: { name, blds, at: Date.now() } }; $("#dlg").close(); switchSite(id); F.panel = "zones"; render(); toast("הפרויקט נפתח – עכשיו מוסיפים גזרות ואחראים"); }
    catch (x) { e.target.disabled = false; toast("לא נשמר – " + (x.code || x.message)); }
  };
}
function addBldDlg() {
  const site = curSite(); if (!isSuperMe() || site.id === "bz") return;
  openDlg(`<h2>＋ בניין ב${esc(site.name)}</h2><div class="fld"><label>שם הבניין (אפשר כמה, מופרדים בפסיקים)</label><input id="abN"></div><div class="act"><button class="or" id="abOk">הוסף</button><button id="abX">ביטול</button></div>`);
  $("#abX").onclick = () => $("#dlg").close();
  $("#abOk").onclick = async () => { const names = splitNames($("#abN").value).filter(n => !site.blds.some(x => x.name === n)); if (!names.length) return toast("חסר שם");
    const used = allBldIds(), blds = [...site.blds, ...names.map(n => ({ id: newBldId(used), name: n }))];
    try { await setDoc(doc(db, "gz_meta", "main"), { sites: { [site.id]: { blds } } }, { merge: true }); $("#dlg").close(); toast("נוסף"); } catch (x) { toast("לא נשמר – " + (x.code || "")); } };
}

/* פתיחת משימה מכל מקום: מי שמורשה – טופס עריכה; אחרים – כרטיס פרטים לקריאה */
function openTask(id) {
  const t = tasks.find(x => x.id === id); if (!t) return toast("המשימה לא נמצאה (אולי נמחקה)");
  if (canEdit(t)) return editDlg(t);
  const row = (k, v) => v ? `<div class="kv"><span>${k}</span><b>${v}</b></div>` : "";
  openDlg(`<h2>${t.focus ? "📌 " : ""}${esc(t.title)}</h2><p class="sub">${esc(addedTxt(t))}</p>${photoHtml(t)}
    <div class="kvs">${row("מיקום", `${esc(bName(t.bld))} · ${esc(t.zone)}${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}`)}${row("סטטוס", `<span class="st s${ST.indexOf(t.status)}">${esc(t.status)}</span>`)}${row("מקצוע", esc(t.trade))}${row("אחראי", esc(nameOf(t.owner)) || "—")}${row("עדיפות", esc(t.priority))}${row("יעד", t.due ? fdate(t.due) : "")}${row("חסם מ-", t.status === "חסם" ? fdate(t.blockedAt) : "")}${row("הושלמה", t.status === "הושלם" ? fdate(t.closedAt) : "")}${row('לו"ז', esc(planTxt(t)))}${row("עודכנה", t.updated ? `${fdate(t.updated)}${t.updatedBy ? " ע״י " + esc(nameOf(String(t.updatedBy).toLowerCase())) : ""}` : "")}</div>
    ${t.notes ? `<div class="note" style="white-space:pre-wrap">${esc(t.notes)}</div>` : ""}<p class="sub">צפייה בלבד – המשימה לא בגזרות שלך.</p><div class="act"><button id="tvX">סגירה</button></div>`);
  $("#tvX").onclick = () => $("#dlg").close();
}
function openDlg(h) { $("#dlgb").innerHTML = h; $("#dlg").showModal(); }
function editDlg(t, preset, fresh, onDone, planInit, onSubmit) {
  const isNew = !t || !!fresh; const myKeys = ME.role === "mgr" ? allKeys() : (ME.keys || []).filter(k => BLDS.includes(k.split("|")[0]));
  if (!myKeys.length && isNew) return noZones();
  const [pb, pz] = (preset || myKeys[0]).split("|");
  t = t || { id: uid(), title: "", bld: pb, zone: pz, sub: F.sub && preset === F.zone ? F.sub : "", trade: F.tr && preset === F.zone ? F.tr : "", owner: ME.role === "mgr" ? "" : USER.email.toLowerCase(), priority: "רגילה", status: "פתוח", notes: "", due: "", focus: false, created: today(), closedAt: "", blockedAt: "" };
  const blds = [...new Set(myKeys.map(k => k.split("|")[0]))];
  openDlg(`<h2>${isNew ? "משימה חדשה" : "עריכת משימה"}</h2>${!isNew && addedTxt(t) ? `<p class="sub" style="margin-top:-6px">➕ ${esc(addedTxt(t))}${t.updatedBy && t.updated ? ` · עודכנה ${dmy(t.updated)} ע״י ${esc(nameOf(String(t.updatedBy).toLowerCase()))}` : ""}</p>` : ""}
  <div class="fld"><label>כותרת</label><input id="fT" value="${esc(t.title)}" placeholder="מה צריך לעשות"></div>
  <div class="row2"><div class="fld"><label>בניין</label><select id="fB" ${blds.length < 2 ? "disabled" : ""}>${blds.map(b => `<option value="${b}" ${t.bld === b ? "selected" : ""}>${bName(b)}</option>`).join("")}</select></div><div class="fld"><label>אזור</label><select id="fZ"></select></div></div>
  <div class="row2"><div class="fld" id="fSubW"><label>תת-גזרה</label><select id="fSub"></select></div><div class="fld"><label>מקצוע *</label><select id="fTr" required><option value="">— בחרו מקצוע —</option>${[...new Set([...tradesList(), ...(t.trade ? [t.trade] : [])])].map(x => `<option ${t.trade === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div></div>
  <div class="row2"><div class="fld"><label>אחראי *</label><select id="fO" required></select></div><div class="fld"><label>עדיפות</label><select id="fP">${PRI.map(p => `<option ${t.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select></div></div>
  <div class="row2"><div class="fld"><label>סטטוס</label><select id="fS">${ST.map(s => `<option ${t.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></div><div class="fld"><label>יעד</label><input type="date" id="fD" value="${esc(t.due)}"></div></div>
  <div class="fld"><label>הערות שטח</label><textarea id="fN">${esc(t.notes)}</textarea></div>
  <div class="fld"><label>📅 לו"ז שבועי</label><div class="row2"><select id="fW"></select><div class="chips" id="fDays"></div></div></div>
  <div class="act"><button class="pri" id="fSave">שמור</button><button id="fCancel">ביטול</button>${isNew ? "" : `<button id="fDel" style="color:var(--red);margin-inline-start:auto">מחק</button>`}</div>`);
  const fillZ = () => { const b = $("#fB").value; $("#fZ").innerHTML = myKeys.filter(k => k.startsWith(b + "|")).map(k => k.split("|")[1]).map(z => `<option ${t.zone === z ? "selected" : ""}>${esc(z)}</option>`).join(""); fillO(); fillS(); };
  const fillS = () => { const b = $("#fB").value, z = $("#fZ").value, L = subsOf(b, z); $("#fSubW").hidden = !L.length; $("#fSub").innerHTML = `<option value="">— כללי (כל ${esc(z)}) —</option>` + L.map(x => `<option value="${esc(x)}" ${t.sub === x ? "selected" : ""}>${esc(subLabel(z, x))}</option>`).join(""); };
  const fillO = () => { const k = K($("#fB").value, $("#fZ").value); const c = ROSTER.filter(r => r.role === "mgr" || (r.keys || []).includes(k)); const mgr = ME.role === "mgr";
    // אחראי חובה. "ללא אחראי" – בחירה מפורשת, רק למנהל. משימה קיימת בלי אחראי – לא מסמנים מראש, כדי שהמנהל יחליט.
    const def = c.some(r => r.id === t.owner) ? t.owner : (!isNew && !t.owner) ? "" : (c.find(r => r.role !== "mgr") || c[0] || {}).id;
    $("#fO").innerHTML = `<option value="">— בחרו אחראי —</option>${mgr ? `<option value="-">ללא אחראי (החלטת מנהל)</option>` : ""}` + c.map(r => `<option value="${esc(r.id)}" ${def === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join(""); };
  const ws0 = weekOfD(new Date()); let fw = (planInit && planInit.week) || t.week || "";
  const wopts = [...new Set([fw, ws0, addD(ws0, 7), addD(ws0, 14)].filter(Boolean))];
  let fdays = t.week === fw && Array.isArray(t.days) ? [...t.days] : [false, false, false, false, false, false];
  const drawW = () => { $("#fW").innerHTML = `<option value="">— לא בלו"ז —</option>` + wopts.map(w => `<option value="${w}" ${w === fw ? "selected" : ""}>שבוע ${dmy(w)}</option>`).join("");
    $("#fDays").innerHTML = fw ? DS6.map((d, i) => `<label class="dchk"><input type="checkbox" data-fd="${i}" ${fdays[i] ? "checked" : ""}> ${d} ${dmy(addD(fw, i))}</label>`).join("") : ""; };
  drawW(); $("#fW").onchange = e => { fw = e.target.value; fdays = t.week === fw && Array.isArray(t.days) ? [...t.days] : [false, false, false, false, false, false]; drawW(); };
  fillZ(); $("#fB").onchange = fillZ; $("#fZ").onchange = () => { fillO(); fillS(); }; $("#fCancel").onclick = () => { $("#dlg").close(); if (onDone) onDone(); };
  if ($("#fDel")) $("#fDel").onclick = () => { if ($("#fDel").dataset.sure) { $("#dlg").close(); del(t.id); } else { $("#fDel").dataset.sure = 1; $("#fDel").textContent = "לחצו שוב למחיקה"; } };
  $("#fT").onblur = () => { if (!$("#fTr").value) { const c = classify($("#fT").value); if (c) $("#fTr").value = c; } };
  $("#fSave").onclick = () => { const title = cleanTitle($("#fT").value); if (!title) return $("#fT").focus(); const s = $("#fS").value;
    if (!$("#fTr").value) { toast("בחרו מקצוע"); return $("#fTr").focus(); }
    if (!$("#fO").value) { toast(ME.role === "mgr" ? 'בחרו אחראי (או "ללא אחראי")' : "בחרו אחראי"); return $("#fO").focus(); }
    const n = { ...t, title, bld: $("#fB").value, zone: $("#fZ").value, sub: $("#fSubW").hidden ? "" : $("#fSub").value, trade: $("#fTr").value, owner: $("#fO").value === "-" ? "" : $("#fO").value, priority: $("#fP").value, status: s, due: $("#fD").value, notes: $("#fN").value.trim() };
    if (s === "הושלם" && t.status !== "הושלם") n.closedAt = today(); if (s !== "הושלם") n.closedAt = ""; if (s === "חסם" && t.status !== "חסם") n.blockedAt = today();
    const dd = DS6.map((_, i) => !!(document.querySelector(`[data-fd="${i}"]`) || {}).checked); if (fw && dd.some(Boolean)) { n.week = fw; n.days = dd; } else { n.week = ""; n.days = []; }
    $("#dlg").close(); if (onSubmit) onSubmit(n); else { put(n, isNew ? undefined : t); toast("נשמר"); } if (onDone) onDone(); };
}
function msgDlg(title, text) {
  openDlg(`<h2>${title}</h2><div class="msg">${esc(text)}</div><div class="act"><button class="or" id="mCopy">העתק הודעה</button><a href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener"><button>וואטסאפ</button></a><button id="mClose">סגור</button></div>`);
  $("#mClose").onclick = () => $("#dlg").close();
  $("#mCopy").onclick = async e => { try { await navigator.clipboard.writeText(text); e.target.textContent = "הועתק ✓"; } catch (err) { e.target.textContent = "סמנו והעתיקו ידנית"; } };
}
const scopeLabel = () => isMgr() ? siteName() : vkeys().map(k => k.replace("|", " · ")).map(s => bName(s)).join(" | ");
function morning() {
  const v = viewer(), L = tasks.filter(canSee), o = L.filter(isOpen); let m = `☀️ *סטטוס בוקר – ${v.name}* (${dmy(today())})\n${scopeLabel()}\n`;
  const f = o.filter(t => t.focus); if (f.length) m += `\n📌 *מוקד:*\n` + f.map(t => "• " + t.title).join("\n") + "\n";
  const w = o.filter(t => t.status === "בטיפול" || t.priority === "גבוהה"); if (w.length) { const g = {}; for (const t of w) (g[`${bName(t.bld)} · ${t.zone}`] = g[`${bName(t.bld)} · ${t.zone}`] || []).push(t); m += `\n*היום:*`; for (const [k, ts] of Object.entries(g)) m += `\n${k}\n` + ts.map(t => "• " + t.title).join("\n"); m += "\n"; }
  const b = o.filter(t => t.status === "חסם"); m += `\n⛔ *חסמים:* ` + (b.length ? "\n" + b.map(t => `• ${t.title} (${bName(t.bld)} · ${t.zone})`).join("\n") : "אין");
  return m + `\n\nפתוחות: ${o.length}`;
}
function evening() {
  const v = viewer(), L = tasks.filter(canSee), td = today();
  const sec = (h, a) => a.length ? `\n${h} (${a.length})\n` + a.map(t => `• ${t.title}${isMgr() ? ` – ${bName(t.bld)}` : ""}`).join("\n") + "\n" : "";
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
  const T = e.target.closest("button,[data-zone],[data-status],[data-cphoto],[data-pc],[data-open]"); if (!T) return; const d = T.dataset;
  if (T.id === "logout") return signOut(auth);
  if (d.xp) return xpDlg();
  if (T.id === "admin") { F.panel = "admin"; MYPROJ = null; return render(); }
  if (T.id === "zonesBtn" || T.id === "zonesBtn2") { F.panel = "zones"; return render(); }
  if (d.bldadd) return addBldDlg();
  if (d.znew || d.zsave || d.zdel || d.zrm) return zAct(d, T);
  if ("sub" in d) { F.sub = d.sub; return render(); }
  if ("mode" in d) { F.mode = d.mode; return render(); }
  if ("tr" in d) { F.tr = d.tr; return render(); }
  if (d.zcell) { const [r, c] = d.zcell.split("§"); F.sub = r; F.tr = c; F.mode = ""; return render(); }
  if (d.trsave) { const L = [...new Set($("#trL").value.split(/[,،\n]/).map(x => x.trim()).filter(Boolean))]; return setDoc(doc(db, "gz_meta", "main"), { trades: L }, { merge: true }).then(() => { markSaved($("#trL")); toast("נשמר"); }).catch(() => toast("אין הרשאה")); }
  if (d.aptc) { const [b, tid, a] = d.aptc.split("|"); return setAptCell(b, tid, a); }
  if (d.gotoapt) { const [b, a] = d.gotoapt.split("|"); F.panel = ""; F.zone = K(b, "דירות"); F.sub = a; jumpZone = true; return render(); }
  if (d.viewas) { F.view = d.viewas; F.zone = ""; F.sub = ""; F.panel = ""; return render(); }
  if (d.status) { F.panel = "apt" + d.status; F.trade = ""; return render(); }
  if ("trade" in d) { F.trade = d.trade; return render(); }
  if (d.apt) return setApt(F.panel.slice(3), d.apt);
  if (T.id === "seed") { T.disabled = true; return seed().catch(() => toast("אין הרשאה")); }
  if (d.act) { if (d.act === "morning") msgDlg("☀️ סטטוס בוקר", morning()); else if (d.act === "evening") msgDlg("🌙 סיכום ערב", evening()); else F.panel = F.panel === d.act ? "" : d.act; return render(); }
  if ("panelclose" in d) { F.panel = ""; return render(); }
  if (d.zone) { if (F.zone === d.zone) { F.zone = ""; forceY = zoneBackY; } else { if (!F.zone) zoneBackY = window.scrollY; F.zone = d.zone; jumpZone = true; } F.sub = ""; F.tr = ""; F.mode = ""; return render(); }
  if ("closezone" in d) { F.zone = ""; forceY = zoneBackY; return render(); }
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
  if (d.gotot) { const t = tasks.find(y => y.id === d.gotot); if (t) { F.panel = ""; F.zone = t.key; F.sub = t.sub || ""; F.mode = ""; F.tr = ""; jumpZone = true; } return render(); }
  if ("chat" in d) { const [b, z, sub] = (d.chat || "").split("|"); return openChat({ b: b || "", z: z || "", sub: sub || "" }); }
  if (d.cundo) return undoPlaced(d.cundo.split(","));
  if (d.cphoto) return showPhoto(d.cphoto);
  if (d.add) return editDlg(null, d.add);
  if (d.open) return openTask(d.open);
  if (d.edit) return openTask(d.edit);
  if (d.set) { const [id, s] = d.set.split("|"), b = tasks.find(x => x.id === id); const t = { ...b, status: s }; t.closedAt = s === "הושלם" ? today() : ""; return put(t, b); }
  if (d.block) { const b = tasks.find(x => x.id === d.block); put({ ...b, status: "חסם", blockedAt: today() }, b); return toast("⛔ עלה לאמיל"); }
  if (d.focus) { const t = tasks.find(x => x.id === d.focus); return put({ ...t, focus: !t.focus }, t); }
  if (d.ctl) { const r = ROSTER.find(x => x.id === d.ctl); return (async () => { for (const x of samePerson(d.ctl)) await updateDoc(doc(db, "gz_roster", x.id), { ctl: !r.ctl }).catch(() => toast("אין הרשאה")); })(); }
  if (d.uedit) return userDlg(d.uedit);
  if (d.unassign) { if (T.dataset.sure) return deleteDoc(doc(db, "gz_roster", d.unassign)).catch(() => toast("אין הרשאה")); T.dataset.sure = 1; T.textContent = "לחצו שוב לאישור"; }
});
document.addEventListener("change", async e => { const lb = e.target.dataset && e.target.dataset.link;
  if (e.target.matches && e.target.matches("[data-zadd],[data-link]")) e.target.blur(); // בחירה שמבצעת פעולה מיד – לא "טקסט שלא נשמר"
  const za = e.target.dataset && e.target.dataset.zadd;
  if (za && e.target.value) { try { for (const r of samePerson(e.target.value)) await updateDoc(doc(db, "gz_roster", r.id), { keys: arrayUnion(za) }); toast("האחראי שויך"); syncRoles(true); } catch (x) { toast("אין הרשאה"); } return; }
  if (lb) { try { await setDoc(doc(db, "gz_meta", "main"), { links: { ...LINKS, [lb]: e.target.value } }, { merge: true }); toast("נשמר"); } catch (x) { toast("אין הרשאה"); } return; }
  if (e.target.id === "viewAs") { F.view = e.target.value; F.zone = ""; F.sub = ""; F.panel = ""; render(); }
  if (e.target.id === "siteSel") { const v = e.target.value; if (v === "__new") { e.target.value = curSite().id; return newSiteDlg(); } switchSite(v); } });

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
    USER = u; ME = null; tasks = []; ALLT = []; if (taskUnsub) taskUnsub(); taskUnsub = null; taskSig = ""; unsub.forEach(x => x()); unsub = []; aptUnsub.forEach(x => x()); aptUnsub = []; PL.unsub.forEach(x => x()); PL.unsub = []; PROJ = {}; CELLS = {}; PERR = {}; LINKS = {};
    if (!u) return render();
    const em = u.email.toLowerCase();
    unsub.push(onSnapshot(doc(db, "gz_roster", em), s => {
      const had = !!ME;
      if (s.exists()) ME = { id: s.id, ...s.data() };
      else if (SUPER.includes(em)) { ME = { id: em, ...PROFILES.idan, profile: "idan" }; setDoc(doc(db, "gz_roster", em), { ...PROFILES.idan, profile: "idan" }).catch(e => console.warn(e)); }
      else ME = null;
      if (ME) applySite();
      if (ME && !had) { const keep = unsub.shift(); subscribe(); unsub.unshift(keep); }
      had ? liveRender() : render();
    }, e => { console.warn(e); RULES_ERR = e.code === "permission-denied"; render(); }));
  });
}
