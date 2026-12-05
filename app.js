import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut, GoogleAuthProvider, signInWithPopup, signInWithRedirect, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, setDoc, updateDoc, arrayUnion, arrayRemove, deleteDoc, getDocs, query, where, writeBatch } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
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
const DEFZ = { "3": ZONES.slice(), "5": ["דירות", "מרתף -1", "מרתף -2", 'ספקים ולו"ז', "טופס 4"] };
let STRUCT = {}; // gz_meta/main.zones: { "3": [{ n, subs: [] }], ... }
const zonesOf = b => (STRUCT[b] && STRUCT[b].length) ? STRUCT[b].map(z => z.n) : DEFZ[b];
const allKeys = () => BLDS.flatMap(b => zonesOf(b).map(z => K(b, z)));
const isApt = z => z === "דירות";
function aptList(b) { const p = PROJ[LINKS[b]]; return p ? (p.floors || []).flatMap(f => f.apts.map(a => String(a.n))) : []; }
const subsOf = (b, z) => isApt(z) ? aptList(b) : (((STRUCT[b] || []).find(x => x.n === z) || {}).subs || []);
const DEFT = ["אינסטלציה", "חשמל", "צבע", "ריצוף וחיפוי", "איטום", "גבס", "אלומיניום", "מיזוג", "נגרות ודלתות", "מטבחים ושיש", "מסגרות", "מעלית", "כיבוי אש", "פיתוח וגינון", "ניקיון", "ספקים ואספקה", "תיאום ופיקוח"];
let TRADES = null;
const tradesList = () => (TRADES && TRADES.length) ? TRADES : DEFT;
const TKW = [[/אינסטל|צנרת|נזיל|ברז|סניטר|ניקוז|ביוב|אינטרפוץ|כיור|אסל|מקלחו|דוד/, "אינסטלציה"], [/חשמל|תאור|שקע|לוח |מפסק|גוף תאורה|אינטרקום/, "חשמל"],
  [/צבע|שפכטל|טיח/, "צבע"], [/ריצוף|רצף|אריח|חיפוי|פנלים|רובה|אבן/, "ריצוף וחיפוי"], [/איטום|רטיבות|הצפה|ממברנ/, "איטום"], [/גבס|הנמכ|תקרה אקוסט/, "גבס"],
  [/אלומיניום|חלון|ויטרינ|תריס|זיגוג|גריל/, "אלומיניום"], [/מיזוג|מזגן|מעבה|פתחי מיזוג/, "מיזוג"], [/דלת|משקוף|נגר|ארון|ארונות/, "נגרות ודלתות"],
  [/מטבח|שיש/, "מטבחים ושיש"], [/מעקה|מסגר|פרגול|סורג/, "מסגרות"], [/מעלית/, "מעלית"], [/כיבוי|מתז|ספרינקלר|גלאי|עשן/, "כיבוי אש"],
  [/פיתוח|גינון|חצר|שביל|גדר|השקיה/, "פיתוח וגינון"], [/ניקיון|פינוי|מיון|פסולת/, "ניקיון"], [/ספק|אספק|הזמנ|מדיד/, "ספקים ואספקה"], [/מכון התקנים|טופס 4|יועץ|תוכנ|בדיק|פיקוח/, "תיאום ופיקוח"]];
function classify(text) { const t = String(text || ""); for (const [re, n] of TKW) if (re.test(t) && tradesList().includes(n)) return n; return ""; }
const subLabel = (z, sub) => !sub ? "" : isApt(z) ? "דירה " + sub : sub;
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

/* ---------- Firebase (פרויקט משותף עם סטטוס דירות: status-dirot) ---------- */
const SUPER = ["idanamos@gmail.com"];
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
let RULES_ERR = false, LINKS = {}, PROJ = {}, CELLS = {}, PERR = {}, aptUnsub = [], MYPROJ = null, loginMsg = "";
const isMgr = () => ME && ME.role === "mgr" && !F.view;
const viewer = () => !F.view ? ME : F.view.startsWith("p:") ? { id: F.view, ...PROFILES[F.view.slice(2)] } : ROSTER.find(r => r.id === F.view);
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
  try { await setDoc(doc(db, "gz_tasks", t.id), t); } catch (e) { toast("אין הרשאה או אין חיבור – " + (e.code || "")); }
}
async function del(id) { try { await deleteDoc(doc(db, "gz_tasks", id)); } catch (e) { toast("אין הרשאה למחיקה"); } }

/* ---------- מינויים לנתונים ---------- */
function subscribe() {
  unsub.forEach(u => u()); unsub = [];
  unsub.push(onSnapshot(collection(db, "gz_roster"), s => { ROSTER = s.docs.map(d => ({ id: d.id, ...d.data() })); ME = ROSTER.find(r => r.id === USER.email.toLowerCase()) || ME; subTasks(); render(); }, e => console.warn(e)));
  unsub.push(onSnapshot(doc(db, "gz_meta", "main"), s => { const md = s.exists() ? s.data() : {}; LINKS = md.links || {}; STRUCT = md.zones || {}; TRADES = md.trades || null; subApts(); render(); }, e => console.warn(e)));
  subTasks();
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
  const keys = ME.role === "mgr" ? null : (ME.keys || []).slice(0, 30); const sig = keys ? keys.join(",") : "*";
  if (sig === taskSig && taskUnsub) return; if (taskUnsub) taskUnsub(); taskSig = sig;
  if (keys && !keys.length) { tasks = []; taskUnsub = () => {}; return; }
  const onErr = e => toast("שגיאת הרשאות: " + e.code), redraw = () => { if (!$("#dlg").open) render(); };
  if (!keys) { taskUnsub = onSnapshot(collection(db, "gz_tasks"), s => { tasks = s.docs.map(d => ({ ...d.data(), id: d.id })); migrateSubs(); redraw(); }, onErr); return; }
  const parts = {}; // מאזין נפרד לכל גזרה – תואם לכללי האבטחה
  const us = keys.map(k => onSnapshot(query(collection(db, "gz_tasks"), where("key", "==", k)), s => { parts[k] = s.docs.map(d => ({ ...d.data(), id: d.id })); tasks = Object.values(parts).flat(); redraw(); }, onErr));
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
  if (ME.role === "mgr") h += `<select id="viewAs" style="width:auto;min-height:38px"><option value="">תמונת מצב מלאה</option>${viewOpts()}</select><button id="zonesBtn" style="min-height:38px">גזרות ואחראים</button><button id="admin" style="min-height:38px">משתמשים</button>`;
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
  const L = tasks; let h = `<h1>תמונת מצב – בצלאל 3 ו-5</h1><p class="sub">${esc(ME.desc)}</p><div class="act"><button class="pri big" data-ai="1">✨ משימה מהירה (AI)</button><button class="or big" data-add="3|דירות">＋ משימה חדשה</button></div>` + kpis(L);
  if (!L.length) h += `<div class="note">אין עדיין משימות. <button id="seed" class="or" style="margin-inline-start:8px">טען נתוני פתיחה</button></div>`;
  const bl = L.filter(t => t.status === "חסם").sort((a, b) => (a.blockedAt || "").localeCompare(b.blockedAt || ""));
  if (bl.length) h += `<h2>⛔ חסמים – לטיפול אמיל היום</h2>` + bl.map(card).join("");
  h += `<h2>אזורים</h2><div class="board">` + BLDS.map(b => `<div class="bld"><h3>בצלאל ${b}</h3>${aptRow(b)}${[...new Set([...zonesOf(b), ...L.filter(t => t.bld === b).map(t => t.zone)])].map(z => { const zt = L.filter(t => t.key === K(b, z)); const o = zt.filter(isOpen).length, k = zt.filter(t => t.status === "חסם").length; const x = z === 'ספקים ולו"ז' || z === "טופס 4";
    return `<div class="zone ${x ? "x" : ""}" data-zone="${esc(K(b, z))}"><div><b>${esc(z)}</b><div class="who">${esc(ownerFor(b, z))}${zonePct(L, K(b, z)) !== null ? ` · <span class="pct">${zonePct(L, K(b, z))}% הושלם</span>` : ""}</div></div><div class="n">${o}</div><div class="b">${k ? k + " חסמים" : ""}</div><button class="addz" data-add="${esc(K(b, z))}" aria-label="משימה חדשה ב${esc(z)}">＋</button></div>`; }).join("")}</div>`).join("") + `</div>`;
  h += teamBox();
  if (F.zone) { const [b, z] = F.zone.split("|"); h += `<h2 id="zl">בצלאל ${b} · ${esc(z)}${F.sub ? " · " + esc(subLabel(z, F.sub)) : ""}</h2><div class="act" style="margin:0 0 10px"><button class="or" data-add="${esc(F.zone)}">＋ משימה</button><button data-closezone>סגור</button></div>` + zoneBody(L, F.zone); }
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
  h += `<div class="act" style="margin:0 0 12px">${F.view ? "" : `<button class="pri big" data-ai="1">✨ משימה מהירה (AI)</button><button class="or big" data-add="${esc(F.zone)}">＋ משימה חדשה ב${esc(F.sub ? subLabel(zz, F.sub) : zz || "")}</button>`}</div>` + zoneBody(L, F.zone);
  $("#main").innerHTML = h;
}
function vList(title, L, emptyMsg) { $("#main").innerHTML = `<h1>${title}</h1><div class="act" style="margin:4px 0 14px"><button data-panelclose>חזרה</button></div>` + (L.sort((a, b) => rank(a) - rank(b)).map(card).join("") || `<div class="empty">${emptyMsg}</div>`); }
function card(t) {
  const si = ST.indexOf(t.status), ed = canEdit(t), mgr = isMgr(); const late = t.due && isOpen(t) && t.due < today();
  return `<div class="task ${t.status === "חסם" ? "blk" : ""} ${t.status === "הושלם" ? "done" : ""}"><div class="head"><div><div class="t">${t.focus ? '<span class="star">📌 </span>' : ""}${esc(t.title)}</div>
  <div class="meta">בצלאל ${esc(t.bld)} · ${esc(t.zone)}${t.sub ? " · <b>" + esc(subLabel(t.zone, t.sub)) + "</b>" : ""}${t.trade ? ` · <span class="trd">${esc(t.trade)}</span>` : ""} · ${esc(nameOf(t.owner))} · עדיפות ${esc(t.priority)}${t.due ? ` · <span style="${late ? "color:var(--red);font-weight:800" : ""}">יעד ${dmy(t.due)}</span>` : ""}${t.status === "חסם" && t.blockedAt ? ` · חסם מ-${dmy(t.blockedAt)}` : ""}</div>${t.notes ? `<div class="meta">${esc(t.notes)}</div>` : ""}</div><span class="st s${si}">${esc(t.status)}</span></div>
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
  <div class="note">משייכים כאן את האימייל של העובד לתפקיד, ושולחים לו את הקישור. הוא נכנס עם Google או עם קישור למייל – באותו אימייל. אין סיסמאות.</div>
  <div class="row2"><div class="fld"><label>אימייל</label><input id="aE" type="email" dir="ltr" placeholder="roi@example.com"></div><div class="fld"><label>תפקיד</label><select id="aP">${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}">${esc(p.name)} – ${esc(p.title)}</option>`).join("")}</select></div></div>
  <div class="act"><button class="pri" id="aAdd">שייך / עדכן</button></div>
  <h2>קישור ל"סטטוס דירות"</h2><div class="note">בוחרים לכל בניין את הפרויקט שלו באפליקציית סטטוס דירות. אחר כך "סנכרון הרשאות": מנהלים יקבלו ניהול, אחראי הדירות בבניין שלהם יקבלו עריכה, וכל השאר צפייה.</div>
  <div class="row2">${BLDS.map(b => `<div class="fld"><label>בצלאל ${b}</label><select data-link="${b}"><option value="">— לא מקושר —</option>${(MYPROJ || []).map(x => `<option value="${esc(x.id)}" ${LINKS[b] === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}${LINKS[b] && !(MYPROJ || []).some(x => x.id === LINKS[b]) ? `<option value="${esc(LINKS[b])}" selected>${esc(LINKS[b])}</option>` : ""}</select></div>`).join("")}</div>
  ${MYPROJ === null ? '<p class="sub">טוען פרויקטים…</p>' : ""}<div class="act"><button class="or" id="aSync">סנכרון הרשאות</button></div>
  <h2>משויכים (${ROSTER.length})</h2>`;
  h += ROSTER.map(r => `<div class="task"><div class="head"><div><div class="t">${esc(r.name)} <span class="sub">· ${esc(r.title)}</span></div><div class="meta" dir="ltr" style="text-align:right">${esc(r.id)}</div></div><span class="st ${r.role === "mgr" ? "s1" : "s0"}">${r.role === "mgr" ? "מנהל" : "גזרה"}</span></div>${r.id !== USER.email.toLowerCase() ? `<div class="acts"><button data-unassign="${esc(r.id)}" style="color:var(--red)">הסר שיוך</button></div>` : ""}</div>`).join("");
  $("#main").innerHTML = h; if (MYPROJ === null) loadMyProjects();
  $("#aSync").onclick = e => { e.target.disabled = true; syncRoles().finally(() => { e.target.disabled = false; }); };
  $("#aAdd").onclick = async () => { const em = $("#aE").value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(em)) return toast("אימייל לא תקין"); const p = PROFILES[$("#aP").value];
    const pk = $("#aP").value, mate = ROSTER.find(r => r.profile === pk && r.id !== em), old = ROSTER.find(r => r.id === em && r.profile === pk);
    try { await setDoc(doc(db, "gz_roster", em), { ...p, profile: pk, keys: (old || mate || p).keys || p.keys }); toast("שויך"); $("#aE").value = ""; setTimeout(() => syncRoles(true), 1500); } catch (e) { toast("אין הרשאה"); } };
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
const AI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-3-flash", "gemini-3-flash-preview"];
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
function aiPrompt(text) {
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
- notes: פרטים נוספים שנאמרו ולא נכנסו לכותרת. אל תמציא פרטים.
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
async function aiTasks(text) {
  for (const m of (aiModel ? [aiModel] : AI_MODELS)) {
    try { const model = await aiReady(m); const r = await model.generateContent(aiPrompt(text)); const j = JSON.parse(r.response.text()); aiModel = m; return { list: j.tasks || [], ai: true }; }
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
    AIP.map((t, i) => `<div class="task"><div class="head"><div><div class="t">${esc(t.title)}</div><div class="meta">בצלאל ${esc(t.bld)} · <b>${esc(t.zone)}</b>${t.sub ? " · " + esc(subLabel(t.zone, t.sub)) : ""}${t.trade ? " · " + esc(t.trade) : ""} · ${esc(nameOf(t.owner) || "ללא אחראי")} · עדיפות ${esc(t.priority)}${t.due ? " · יעד " + dmy(t.due) : ""}${t.focus ? " · 📌 מוקד" : ""}</div>${t.notes ? `<div class="meta">${esc(t.notes)}</div>` : ""}${t._moved ? '<div class="meta" style="color:var(--red)">הגזרה הוחלפה לגזרה שמותרת לך</div>' : ""}</div><span class="st s${ST.indexOf(t.status)}">${esc(t.status)}</span></div>
    <div class="acts"><button data-aied="${i}">עריכה</button><button data-aidel="${i}" style="color:var(--red)">הסר</button></div></div>`).join("") +
    `<div class="act"><button class="or big" id="aiSave">✓ הוסף ${AIP.length > 1 ? "את כל ה-" + AIP.length : "משימה"}</button></div>`;
  $("#aiSave").onclick = async () => { const L = AIP.map(({ _moved, ...t }) => t); $("#dlg").close(); for (const t of L) await put(t); toast(`נוספו ${L.length} משימות`); };
  $("#aiR").querySelectorAll("[data-aidel]").forEach(b => b.onclick = () => { AIP.splice(+b.dataset.aidel, 1); AIP.length ? aiList(ai) : ($("#aiR").innerHTML = ""); });
  $("#aiR").querySelectorAll("[data-aied]").forEach(b => b.onclick = () => { const { _moved, ...t } = AIP[+b.dataset.aied]; AIP.splice(+b.dataset.aied, 1); $("#dlg").close(); editDlg(t, null, true, () => aiReopen(ai)); });
}
function aiReopen(ai) { if (!AIP.length) return; openDlg(`<h2>✨ משימה מהירה</h2><div id="aiR"></div><div class="act"><button id="aiX">סגור</button></div>`); $("#aiX").onclick = () => $("#dlg").close(); aiList(ai); }
/* ---------- דיאלוגים ---------- */
function openDlg(h) { $("#dlgb").innerHTML = h; $("#dlg").showModal(); }
function editDlg(t, preset, fresh, onDone) {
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
  <div class="act"><button class="pri" id="fSave">שמור</button><button id="fCancel">ביטול</button>${isNew ? "" : `<button id="fDel" style="color:var(--red);margin-inline-start:auto">מחק</button>`}</div>`);
  const fillZ = () => { const b = $("#fB").value; $("#fZ").innerHTML = myKeys.filter(k => k.startsWith(b + "|")).map(k => k.split("|")[1]).map(z => `<option ${t.zone === z ? "selected" : ""}>${esc(z)}</option>`).join(""); fillO(); fillS(); };
  const fillS = () => { const b = $("#fB").value, z = $("#fZ").value, L = subsOf(b, z); $("#fSubW").hidden = !L.length; $("#fSub").innerHTML = `<option value="">— כללי (כל ${esc(z)}) —</option>` + L.map(x => `<option value="${esc(x)}" ${t.sub === x ? "selected" : ""}>${esc(subLabel(z, x))}</option>`).join(""); };
  const fillO = () => { const k = K($("#fB").value, $("#fZ").value); const c = ROSTER.filter(r => r.role === "mgr" || (r.keys || []).includes(k)); const def = c.some(r => r.id === t.owner) ? t.owner : (c.find(r => r.role !== "mgr") || c[0] || {}).id; $("#fO").innerHTML = c.map(r => `<option value="${esc(r.id)}" ${def === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join(""); };
  fillZ(); $("#fB").onchange = fillZ; $("#fZ").onchange = () => { fillO(); fillS(); }; $("#fCancel").onclick = () => { $("#dlg").close(); if (onDone) onDone(); };
  if ($("#fDel")) $("#fDel").onclick = () => { if ($("#fDel").dataset.sure) { $("#dlg").close(); del(t.id); } else { $("#fDel").dataset.sure = 1; $("#fDel").textContent = "לחצו שוב למחיקה"; } };
  $("#fT").onblur = () => { if (!$("#fTr").value) { const c = classify($("#fT").value); if (c) $("#fTr").value = c; } };
  $("#fSave").onclick = () => { const title = $("#fT").value.trim(); if (!title) return $("#fT").focus(); const s = $("#fS").value;
    const n = { ...t, title, bld: $("#fB").value, zone: $("#fZ").value, sub: $("#fSubW").hidden ? "" : $("#fSub").value, trade: $("#fTr").value, owner: $("#fO").value || "", priority: $("#fP").value, status: s, due: $("#fD").value, notes: $("#fN").value.trim() };
    if (s === "הושלם" && t.status !== "הושלם") n.closedAt = today(); if (s !== "הושלם") n.closedAt = ""; if (s === "חסם" && t.status !== "חסם") n.blockedAt = today();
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
  const T = e.target.closest("button,[data-zone],[data-status]"); if (!T) return; const d = T.dataset;
  if (T.id === "logout") return signOut(auth);
  if (T.id === "admin") { F.panel = "admin"; MYPROJ = null; return render(); }
  if (T.id === "zonesBtn") { F.panel = "zones"; return render(); }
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
  if (d.add) return editDlg(null, d.add);
  if (d.edit) return editDlg(tasks.find(t => t.id === d.edit));
  if (d.set) { const [id, s] = d.set.split("|"); const t = { ...tasks.find(x => x.id === id), status: s }; t.closedAt = s === "הושלם" ? today() : ""; return put(t); }
  if (d.block) { put({ ...tasks.find(x => x.id === d.block), status: "חסם", blockedAt: today() }); return toast("⛔ עלה לאמיל"); }
  if (d.focus) { const t = tasks.find(x => x.id === d.focus); return put({ ...t, focus: !t.focus }); }
  if (d.unassign) { if (T.dataset.sure) return deleteDoc(doc(db, "gz_roster", d.unassign)).catch(() => toast("אין הרשאה")); T.dataset.sure = 1; T.textContent = "לחצו שוב לאישור"; }
});
document.addEventListener("change", async e => { const lb = e.target.dataset && e.target.dataset.link;
  const za = e.target.dataset && e.target.dataset.zadd;
  if (za && e.target.value) { try { for (const r of samePerson(e.target.value)) await updateDoc(doc(db, "gz_roster", r.id), { keys: arrayUnion(za) }); toast("האחראי שויך"); syncRoles(true); } catch (x) { toast("אין הרשאה"); } return; }
  if (lb) { try { await setDoc(doc(db, "gz_meta", "main"), { links: { ...LINKS, [lb]: e.target.value } }, { merge: true }); toast("נשמר"); } catch (x) { toast("אין הרשאה"); } return; }
  if (e.target.id === "viewAs") { F.view = e.target.value; F.zone = ""; F.sub = ""; F.panel = ""; render(); } });

/* ---------- הפעלה ---------- */
if (!configured) render();
else {
  if (isSignInWithEmailLink(auth, location.href)) {
    let em = ""; try { em = localStorage.getItem("bstat-em") || ""; } catch (x) {}
    if (!em) em = (prompt("לאישור הכניסה – הקלידו שוב את האימייל:") || "").trim().toLowerCase();
    if (em) signInWithEmailLink(auth, em, location.href).then(() => history.replaceState(null, "", location.pathname)).catch(() => { loginMsg = "הקישור לא תקף או שפג תוקפו – בקשו קישור חדש."; render(); });
  }
  onAuthStateChanged(auth, async u => {
    USER = u; ME = null; tasks = []; if (taskUnsub) taskUnsub(); taskUnsub = null; taskSig = ""; unsub.forEach(x => x()); unsub = []; aptUnsub.forEach(x => x()); aptUnsub = []; PROJ = {}; CELLS = {}; PERR = {}; LINKS = {};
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
