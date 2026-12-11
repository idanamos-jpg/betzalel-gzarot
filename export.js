// ייצוא והדפסה – בלי ספריות חיצוניות (עובד גם בלי רשת, מתוך ה-PWA)
// sheet = { name, title, sub, head:[...], rows:[[...]], widths?:[...], fills?:[[null|"ok"|"wip"|"bad"|"na"|"plan"]], groups?:Set(rowIndex) }

/* ---------- ZIP (STORE, בלי דחיסה) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(files) { // files: [{ name, data: Uint8Array }]
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const u16 = v => [v & 255, (v >> 8) & 255], u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
    const loc = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0)]);
    parts.push(loc, nm, f.data);
    cen.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
    off += loc.length + nm.length + sz;
  }
  const cl = cen.reduce((s, x) => s + x.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cl), ...u32(off), ...u16(0)]);
  return new Blob([...parts, ...cen, end], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

/* ---------- XLSX ---------- */
const X = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
const col = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
const FILLS = { ok: "FFD1FAE5", wip: "FFFEF3C7", bad: "FFFEE2E2", na: "FFE5E7EB", plan: "FFDBEAFE" };
const FIDX = { ok: 4, wip: 5, bad: 6, na: 7, plan: 8 }; // cellXfs index
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font></fonts>
<fills count="${4 + Object.keys(FILLS).length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0E7C86"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>${Object.values(FILLS).map(c => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`).join("")}</fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="${9 + 1}"><xf/>
<xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf fontId="2" applyFont="1"/>
${Object.keys(FILLS).map((k, i) => `<xf fillId="${4 + i}" borderId="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>`).join("\n")}
<xf fontId="0" fillId="3" borderId="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const GROUP_XF = 9;
function sheetXml(s) {
  const n = s.head.length, top = s.title ? 2 : 0; // שורת כותרת + שורה ריקה
  const width = i => (s.widths && s.widths[i]) || Math.min(60, Math.max(8, ...[s.head[i], ...s.rows.slice(0, 300).map(r => r[i])].map(v => String(v ?? "").split("\n").reduce((m, l) => Math.max(m, l.length), 0) + 2)));
  const cell = (r, c, v, st) => { const ref = col(c) + r; if (v === null || v === undefined || v === "") return st ? `<c r="${ref}" s="${st}"/>` : "";
    return typeof v === "number" && isFinite(v) ? `<c r="${ref}" s="${st}"><v>${v}</v></c>` : `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`; };
  let rows = "";
  if (s.title) rows += `<row r="1" ht="22" customHeight="1">${cell(1, 0, s.title + (s.sub ? "  ·  " + s.sub : ""), 3)}</row>`;
  const hr = top + 1;
  rows += `<row r="${hr}" ht="30" customHeight="1">${s.head.map((h, c) => cell(hr, c, h, 1)).join("")}</row>`;
  s.rows.forEach((r, i) => { const rn = hr + 1 + i, g = s.groups && s.groups.has(i);
    rows += `<row r="${rn}">${(g ? [r[0], ...Array(n - 1).fill(null)] : r).map((v, c) => cell(rn, c, v, g ? GROUP_XF : (s.fills && s.fills[i] && s.fills[i][c]) ? FIDX[s.fills[i][c]] : 2)).join("")}</row>`; });
  const last = hr + s.rows.length, merges = s.groups && s.groups.size ? `<mergeCells count="${s.groups.size}">${[...s.groups].map(i => `<mergeCell ref="A${hr + 1 + i}:${col(n - 1)}${hr + 1 + i}"/>`).join("")}</mergeCells>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="${hr}" topLeftCell="A${hr + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${s.head.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${width(i)}" customWidth="1"/>`).join("")}</cols>
<sheetData>${rows}</sheetData>${s.rows.length && !(s.groups && s.groups.size) ? `<autoFilter ref="A${hr}:${col(n - 1)}${last}"/>` : ""}${merges}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${n > 7 ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}
const safeName = (n, used) => { let s = String(n || "גיליון").replace(/[\[\]:*?\/\\]/g, " ").slice(0, 31).trim() || "גיליון", b = s, k = 2; while (used.has(s)) s = b.slice(0, 28) + " " + k++; used.add(s); return s; };
export function xlsx(sheets) {
  const enc = new TextEncoder(), used = new Set(), names = sheets.map(s => safeName(s.name, used));
  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${names.map((n, i) => `<sheet name="${X(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", STYLES],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zip(files.map(([name, s]) => ({ name, data: enc.encode(s) })));
}

/* ---------- מסירת קובץ: שיתוף בטלפון (שמירה ל-Files / וואטסאפ), הורדה במחשב ---------- */
export async function deliver(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  const mobile = matchMedia("(pointer:coarse)").matches || navigator.standalone;
  if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return "shared"; } catch (e) { if (e && e.name === "AbortError") return "cancel"; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); return "downloaded";
}

/* ---------- הדפסה: טבלה נקייה ב-#printArea, השאר מוסתר ב-@media print ---------- */
const H = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])).replace(/\n/g, "<br>");
export function printSheets(sheets, meta = "") {
  let area = document.getElementById("printArea"); if (!area) { area = document.createElement("div"); area.id = "printArea"; area.dir = "rtl"; document.body.appendChild(area); }
  const wide = sheets.some(s => s.head.length > 7);
  let st = document.getElementById("printPage"); if (!st) { st = document.createElement("style"); st.id = "printPage"; document.head.appendChild(st); }
  st.textContent = `@page{size:A4 ${wide ? "landscape" : "portrait"};margin:10mm}`;
  // printCols: אילו עמודות להדפיס (Excel מקבל את כולן). wide: עמודת הטקסט הראשית מקבלת יותר רוחב
  sheets = sheets.map(s => { if (!s.printCols) return s; const k = s.printCols; return { ...s, head: k.map(i => s.head[i]), rows: s.rows.map((r, i) => s.groups && s.groups.has(i) ? r : k.map(c => r[c])), fills: s.fills && s.fills.map(f => f && k.map(c => f[c])), wide: s.wide !== undefined ? k.indexOf(s.wide) : undefined }; });
  area.innerHTML = sheets.map((s, si) => `<section class="pa-s" ${si ? 'style="break-before:page"' : ""}><div class="pa-h"><h1>${H(s.title || s.name)}</h1><div>${H(s.sub || "")}</div><div class="pa-m">${H(meta)}</div></div>
    <table>${s.wide !== undefined && s.wide >= 0 ? `<colgroup>${s.head.map((_, i) => `<col${i === s.wide ? ' style="width:32%"' : ""}>`).join("")}</colgroup>` : ""}<thead><tr>${s.head.map(h => `<th>${H(h)}</th>`).join("")}</tr></thead><tbody>${s.rows.map((r, i) => s.groups && s.groups.has(i) ? `<tr class="pa-g"><td colspan="${s.head.length}">${H(r[0])}</td></tr>` :
      `<tr>${r.map((v, c) => `<td class="${(s.fills && s.fills[i] && s.fills[i][c]) ? "pa-" + s.fills[i][c] : ""}">${H(v)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${s.head.length}">אין נתונים</td></tr>`}</tbody></table>
    <div class="pa-f">${s.rows.filter((_, i) => !(s.groups && s.groups.has(i))).length} שורות</div></section>`).join("");
  document.body.classList.add("printing");
  const done = () => { document.body.classList.remove("printing"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  setTimeout(() => { window.print(); setTimeout(done, 1500); }, 50);
}
