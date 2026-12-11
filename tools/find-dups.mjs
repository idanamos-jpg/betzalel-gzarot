// מדפיס קבוצות של משימות שנראות כפולות. קריאה בלבד – לא כותב כלום למסד.
// שימוש:
//   node find-dups.mjs                 קורא מ-Firestore (פרויקט status-dirot) עם הרשאות ברירת מחדל של gcloud
//   node find-dups.mjs --all           כולל משימות סגורות
//   node find-dups.mjs --file x.json   קורא מקובץ JSON (מערך משימות) במקום מהמסד
import { readFileSync } from 'node:fs';
import { findDups } from '../dups.js';

const args = process.argv.slice(2), all = args.includes('--all'), fi = args.indexOf('--file');
let tasks, ignore = {};
if (fi >= 0) {
  tasks = JSON.parse(readFileSync(args[fi + 1], 'utf8'));
} else {
  const { Firestore } = await import('@google-cloud/firestore');
  const db = new Firestore({ projectId: 'status-dirot' });
  const [tS, mS] = await Promise.all([db.collection('gz_tasks').get(), db.collection('gz_meta').doc('main').get()]);
  tasks = tS.docs.map(d => ({ ...d.data(), id: d.id }));
  ignore = (mS.exists && mS.data().dupIgnore) || {};
}
const pool = tasks.filter(t => !t.dupOf && (all || t.status !== 'הושלם'));
const groups = findDups(pool, ignore), byId = new Map(tasks.map(t => [t.id, t]));
console.log(`${pool.length} משימות נבדקו, ${groups.length} קבוצות חשודות${all ? ' (כולל סגורות)' : ''}\n`);
groups.forEach((g, i) => {
  console.log(`${i + 1}. דמיון ${Math.round(g.score * 100)}%`);
  for (const id of g.ids) { const t = byId.get(id); console.log(`   - [${id}] ${t.title}  ·  בצלאל ${t.bld} · ${t.zone}${t.sub ? ' · ' + t.sub : ''} · ${t.status}${t.owner ? ' · ' + t.owner : ''}`); }
});
