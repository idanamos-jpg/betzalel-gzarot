// הגדרות משותפות לאפליקציית הגזרות ולגשר מ-Notesapp

export const BLDS = ["3", "5"];
export const ZONES = ["דירות", "לובי ראשי", "מרתף -1", "מרתף -2", "פיתוח", 'ספקים ולו"ז', "טופס 4"];
export const ST = ["פתוח", "בטיפול", "חסם", "הושלם"];
export const PRI = ["גבוהה", "רגילה", "נמוכה"];
export const K = (b, z) => b + "|" + z;
export const ALLKEYS = BLDS.flatMap(b => ZONES.map(z => K(b, z)));
export const DEFZ = { "3": ZONES.slice(), "5": ["דירות", "מרתף -1", "מרתף -2", 'ספקים ולו"ז', "טופס 4"] };
export const DEFT = ["אינסטלציה", "חשמל", "צבע", "ריצוף וחיפוי", "איטום", "גבס", "אלומיניום", "מיזוג", "נגרות ודלתות", "מטבחים ושיש", "מסגרות", "מעלית", "כיבוי אש", "פיתוח וגינון", "ניקיון", "ספקים ואספקה", "תיאום ופיקוח"];
export const TKW = [[/אינסטל|צנרת|נזיל|ברז|סניטר|ניקוז|ביוב|אינטרפוץ|כיור|אסל|מקלחו|דוד/, "אינסטלציה"], [/חשמל|תאור|שקע|לוח |מפסק|גוף תאורה|אינטרקום/, "חשמל"],
  [/צב[עו]|שפכטל|טיח/, "צבע"], [/ריצוף|רצף|אריח|חיפוי|פנלים|רובה|אבן/, "ריצוף וחיפוי"], [/איטום|רטיבות|הצפה|ממברנ/, "איטום"], [/גבס|הנמכ|תקרה אקוסט/, "גבס"],
  [/אלומיניום|חלון|ויטרינ|תריס|זיגוג|גריל/, "אלומיניום"], [/מיזוג|מזגן|מעבה|פתחי מיזוג/, "מיזוג"], [/דלת|משקוף|נגר|ארון|ארונות/, "נגרות ודלתות"],
  [/מטבח|שיש/, "מטבחים ושיש"], [/מעקה|מסגר|פרגול|סורג/, "מסגרות"], [/מעלית/, "מעלית"], [/כיבוי|מתז|ספרינקלר|גלאי|עשן/, "כיבוי אש"],
  [/פיתוח|גינון|חצר|שביל|גדר|השקיה/, "פיתוח וגינון"], [/ניקיון|פינוי|מיון|פסולת/, "ניקיון"], [/ספק|אספק|הזמנ|מדיד/, "ספקים ואספקה"], [/מכון התקנים|טופס 4|יועץ|תוכנ|בדיק|פיקוח/, "תיאום ופיקוח"]];
// תבניות תפקיד – המנהל משייך כל אימייל לאחת מהן במסך "משתמשים"
export const PROFILES = {
  idan: { name: "עידן עמוס", title: 'סמנכ"ל ביצוע', desc: "מוקד, החלטות ותמונת מצב", role: "mgr", keys: ALLKEYS },
  emil: { name: "אמיל", title: "מנהל הפרויקט", desc: "משברים מול קבלנים · פתרונות שטח · פתיחת חסמים · קובע את המוקד עם עידן", role: "mgr", keys: ALLKEYS },
  niv: { name: "ניב", title: 'בקרה, לו"ז וספקים · שני האתרים', desc: 'בקרת תהליכים ולו"ז · סטטוס ספקים: מטבחים, ארונות רחצה, סניטריה, אלומיניום, דלתות · בקרת ביצוע', role: "zone", x: true, keys: [K("3", 'ספקים ולו"ז'), K("5", 'ספקים ולו"ז')] },
  uri: { name: "אורי", title: "טופס 4 · שני הבניינים", desc: "בניהול ישיר של אמיל", role: "zone", x: true, keys: [K("3", "טופס 4"), K("5", "טופס 4")] },
  roi: { name: "רועי", title: "בצלאל 3 · הדירות", desc: "ביצוע בשטח מול הקבלנים, דירה אחרי דירה, עד מוכנות לפרוטוקול", role: "zone", keys: [K("3", "דירות")] },
  mimon: { name: "מימון", title: "בצלאל 3 · פיתוח, לובי ומרתף", desc: "פיתוח, לובי ראשי ומרתף – כולל מרתף -1 ומרתף -2", role: "zone", keys: [K("3", "לובי ראשי"), K("3", "מרתף -1"), K("3", "מרתף -2"), K("3", "פיתוח")] },
  osid: { name: "אוסיד", title: "בצלאל 5 · אחראי דירות ומרתפים", desc: "אחראי דירות ומרתפים – כולל מרתף -1 ומרתף -2", role: "zone", keys: [K("5", "דירות"), K("5", "מרתף -1"), K("5", "מרתף -2")] },
  asad: { name: "אסאד", title: "בצלאל 5 · בניהול אוסיד", desc: "עובד יחד עם אוסיד, בניהולו", role: "zone", keys: [K("5", "דירות"), K("5", "מרתף -1"), K("5", "מרתף -2")] }
};
export const SUPER = ["idanamos@gmail.com"];

/* ---------- ייבוא טקסט: ניקוי כותרות וסינון שורות שאינן משימות ---------- */
const HE = "֐-׿";
// מסיר * ו-** (markdown), # של כותרות, תבליטים בתחילת שורה ורווחים כפולים
export function cleanTitle(s) {
  return String(s ?? "").replace(/\*+/g, "").replace(/#+(?!\d)/g, "").replace(/^\s*(?:[-•▪◦·–—]+|\d{1,2}\s*[.)])\s+/, "").replace(/\s+/g, " ").trim();
}
const SEP = /^[\s━─═\-_=*–—•·.|]+$/;
const PREFIX = new RegExp(`^(?:ישיבה|נוכחים|סיכום|אבני דרך|הנחיות|לאימות|אחראים|אחראי|אחראית|תיקנתי|שים לב|הערה|נוהל)(?![${HE}])`);
const BLD = "(?:בצלאל|בניין|בנין)\\s*\\d+";
const DAYHEAD = new RegExp(`^יום\\s+[${HE}'׳"]+(?:\\s+[\\d./]+)?\\s*(?:[-–—|:,]\\s*${BLD})?\\s*:?$`);
const NUMHEAD = new RegExp(`^\\d+\\s*[.)]\\s*${BLD}\\s*(?:[-–—:|]\\s*(.*))?$`);
/**
 * true אם השורה אינה משימה: קו הפרדה, שורה שכולה מודגשת (** או *), כותרת ישיבה/נוכחים/סיכום/אבני דרך/הנחיות/לאימות/אחראים/נוהל,
 * כותרת-משנה שמסתיימת בנקודתיים, כותרת תאריך ("14.12.2026"), הערת AI ("תיקנתי…"),
 * כותרת יום ("יום שישי – בצלאל 5"), כותרת ממוספרת ("1. בצלאל 5 – מערכות"), או שורה ארוכה מ-180 תווים (פסקת הסבר).
 * opts.long=false מבטל את בדיקת האורך (הכתבה קולית ארוכה בלי שורות).
 */
export function isJunkLine(s, opts = {}) {
  const raw = String(s ?? "").trim();
  if (!raw || SEP.test(raw)) return true;
  if (/^\*{1,2}[^*]+\*{1,2}\s*:?$/.test(raw) || /^_[^_]+_$/.test(raw)) return true;
  const c = cleanTitle(raw);
  if (c.length < 3) return true;
  if (PREFIX.test(c) || DAYHEAD.test(c)) return true;
  if (/:\s*$/.test(c)) return true; // כותרת-משנה או שורת פתיחה לרשימה ("מצב הדירות:", "- דירה 14:")
  if (/^\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?:\s*[-–—]\s*(?:בצלאל\s*\d+(?:\s*ו-?\s*\d+)?|.{0,30}))?$/.test(c) && !/[א-ת]{2,}\s+[א-ת]{2,}\s+[א-ת]{2,}/.test(c)) return true; // כותרת תאריך ("14.12.2026", "10.12 – בצלאל 5")
  const m = raw.replace(/[*#]+/g, "").trim().match(NUMHEAD); if (m && (!m[1] || m[1].split(/\s+/).length <= 6) && !/דירה\s*\d/.test(c)) return true;
  if (new RegExp(`^${BLD}\\s*:?$`).test(c)) return true;
  if (opts.long !== false && c.length > 180) return true;
  return false;
}
/** הקשר מכותרת (יום/בניין) – לשיבוץ המשימות שמתחתיה. מחזיר { bld, day } או null */
const DAYW = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי"];
export function headerCtx(s) {
  const c = cleanTitle(s); if (!c || PREFIX.test(c)) return null;
  const b = c.match(/(?:בצלאל|בניין|בנין)\s*(\d+)/), d = c.match(new RegExp(`^יום\\s+(${DAYW.join("|")})(?![${HE}])`));
  if (!b && !d) return null;
  return { bld: b ? b[1] : "", day: d ? DAYW.indexOf(d[1]) : -1 };
}
/** נרמול כותרת להשוואת כפילויות */
export const normTitle = s => cleanTitle(s).replace(/["'׳״`.,;:!?()\[\]{}\-–—]/g, " ").replace(/\s+/g, " ").trim();
/* השוואת כותרות "בערך זהות": מילים אחרי הסרת אותיות שימוש (ו/ה/ב/ל/מ/ש/כ) ומילים כלליות.
   מספרים (דירה, קומה, בניין) חייבים להתאים – "דירה 11" ו"דירה 12" לעולם לא כפולות. */
const STOP = new Set(["את", "עם", "של", "על", "אל", "עד", "גם", "כל", "או", "יש", "אין", "לפני", "אחרי", "בצלאל", "בניין", "בנין", "דירה", "דירות", "קומה", "קומות", "אחראי", "אחראית", "אחראים"]);
const SYN = { "שנייה": "חוזרת", "שניה": "חוזרת", "נוספת": "חוזרת", "סיום": "השלמה", "השלמת": "השלמה", "התקנה": "התקנת", "הרכבת": "התקנת", "מכונה": "מכונת" };
const stem = w => { if (SYN[w]) return SYN[w]; w = w.replace(/^(?:ו|ה|ב|ל|מ|ש|כ)(?=[\u05D0-\u05EA]{2,})/, ""); w = w.replace(/ות$/, "ה"); return SYN[w] || w; };
function titleSig(s) {
  const n = normTitle(s).replace(/(\d)\s*-\s*(\d)/g, "$1-$2");
  const nums = [...new Set((n.match(/\d+(?:-\d+)?/g) || []))].sort().join(",");
  const words = new Set(n.replace(/\d+(?:-\d+)?/g, " ").split(/\s+/).filter(w => w.length > 1 && !STOP.has(w)).map(stem).filter(w => w.length > 1 && !STOP.has(w)));
  return { nums, words };
}
/** האם שתי כותרות הן אותה משימה: זהות אחרי נרמול, או מספרים זהים ומילים דומות (חפיפה של 60% לפחות, או אחת מוכלת בשנייה – 2 מילים ומעלה, והשנייה מוסיפה עד 2 מילים) */
export function sameTitle(a, b) {
  const x = normTitle(a), y = normTitle(b); if (!x || !y) return false; if (x === y) return true;
  const A = titleSig(a), B = titleSig(b); if (A.nums !== B.nums) return false;
  const inter = [...A.words].filter(w => B.words.has(w)).length, uni = new Set([...A.words, ...B.words]).size;
  if (!uni) return false;
  const small = Math.min(A.words.size, B.words.size), large = Math.max(A.words.size, B.words.size);
  return inter / uni >= 0.6 || (small >= 2 && inter === small && large - small <= 2); // מוכלת – רק כשהארוכה מוסיפה עד 2 מילים
}

/* ---------- תמונות: גרסה מלאה (צלע 1280, עד ~250KB) + thumb (צלע 320, עד ~25KB) ---------- */
export const PHOTO_FULL = { side: 1280, max: 250000 }, PHOTO_THUMB = { side: 320, max: 25000 }; // max = אורך ה-dataURL שנשמר במסמך
function encodeJpeg(img, { side, max }) {
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  let s = Math.min(1, side / Math.max(W, H)), out = null;
  for (let k = 0; k < 6; k++) {
    const w = Math.max(1, Math.round(W * s)), h = Math.max(1, Math.round(H * s));
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, w, h);
    let q = 0.8, d = c.toDataURL("image/jpeg", q);
    while (d.length > max && q > 0.45) { q -= 0.08; d = c.toDataURL("image/jpeg", q); }
    out = { data: d, w, h }; if (d.length <= max) break;
    s *= 0.8; // עדיין גדול – מקטינים את המידות
  }
  return out;
}
/** img: HTMLImageElement טעון. מחזיר { data, thumb, w, h } */
export function encodePhoto(img) {
  const full = encodeJpeg(img, PHOTO_FULL), th = encodeJpeg(img, PHOTO_THUMB);
  return { data: full.data, thumb: th.data, w: full.w, h: full.h };
}
