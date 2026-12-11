// זיהוי משימות כפולות – פונקציות טהורות, בלי Firebase. משמש את app.js ואת tools/*.mjs.

const PUNCT = /[*#"'״׳`~()[\]{}<>.,:;!?|\\/+=_–—\-]/g;
const STOP = new Set(["של", "את", "עם", "על", "אל", "גם", "כל", "או", "לפי", "בין", "עד"]);
const APT_RE = /דיר(?:ה|ות)\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?/g;
const BLD_RE = /(?:בצלאל|בניין)\s*(\d{1,2})/g;
const bldsOf = s => new Set([...String(s || "").matchAll(BLD_RE)].map(m => m[1]));

/** מספרי הדירות שמוזכרים בכותרת (כולל טווח "דירות 1-2"). */
export function aptsOf(s) {
  const out = new Set(); let m;
  const t = String(s || ""); APT_RE.lastIndex = 0;
  while ((m = APT_RE.exec(t))) {
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (b >= a && b - a <= 30) for (let i = a; i <= b; i++) out.add(String(i)); else out.add(String(a));
  }
  return out;
}

/** כותרת מנורמלת: בלי עיצוב ופיסוק, בלי "דירה N", בלי ה'/ו' בתחילת מילה. */
export function normTitle(s) {
  return wordsOf(s).join(" ");
}

function wordsOf(s) {
  let t = String(s || "").replace(APT_RE, " ").replace(PUNCT, " ").toLowerCase();
  return t.split(/\s+/).filter(Boolean).map(w => {
    if (w.length > 3 && w[0] === "ו") w = w.slice(1);
    if (w.length > 3 && w[0] === "ה") w = w.slice(1);
    return w;
  }).filter(w => !STOP.has(w));
}

function bigrams(s) {
  const t = s.replace(/\s+/g, " "), out = new Map();
  for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); }
  return out;
}
function dice(a, b) {
  let n = 0, na = 0, nb = 0;
  for (const v of a.values()) na += v;
  for (const v of b.values()) nb += v;
  for (const [g, v] of a) n += Math.min(v, b.get(g) || 0);
  return na + nb ? (2 * n) / (na + nb) : 0;
}

/** מכין לכל משימה את מה שצריך להשוואה (פעם אחת). */
export function prep(t) {
  const words = wordsOf(t.title);
  const apts = aptsOf(t.title);
  if (t.sub && /^\d+$/.test(String(t.sub))) apts.add(String(t.sub));
  const norm = words.join(" ");
  return { t, words: new Set(words), apts, blds: bldsOf(t.title), norm, bg: bigrams(norm) };
}

const DAY = 864e5;
const farDue = (a, b) => a && b && Math.abs(Date.parse(a) - Date.parse(b)) > 14 * DAY;

/** ציון דמיון בין שתי משימות מוכנות (prep). 0 = לא כפולות. */
export function pairScore(A, B) {
  const a = A.t, b = B.t;
  if (a.id && a.id === b.id) return 0;
  if (String(a.bld) !== String(b.bld)) return 0;
  if (!A.norm || !B.norm) return 0;
  if (A.apts.size && B.apts.size && ![...A.apts].some(x => B.apts.has(x))) return 0;
  if (farDue(a.due, b.due)) return 0;
  if (A.blds.size && B.blds.size && ![...A.blds].some(x => B.blds.has(x))) return 0;
  let common = 0; for (const w of A.words) if (B.words.has(w)) common++;
  const uni = A.words.size + B.words.size - common;
  const jac = uni ? common / uni : 0;
  const dc = dice(A.bg, B.bg);
  let s = (jac + dc) / 2;
  const small = A.words.size <= B.words.size ? A.words : B.words;
  const contained = common >= 2 && common === small.size;
  if (contained) s = Math.max(s, 0.75);
  const sameKey = (a.key || a.bld + "|" + a.zone) === (b.key || b.bld + "|" + b.zone);
  if (sameKey) s += 0.05; else s -= 0.1;
  if (A.apts.size && B.apts.size) s += 0.05;
  return Math.max(0, Math.min(1, Math.round(s * 100) / 100));
}

export const THRESHOLD = 0.7;
export const pairKey = (x, y) => [x, y].sort().join("|");

/**
 * מוצא קבוצות של משימות שנראות כפולות.
 * tasks: מערך משימות (id, title, bld, zone, key, sub, due). משימות עם dupOf מדולגות.
 * ignore: אובייקט/Set של מפתחות pairKey שסומנו "לא כפולות".
 * מחזיר [{ ids:[...], score, pairs:[{a,b,score}] }] ממוין מהציון הגבוה.
 */
export function findDups(tasks, ignore = {}) {
  const ign = ignore instanceof Set ? ignore : new Set(Object.keys(ignore || {}));
  const P = tasks.filter(t => t && t.id && !t.dupOf && String(t.title || "").trim()).map(prep);
  const byB = new Map();
  for (const p of P) { const k = String(p.t.bld); if (!byB.has(k)) byB.set(k, []); byB.get(k).push(p); }
  const parent = new Map(), find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const pairs = [];
  for (const L of byB.values()) for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const s = pairScore(L[i], L[j]); if (s < THRESHOLD) continue;
    const a = L[i].t.id, b = L[j].t.id; if (ign.has(pairKey(a, b))) continue;
    pairs.push({ a, b, score: s });
  }
  for (const { a, b } of pairs) { if (!parent.has(a)) parent.set(a, a); if (!parent.has(b)) parent.set(b, b); parent.set(find(a), find(b)); }
  const groups = new Map();
  for (const p of pairs) { const r = find(p.a); if (!groups.has(r)) groups.set(r, { ids: new Set(), score: 0, pairs: [] }); const g = groups.get(r); g.ids.add(p.a); g.ids.add(p.b); g.pairs.push(p); g.score = Math.max(g.score, p.score); }
  return [...groups.values()].map(g => ({ ids: [...g.ids], score: g.score, pairs: g.pairs })).sort((x, y) => y.score - x.score || y.ids.length - x.ids.length);
}

/** המשימות הקיימות שדומות למשימה חדשה (לפני שמירה). מחזיר [{ t, score }] מהדומה ביותר. */
export function similarTo(task, pool, max = 2) {
  const A = prep(task); const out = [];
  for (const t of pool) { if (!t || t.dupOf || t.id === task.id) continue; const s = pairScore(A, prep(t)); if (s >= THRESHOLD) out.push({ t, score: s }); }
  return out.sort((x, y) => y.score - x.score).slice(0, max);
}
