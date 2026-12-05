// התראת בוקר לאפליקציית הגזרות: לכל משתמש שהפעיל 🔔 – משימות הלו"ז של היום בגזרות שלו. רץ מ-GitHub Actions.
import { Firestore } from '@google-cloud/firestore';
import { GoogleAuth } from 'google-auth-library';
const PROJECT = 'status-dirot', APP_URL = 'https://idanamos-jpg.github.io/betzalel-gzarot/#today', SUPER = ['idanamos@gmail.com'];
const DN = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'];
const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date()).map(x => [x.type, x.value]));
const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
if (process.env.FORCE !== '1' && (+p.hour !== 6 || dow === 6)) { console.log('Not 06:00 on a work day in Israel — skip'); process.exit(0); }
if (dow === 6) process.exit(0);
const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day)); d.setUTCDate(d.getUTCDate() - dow); const ws = d.toISOString().slice(0, 10);
const db = new Firestore({ projectId: PROJECT });
const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
const [tS, rS, kS] = await Promise.all([db.collection('gz_tasks').where('week', '==', ws).get(), db.collection('gz_roster').get(), db.collection('gz_tokens').get()]);
const todayT = tS.docs.map(x => x.data()).filter(t => (t.days || [])[dow] && t.status !== 'הושלם');
const roster = Object.fromEntries(rS.docs.map(x => [x.id, x.data()]));
const token = (await (await auth.getClient()).getAccessToken()).token;
let sent = 0, bad = 0;
for (const doc of kS.docs) {
  const { email, token: fcm } = doc.data(); const m = roster[email] || (SUPER.includes(email) ? { role: 'mgr' } : null); if (!m || !fcm) continue;
  const my = todayT.filter(t => m.role === 'mgr' || m.ctl || (m.keys || []).includes(t.key)); if (!my.length) continue;
  const by = {}; my.forEach(t => { const k = `בצלאל ${t.bld} · ${t.zone}`; by[k] = (by[k] || 0) + 1; });
  const body = Object.entries(by).map(([k, n]) => `${k}: ${n}`).join(' | ') + '\n' + my.slice(0, 3).map(t => '• ' + String(t.title).slice(0, 60)).join('\n') + (my.length > 3 ? `\n…ועוד ${my.length - 3}` : '');
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { token: fcm, webpush: { notification: { title: `יום ${DN[dow]} ${p.day}.${p.month} — ${my.length} משימות בלו"ז`, body, icon: 'https://idanamos-jpg.github.io/betzalel-gzarot/icon-192.png', dir: 'rtl', lang: 'he', tag: 'gz-daily' }, fcmOptions: { link: APP_URL } } } }) });
  if (r.ok) sent++; else { const b = await r.text(); console.log('fail', email, r.status, b.slice(0, 160)); if (r.status === 404 || (r.status === 400 && /registration|INVALID_ARGUMENT/.test(b))) { await doc.ref.delete(); bad++; } }
}
console.log(`week ${ws} day ${dow}: ${todayT.length} tasks today, sent ${sent}, removed ${bad}`);
