/**
 * Small, dependency-free reader for .xlsx and .csv files (admin import only).
 * Reads the values Excel saved in the file (formula results included).
 * A file saved by a script (openpyxl …) has formulas without results: those are calculated
 * here with our small formula calculator (src/lib/formula.ts) – nothing is guessed.
 * Uses the browser's own unzip (DecompressionStream) and XML parser.
 */

import { calculate } from "./formula";

export type Cell = string | number | boolean | null;
/** links: hyperlinks by "row,col" (0-based), read from the file – never opened. */
/** unsaved: formula cells without a saved result that could NOT be calculated here (unknown function …). */
/** calculated: formula cells without a saved result that were calculated here. */
export type Sheet = { name: string; rows: Cell[][]; links?: Map<string, string>; unsaved?: number; calculated?: number };

/** Limits against "zip bombs": a small file that unpacks to gigabytes. */
const MAX_UNPACKED_ENTRY = 60 * 1024 * 1024;
const MAX_ENTRIES = 5000;

// ─── ZIP ───────────────────────────────────────────────────────
type Entry = { name: string; method: number; size: number; offset: number };

function zipEntries(buf: ArrayBuffer): Entry[] {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not_xlsx");
  const count = v.getUint16(eocd + 10, true);
  if (count > MAX_ENTRIES) throw new Error("bad_zip");
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: Entry[] = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("bad_zip");
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    // Data starts after the local header, whose name/extra lengths can differ from the central one.
    const lName = v.getUint16(local + 26, true);
    const lExtra = v.getUint16(local + 28, true);
    out.push({ name, method, size, offset: local + 30 + lName + lExtra });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_UNPACKED_ENTRY) { await reader.cancel(); throw new Error("too_big"); } // stop unpacking at once
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function readEntry(buf: ArrayBuffer, e: Entry): Promise<string> {
  if (e.offset + e.size > buf.byteLength) throw new Error("bad_zip");
  const raw = new Uint8Array(buf, e.offset, e.size);
  const bytes = e.method === 0 ? raw : e.method === 8 ? await inflate(raw) : null;
  if (!bytes) throw new Error("unsupported_zip");
  return new TextDecoder().decode(bytes);
}

// ─── XLSX ──────────────────────────────────────────────────────
const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const kids = (el: Element | Document, tag: string) => Array.from(el.getElementsByTagName(tag));

function colIndex(ref: string) {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

/** Sheet names in workbook order. `only` limits which sheets are parsed (null = all). */
export async function readXlsx(file: ArrayBuffer, only?: (name: string) => boolean): Promise<Sheet[]> {
  const entries = zipEntries(file);
  const get = async (name: string) => {
    const e = entries.find((x) => x.name === name);
    return e ? readEntry(file, e) : null;
  };

  const wb = xml((await get("xl/workbook.xml")) ?? "");
  const rels = xml((await get("xl/_rels/workbook.xml.rels")) ?? "<Relationships/>");
  const target = new Map(kids(rels, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]));

  const sst: string[] = [];
  const sstXml = await get("xl/sharedStrings.xml");
  if (sstXml) {
    for (const si of kids(xml(sstXml), "si")) sst.push(kids(si, "t").map((t) => t.textContent ?? "").join(""));
  }

  const sheets: Sheet[] = [];
  const formulas: Map<string, string>[] = [];
  const tables: { name: string; sheet: number; r1: number; c1: number; r2: number; c2: number; headerRows: number; columns: string[] }[] = [];
  const cellRef = (a: string) => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(a); return m ? [Number(m[2]) - 1, colIndex(m[1])] as const : null; };
  for (const s of kids(wb, "sheet")) {
    const name = s.getAttribute("name") ?? "";
    // Other sheets are still read: formulas may need them (e.g. SUMIF over "Einkäufe").
    const rid = s.getAttribute("r:id") ?? s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    let path = target.get(rid) ?? "";
    path = path.startsWith("/") ? path.slice(1) : `xl/${path.replace(/^\.\//, "")}`;
    const text = await get(path);
    if (!text) continue;
    const rows: Cell[][] = [];
    const fm = new Map<string, string>();
    for (const row of kids(xml(text), "row")) {
      const r = Number(row.getAttribute("r")) - 1;
      const cells: Cell[] = [];
      for (const c of kids(row, "c")) {
        const ref = c.getAttribute("r");
        const i = ref ? colIndex(ref) : cells.length;
        const t = c.getAttribute("t");
        const vEl = kids(c, "v")[0];
        const fEl = kids(c, "f")[0];
        // No result saved: <v> missing, or empty (openpyxl writes <v></v>). t="str" + empty = a real "" result.
        if (fEl && (!vEl || (vEl.textContent === "" && t !== "str"))) {
          const text = fEl.textContent ?? "";
          if (text) fm.set(`${r},${i}`, text);
          else fm.set(`${r},${i}`, "\u0000shared"); // shared formula without its text → cannot calculate
        }
        let value: Cell = null;
        if (t === "s") value = vEl ? sst[Number(vEl.textContent)] ?? null : null;
        else if (t === "inlineStr") value = kids(c, "t").map((x) => x.textContent ?? "").join("");
        else if (t === "b") value = vEl ? vEl.textContent === "1" : null;
        else if (t === "e") value = null; // #REF!, #N/A … → treated as empty
        else if (t === "str") value = vEl?.textContent ?? null;
        else if (vEl && vEl.textContent !== "") value = Number(vEl.textContent);
        cells[i] = value;
      }
      // Formatted but empty rows (Excel may report ~1 million) are not kept – only rows with a value.
      if (cells.some((x) => x != null && x !== "") || fm.size) rows[r] = Array.from(cells, (x) => (x === undefined ? null : x));
    }
    // Hyperlinks (e.g. Cardmarket links): <hyperlink ref="H2" r:id="rId3"/> → target in the sheet's .rels file.
    const links = new Map<string, string>();
    const hl = kids(xml(text), "hyperlink");
    if (hl.length) {
      const relPath = path.replace(/([^/]+)$/, "_rels/$1.rels");
      const srels = xml((await get(relPath)) ?? "<Relationships/>");
      const to = new Map(kids(srels, "Relationship").filter((x) => x.getAttribute("TargetMode") === "External").map((x) => [x.getAttribute("Id"), x.getAttribute("Target") ?? ""]));
      for (const h of hl) {
        const ref = h.getAttribute("ref") ?? "";
        const id = h.getAttribute("r:id") ?? h.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
        const url = id ? to.get(id) : null;
        const m = /^([A-Z]+)(\d+)/.exec(ref);
        if (url && m) links.set(`${Number(m[2]) - 1},${colIndex(m[1])}`, url);
      }
    }
    // Excel tables on this sheet (structured references like tblEnglish[[#This Row],[Card Name]] in the Bulk Master).
    if (fm.size) {
      const relPath = path.replace(/([^/]+)$/, "_rels/$1.rels");
      const srels = xml((await get(relPath)) ?? "<Relationships/>");
      for (const rel of kids(srels, "Relationship").filter((x) => /\/table$/.test(x.getAttribute("Type") ?? ""))) {
        const tgt = rel.getAttribute("Target") ?? "";
        const tPath = tgt.startsWith("/") ? tgt.slice(1) : `xl/${tgt.replace(/^(\.\.\/)+/, "")}`;
        const tx = await get(tPath);
        if (!tx) continue;
        const t = xml(tx).documentElement;
        const [a, b] = (t.getAttribute("ref") ?? "").split(":");
        const p1 = cellRef(a ?? ""), p2 = cellRef(b ?? a ?? "");
        if (!p1 || !p2) continue;
        tables.push({
          name: t.getAttribute("displayName") ?? t.getAttribute("name") ?? "", sheet: sheets.length,
          r1: p1[0], c1: p1[1], r2: p2[0], c2: p2[1], headerRows: Number(t.getAttribute("headerRowCount") ?? "1"),
          columns: kids(t, "tableColumn").map((c) => c.getAttribute("name") ?? ""),
        });
      }
    }
    sheets.push({ name, rows: Array.from(rows, (x) => x ?? []), links, unsaved: 0 });
    formulas.push(fm);
  }
  if (formulas.some((f) => f.size)) {
    const defined = new Map<string, string>();
    for (const d of kids(wb, "definedName")) {
      const n = d.getAttribute("name") ?? "";
      if (!n || n.startsWith("_xlnm") || d.hasAttribute("localSheetId")) continue;
      defined.set(n.toLowerCase(), d.textContent ?? "");
    }
    const res = calculate({ names: sheets.map((x) => x.name), rows: sheets.map((x) => x.rows), formulas, defined, tables });
    sheets.forEach((sh, k) => { sh.unsaved = res.bySheet[k]; sh.calculated = formulas[k].size - res.bySheet[k]; });
    // drop rows that only had empty formulas
    for (const sh of sheets) for (let r = 0; r < sh.rows.length; r++) if (!sh.rows[r].some((x) => x != null && x !== "")) sh.rows[r] = [];
  }
  return only ? sheets.filter((x) => only(x.name)) : sheets;
}

/** Sheet names only (fast – used to show the list before parsing big sheets). */
export async function xlsxSheetNames(file: ArrayBuffer): Promise<string[]> {
  const entries = zipEntries(file);
  const e = entries.find((x) => x.name === "xl/workbook.xml");
  if (!e) throw new Error("not_xlsx");
  return kids(xml(await readEntry(file, e)), "sheet").map((s) => s.getAttribute("name") ?? "");
}

// ─── CSV ───────────────────────────────────────────────────────
/** CSV/TSV with quotes; separator detected from the first line (; , or tab). */
export function readCsv(text: string, name = "CSV", opts: { keepText?: boolean } = {}): Sheet {
  const clean = text.replace(/^﻿/, "");
  const first = clean.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let cur = "";
  let q = false;
  const push = () => {
    const v = cur.trim();
    // keepText: values stay exactly as written ("001", "12,50") – needed for collector numbers.
    const num = !opts.keepText && /^-?\d+([.,]\d+)?$/.test(v) ? Number(v.replace(",", ".")) : null;
    row.push(v === "" ? null : num ?? v);
    cur = "";
  };
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (q) {
      if (ch === '"' && clean[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) push();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      push();
      rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== "" || row.length) { push(); rows.push(row); }
  return { name, rows };
}
