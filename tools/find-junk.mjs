// קריאה בלבד: מדפיס משימות קיימות ב-gz_tasks שנראות כמו "זבל" מייבוא טקסט
// (עונות על isJunkLine, או שיש בכותרת * / #). אין כאן שום כתיבה, עדכון או מחיקה במסד.
// הרצה: cd tools && npm install && node find-junk.mjs [--json] [--dups]
// --dups: גם זוגות של משימות פתוחות כפולות (כותרת דומה, אותו בניין) – לקריאה בלבד
// הרשאות: Application Default Credentials (gcloud auth application-default login, או חשבון השירות של ה-Action).
import { Firestore } from '@google-cloud/firestore';
import { isJunkLine, cleanTitle, sameTitle } from '../shared.js';

const db = new Firestore({ projectId: 'status-dirot' });
const snap = await db.collection('gz_tasks').get(); // get בלבד
const rows = [];
for (const d of snap.docs) {
  const t = d.data(), title = String(t.title ?? '');
  const why = [];
  if (isJunkLine(title)) why.push(title.length > 180 ? 'ארוכה מ-180' : 'כותרת/קו/שורת רקע');
  if (/[*#]/.test(title)) why.push('מכילה * או #');
  if (/^\s*[-•]\s/.test(title)) why.push('מתחילה בתבליט');
  if (why.length) rows.push({ id: d.id, title, clean: cleanTitle(title), bld: t.bld ?? '', zone: t.zone ?? '', owner: t.owner ?? '', status: t.status ?? '', created: t.created ?? '', why: why.join(' + ') });
}
rows.sort((a, b) => (a.bld + a.zone + a.created).localeCompare(b.bld + b.zone + b.created));
if (process.argv.includes('--json')) { console.log(JSON.stringify(rows, null, 2)); process.exit(0); }
console.log(`נבדקו ${snap.size} משימות · נמצאו ${rows.length} חשודות (לא נמחק ולא שונה דבר)\n`);
console.log(['id', 'כותרת', 'בניין', 'גזרה', 'אחראי', 'סטטוס', 'סיבה'].join('\t'));
for (const r of rows) console.log([r.id, r.title.replace(/\s+/g, ' ').slice(0, 120), r.bld, r.zone, r.owner || '—', r.status, r.why].join('\t'));

if (process.argv.includes('--dups')) {
  const open = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(t => t.status !== 'הושלם' && !rows.some(r => r.id === t.id));
  const pairs = [];
  for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) { const a = open[i], b = open[j];
    if (a.bld === b.bld && (!a.sub || !b.sub || a.sub === b.sub || a.zone !== b.zone) && sameTitle(a.title, b.title)) pairs.push([a, b]); }
  console.log(`\nכפולות אפשריות בין ${open.length} משימות פתוחות: ${pairs.length}`);
  for (const [a, b] of pairs) console.log([a.bld, `${a.id} ${a.title}`, `${b.id} ${b.title}`].join('\t'));
}
