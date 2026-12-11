// בדיקות לזיהוי כפולות: node --test (מתוך התיקייה tools)
import { test } from "node:test";
import assert from "node:assert/strict";
import { normTitle, findDups, similarTo, aptsOf, pairKey } from "../dups.js";

let n = 0;
const T = (title, o = {}) => ({ id: "t" + (++n), title, bld: "3", zone: "דירות", key: "3|דירות", status: "פתוח", ...o });
const grouped = (a, b, ign) => findDups([a, b], ign).some(g => g.ids.includes(a.id) && g.ids.includes(b.id));

test("normTitle מסיר עיצוב, פיסוק, דירה ו-ה'/ו' בתחילת מילה", () => {
  assert.equal(normTitle("**הגעת קבלן איטום**"), normTitle("הגעת קבלן איטום."));
  assert.equal(normTitle("פגישת סינר דירה 21"), "פגישת סינר");
  assert.equal(normTitle("והגעת אינטרפוצים"), normTitle("הגעת אינטרפוצים"));
  assert.deepEqual([...aptsOf("פירוק אריחים לגז דירות 1-2")], ["1", "2"]);
});

test("הגעת קבלן איטום פעמיים – כפולה", () => {
  const z = { zone: 'ספקים ולו"ז', key: '3|ספקים ולו"ז' };
  assert.ok(grouped(T("הגעת קבלן איטום", z), T("הגעת קבלן איטום", z)));
});

test("פגישת סינר גבס דירה 21 / פגישת סינר דירה 21 – כפולה", () => {
  assert.ok(grouped(T("פגישת סינר גבס דירה 21", { sub: "21" }), T("פגישת סינר דירה 21", { sub: "21" })));
});

test("הגעת מערכי אינטרפוצים / הגעת אינטרפוצים – כפולה", () => {
  const z = { zone: 'ספקים ולו"ז', key: '3|ספקים ולו"ז' };
  assert.ok(grouped(T("הגעת מערכי אינטרפוצים", z), T("הגעת אינטרפוצים", z)));
});

test("איטום מרפסת דירה 18 / איטום מרפסות דירה 19 – לא כפולה", () => {
  assert.ok(!grouped(T("איטום מרפסת דירה 18", { sub: "18" }), T("איטום מרפסות דירה 19", { sub: "19" })));
});

test("קבלנים שונים – לא כפולה", () => {
  assert.ok(!grouped(T("הגעת קבלן איטום"), T("הגעת קבלן גבס")));
});

test("בניינים שונים – לא כפולה", () => {
  assert.ok(!grouped(T("הגעת קבלן איטום"), T("הגעת קבלן איטום", { bld: "5", key: "5|דירות" })));
});

test("כותרות שמזכירות בניינים שונים (בצלאל 3 / בצלאל 5) – לא כפולה", () => {
  const z = { zone: "טופס 4", key: "3|טופס 4" };
  assert.ok(!grouped(T("ביקורת מתזים שנייה בצלאל 3", z), T("ביקורת מתזים שנייה בצלאל 5", z)));
});

test("יעדים רחוקים (יותר מ-14 יום) – לא כפולה", () => {
  assert.ok(!grouped(T("ביקורת מתזים", { due: "2026-12-01" }), T("ביקורת מתזים", { due: "2027-01-20" })));
});

test("זוג שסומן 'לא כפולות' מדולג, ומשימה שמוזגה (dupOf) לא נספרת", () => {
  const a = T("הגעת קבלן איטום"), b = T("הגעת קבלן איטום");
  assert.ok(!grouped(a, b, { [pairKey(a.id, b.id)]: true }));
  assert.equal(findDups([a, { ...b, dupOf: a.id }]).length, 0);
});

test("שלוש משימות דומות מתאחדות לקבוצה אחת", () => {
  const g = findDups([T("הגעת קבלן איטום"), T("הגעת קבלן איטום"), T("הגעת קבלן איטום למרפסות")]);
  assert.equal(g.length, 1); assert.equal(g[0].ids.length, 3);
});

test("similarTo מוצא משימה קיימת דומה לפני שמירה", () => {
  const pool = [T("הגעת מערכי אינטרפוצים"), T("התקנת מטבחים")];
  const r = similarTo({ title: "הגעת אינטרפוצים", bld: "3", zone: "דירות", key: "3|דירות" }, pool);
  assert.equal(r.length, 1); assert.equal(r[0].t.title, "הגעת מערכי אינטרפוצים");
});
