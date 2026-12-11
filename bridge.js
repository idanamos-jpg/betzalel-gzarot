// גשר Notesapp → גזרות בצלאל: מעביר רשומות של פתק כמשימות, משבץ כל אחת בגזרה עם AI ושומר ב-Firestore.
// נטען מתוך Notesapp: const m = await import("../betzalel-gzarot/bridge.js"); await m.sendToZones({...})
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { BLDS, ST, PRI, K, DEFZ, DEFT, TKW, PROFILES, SUPER, cleanTitle, isJunkLine, headerCtx, sameTitle } from "./shared.js?v=16";

const FBV = "12.6.0", SITE_KEY = "6Lds3z8uAAAAAEzfkbJHk4W-IMXm0P__ubcPpCYg";
const AI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3-flash-preview", "gemini-2.5-flash"];
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const pad = n => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const APP_URL = new URL("./", import.meta.url).href;

let app, auth, db, checked = false;
function init() {
  if (app) return;
  app = getApps().find(a => a.name === "[DEFAULT]") || initializeApp(firebaseConfig); // אותה התחברות כמו באפליקציית הגזרות
  auth = getAuth(app); db = getFirestore(app);
}
const currentUser = () => new Promise(res => { const u = onAuthStateChanged(auth, x => { u(); res(x); }); });

/** מתחבר (Google) אם צריך ומחזיר את המשתמש והשיוך שלו */
export async function connect() {
  init();
  let user = await currentUser();
  if (!user) { const pr = new GoogleAuthProvider(); pr.setCustomParameters({ prompt: "select_account" }); user = (await signInWithPopup(auth, pr)).user; }
  const em = user.email.toLowerCase();
  const rs = await getDoc(doc(db, "gz_roster", em));
  let me = rs.exists() ? rs.data() : (SUPER.includes(em) ? { ...PROFILES.idan, profile: "idan" } : null);
  if (!me) { const e = new Error(`האימייל ${em} לא משויך לגזרות. בקשו מעידן לשייך אותו.`); e.code = "not-assigned"; throw e; }
  return { email: em, me };
}

async function loadWorld(me) {
  const meta = (await getDoc(doc(db, "gz_meta", "main"))).data() || {};
  const STRUCT = meta.zones || {}, links = meta.links || {}, trades = (meta.trades && meta.trades.length) ? meta.trades : DEFT;
  const zonesOf = b => (STRUCT[b] && STRUCT[b].length) ? STRUCT[b].map(z => z.n) : DEFZ[b];
  const apts = {};
  for (const b of BLDS) { if (!links[b]) continue; try { const p = (await getDoc(doc(db, "projects", links[b]))).data(); apts[b] = p ? (p.floors || []).flatMap(f => f.apts.map(a => String(a.n))) : []; } catch (e) { apts[b] = []; } }
  const subsOf = (b, z) => z === "דירות" ? (apts[b] || []) : (((STRUCT[b] || []).find(x => x.n === z) || {}).subs || []);
  const keys = me.role === "mgr" ? BLDS.flatMap(b => zonesOf(b).map(z => K(b, z))) : (me.keys || []);
  let roster = [];
  try { roster = (await getDocs(collection(db, "gz_roster"))).docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) {}
  // משימות פתוחות קיימות – לזיהוי כפילויות (מאזין נפרד לכל גזרה, תואם לכללי האבטחה)
  let open = [];
  try {
    const snaps = me.role === "mgr" || me.ctl ? [await getDocs(collection(db, "gz_tasks"))] : await Promise.all(keys.slice(0, 30).map(k => getDocs(query(collection(db, "gz_tasks"), where("key", "==", k)))));
    open = snaps.flatMap(s => s.docs.map(d => ({ id: d.id, ...d.data() }))).filter(t => t.status !== "הושלם");
  } catch (e) { console.warn("dups", e); }
  return { keys, trades, subsOf, roster, open };
}
// זיהוי ימים מדויק מהטקסט: "ב׳-ד׳", "יום ג׳", "שני ורביעי", "כל השבוע"
const DL = ["א", "ב", "ג", "ד", "ה", "ו"], DW = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי"];
export function parseDays(text) {
  const t = String(text || ""), d = [false, false, false, false, false, false]; let hit = false;
  if (/כל השבוע|לאורך (כל )?השבוע/.test(t)) { for (let i = 0; i < 5; i++) d[i] = true; hit = true; }
  const L = "(?:^|[^\u0590-\u05FF])([אבגדהו])['׳]";
  const rng = new RegExp(L + "\\s*[-–]\\s*([אבגדהו])['׳]", "g"); let m;
  while ((m = rng.exec(t))) { const a = DL.indexOf(m[1]), b = DL.indexOf(m[2]); if (a >= 0 && b >= a) { for (let i = a; i <= b; i++) d[i] = true; hit = true; } }
  const one = new RegExp(L, "g"); while ((m = one.exec(t))) { const a = DL.indexOf(m[1]); if (a >= 0) { d[a] = true; hit = true; } }
  DW.forEach((w, i) => { if (new RegExp("(?:יום|ימי|ב|ו)\\s*" + w + "(?![\u0590-\u05FF])").test(t) || new RegExp("(?:^|[\\s,/(])" + w + "(?=\\s*(?:[,/]|ו|$|\\s(?:ו|ב|עד)))").test(t)) { d[i] = true; hit = true; } });
  return hit ? d : null;
}
function classify(t, trades) { t = String(t || ""); for (const [re, n] of TKW) if (re.test(t) && trades.includes(n)) return n; return ""; }

async function aiPlace(items, W, title, week) {
  const [{ initializeAppCheck, ReCaptchaEnterpriseProvider }, AIM] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-app-check.js`), import(`https://www.gstatic.com/firebasejs/${FBV}/firebase-ai.js`)]);
  if (!checked) { try { initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(SITE_KEY), isTokenAutoRefreshEnabled: true }); } catch (e) {} checked = true; }
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = AIM;
  const zones = [...new Set(W.keys.map(k => k.split("|")[1]))], blds = [...new Set(W.keys.map(k => k.split("|")[0]))];
  const one = Schema.object({ properties: {
    i: Schema.integer(), title: Schema.string(), bld: Schema.enumString({ enum: blds }), zone: Schema.enumString({ enum: zones }),
    sub: Schema.string(), trade: Schema.enumString({ enum: ["none", ...W.trades] }), owner: Schema.enumString({ enum: ["none", ...Object.keys(PROFILES)] }),
    priority: Schema.enumString({ enum: PRI }), due: Schema.string(), notes: Schema.string(),
    days: Schema.array({ items: Schema.boolean(), description: "6 ערכים: ימים א׳–ו׳ שבהם מתבצעת העבודה" }) }, optionalProperties: ["sub", "due", "notes", "days"] });
  const d = new Date();
  const subsTxt = W.keys.map(k => { const [b, z] = k.split("|"); const L = W.subsOf(b, z); return L.length ? `${k}: ${L.join(", ")}` : ""; }).filter(Boolean).join(" ; ");
  const prompt = `אתה עוזר לניהול ביצוע בפרויקט "בצלאל 3 ו-5". קיבלת רשומות מפתק שטח (כל רשומה = משימה אחת, לפעמים עם תמונה). לכל רשומה החזר שיבוץ, עם אותו i.
היום: יום ${DAYS[d.getDay()]} ${today()}. שם הפתק: "${title}" – השתמש בו כרמז למיקום (בניין/קומה/דירה/אזור) כשהרשומה עצמה לא מציינת.
גזרות מותרות: ${W.keys.join(", ")}
תתי-גזרות: ${subsTxt || "אין"} (בדירות – sub הוא מספר הדירה בלבד)
מקצועות: ${W.trades.join(", ")} (אם לא ברור – none)
אנשים: ${Object.entries(PROFILES).map(([k, p]) => `${k}=${p.name}`).join(", ")} (owner רק אם נאמר שם במפורש, אחרת none)
התעלם מכותרות, קווי הפרדה, תאריך הישיבה, נוכחים והערות 'לאימות'. משימה היא פעולה שמישהו צריך לבצע. אם שורה היא כותרת של יום או בניין, השתמש בה רק כהקשר (בניין ותאריך) למשימות שמתחתיה. title בלי כוכביות, # או סימני עיצוב.
כללים: עבודה בתוך דירה → "דירות"; ספקים/אספקה/הזמנות → 'ספקים ולו"ז'; טופס 4/מכון התקנים/כיבוי אש/מעלית → "טופס 4"; לובי → "לובי ראשי"; חניון/מרתף → "מרתף -1" (אלא אם -2); חצר/גינון/פיתוח → "פיתוח".
title: כותרת קצרה וברורה (אם הרשומה ריקה ויש תמונה – "תיעוד מצולם" + מיקום אם ידוע). priority "גבוהה" רק אם נאמר דחוף/קריטי. due רק אם נאמר מועד מפורש (YYYY-MM-DD). אל תמציא פרטים.
${week ? `לו"ז שבועי: השבוע מתחיל ביום א׳ ${week}. days = מערך של 6 ערכים (א׳,ב׳,ג׳,ד׳,ה׳,ו׳) – true בימים שבהם נאמר שהעבודה מתבצעת ("א׳-ב׳", "יום ג׳", "כל השבוע" = א׳–ה׳). אם לא נאמר יום – כל הערכים false. אל תנחש ימים.
` : ""}הרשומות:
${items.map((x, i) => `${i}) ${x.text ? x.text.replace(/\s+/g, " ") : "(ללא טקסט)"}${x.trade ? ` [מקצוע שסומן: ${x.trade}]` : ""}${x.blob ? " [יש תמונה]" : ""}${x.hintBld ? ` [בניין ${x.hintBld}]` : ""}`).join("\n")}`;
  let last;
  for (const m of AI_MODELS) {
    try { const model = getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), { model: m, generationConfig: { responseMimeType: "application/json", responseSchema: Schema.object({ properties: { items: Schema.array({ items: one }) } }), temperature: 0.1 } });
      const r = await model.generateContent(prompt); return JSON.parse(r.response.text()).items || []; } catch (e) { last = e; console.warn("AI", m, e); }
  }
  throw last || new Error("AI");
}
async function shrink(blob, max = 1280) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    let w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, max / Math.max(w, h)); w = Math.round(w * s); h = Math.round(h * s);
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
    let q = 0.72, d = c.toDataURL("image/jpeg", q); while (d.length > 700000 && q > 0.35) { q -= 0.12; d = c.toDataURL("image/jpeg", q); }
    return { data: d, w, h };
  } finally { URL.revokeObjectURL(url); }
}

/**
 * items: [{ text, trade, blob, done }]  – כל פריט הופך למשימה אחת
 * onProgress(text) – עדכון מצב לתצוגה
 * מחזיר [{ i, id, title, bld, zone, sub, trade, owner }]
 *   + out.skipped: [{ text, why }] – שורות שסוננו (כותרות, קווים, "לאימות", כפולות) ולא נשמרו
 */
export async function sendToZones({ title = "", items = [], week = "", onProgress = () => {} }) {
  onProgress("מתחבר…"); const { email, me } = await connect();
  onProgress("טוען גזרות…"); const W = await loadWorld(me);
  if (!W.keys.length) { const e = new Error("לא שויכו לך גזרות."); e.code = "no-zones"; throw e; }
  // סינון שורות זבל לפני ה-AI. כותרת יום/בניין לא נשמרת – רק נותנת הקשר (בניין, יום) למשימות שמתחתיה.
  // פסקה ארוכה (מעל 180) מסוננת רק בטקסט מודבק, לא ברשומות Notesapp
  const skipped = [], multi = items.some(it => it.extra && it.extra.source === "plan-text"); let ctx = { bld: "", day: -1 };
  items = items.map((it, i) => ({ ...it, _i: i })).filter(it => {
    const txt = String(it.text || "");
    if (txt && isJunkLine(txt, { long: multi })) { const h = headerCtx(txt); if (h) ctx = { bld: h.bld || ctx.bld, day: h.day >= 0 ? h.day : ctx.day };
      if (!it.blob) { skipped.push({ i: it._i, text: txt, why: "כותרת/שורת רקע" }); return false; } }
    if (ctx.bld && !it.hintBld && W.keys.some(k => k.startsWith(ctx.bld + "|"))) it.hintBld = ctx.bld;
    if (ctx.day >= 0) it.ctxDay = ctx.day;
    return true;
  });
  onProgress(`משבץ ${items.length} משימות עם בינה מלאכותית…`);
  let placed = [];
  try { placed = await aiPlace(items, W, title, week); } catch (e) { placed = []; }
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i], p = placed.find(x => x.i === i) || {};
    if (it.hintBld && p.bld !== it.hintBld) p.bld = it.hintBld;
    let key = K(p.bld, p.zone); if (!W.keys.includes(key)) key = W.keys.find(k => k.startsWith(p.bld + "|") && k.endsWith("|" + p.zone)) || W.keys.find(k => k.startsWith(p.bld + "|")) || W.keys.find(k => k.endsWith("|" + p.zone)) || W.keys[0];
    const [b, z] = key.split("|"); const subs = W.subsOf(b, z), am = String(it.text || "").match(/דירה\s*(\d+)/), sx = String(p.sub || (am ? am[1] : "")).replace(/^דירה\s*/, "").trim();
    const trade = it.trade || (W.trades.includes(p.trade) ? p.trade : "") || classify(it.text, W.trades);
    const owner = p.owner && p.owner !== "none" ? (W.roster.find(r => r.profile === p.owner) || {}).id : "";
    const zoneOwner = (W.roster.find(r => r.role !== "mgr" && r.profile !== "asad" && (r.keys || []).includes(key)) || {}).id;
    const t = { id: uid("t"), title: (cleanTitle(p.title || it.text) || "תיעוד מצולם").slice(0, 200), bld: b, zone: z, key, sub: subs.includes(sx) ? sx : "", trade,
      owner: owner || zoneOwner || (me.role === "mgr" ? "" : email), priority: PRI.includes(p.priority) ? p.priority : "רגילה", status: it.done ? "הושלם" : "פתוח",
      notes: [p.notes, it.text && p.title && it.text.trim() !== p.title ? "מהשטח: " + it.text.trim() : ""].filter(Boolean).join(" · ").slice(0, 900),
      due: /^\d{4}-\d{2}-\d{2}$/.test(p.due || "") ? p.due : "", focus: false, created: today(), updated: today(), closedAt: it.done ? today() : "", blockedAt: "",
      createdBy: email, updatedBy: email, at: Date.now() + i, photos: [], source: "notesapp", noteTitle: title, ...(it.extra || {}) };
    if (week) { const pd = parseDays(it.text); let dd = pd || (Array.isArray(p.days) ? [0, 1, 2, 3, 4, 5].map(k => !!p.days[k]) : []);
      if (!dd.some(Boolean) && it.ctxDay >= 0) dd = [0, 1, 2, 3, 4, 5].map(k => k === it.ctxDay);
      if (dd.some(Boolean)) { t.week = week; t.days = dd; } }
    // כפילות מול משימה פתוחה באותו בניין וגזרה, או מול משימה קודמת באותו ייבוא – לא נשמרת (בלי תמונה)
    const dup = !it.blob && W.open.find(o => o.key === key && (!t.sub || !o.sub || o.sub === t.sub) && sameTitle(o.title, t.title));
    if (dup) { skipped.push({ i: it._i, text: t.title, why: "כפולה: " + dup.title }); continue; }
    onProgress(`שומר ${i + 1}/${items.length}…`);
    if (it.blob) { try { const im = await shrink(it.blob); const pid = uid("p"); await setDoc(doc(db, "gz_photos", pid), { task: t.id, key, data: im.data, w: im.w, h: im.h, at: Date.now(), by: email }); t.photos.push(pid); } catch (e) { console.warn("photo", e); } }
    await setDoc(doc(db, "gz_tasks", t.id), t); // תמיד מסמך חדש (מזהה חדש) – הגשר לא מעדכן משימות קיימות, לכן אין דריסה
    W.open.push(t); out.push({ i: it._i, id: t.id, title: t.title, bld: b, zone: z, sub: t.sub, trade: t.trade, owner: t.owner, ai: !!placed.length });
  }
  out.skipped = skipped;
  return out;
}
