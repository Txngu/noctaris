/**
 * Turns saved website QR codes (+ copies) into print pages or a PDF (owner spec §29–33, 2 Jan 2027).
 * Thermal labels: one page per label, grouped by size (a DYMO job can only have one paper size).
 * A4: labels of the same size side by side on sheets with thin cut lines.
 */
import { encodeQR, qrSvgPath, type QR } from "../shared/qr.mjs";
import { layoutLabel, labelSvg, a4Grid, textWidthMm, A4, QUIET, type LabelStyle, type Layout } from "./labels";
import type { PdfOp, PdfPage } from "./pdf";

export type LabelSpec = { w_mm: number; h_mm: number };
export type QrEntry = { id: string; name: string; url: string; title: string; description: string; custom_text: string; ecc: "L" | "M" | "Q" | "H"; branding: boolean; label: LabelSpec & { template?: string } };
export type JobLine = { entry: QrEntry; copies: number };
export type Mode = "thermal" | "a4";

const qrCache = new Map<string, QR>();
export function qrOf(e: Pick<QrEntry, "url" | "ecc">): QR {
  const k = `${e.ecc}|${e.url}`;
  let q = qrCache.get(k);
  if (!q) { q = encodeQR(e.url, e.ecc); qrCache.set(k, q); if (qrCache.size > 200) qrCache.delete(qrCache.keys().next().value as string); }
  return q;
}
export function layoutFor(e: QrEntry, style: LabelStyle, thermal: boolean, size?: LabelSpec): Layout {
  const s = size ?? e.label;
  return layoutLabel(s.w_mm, s.h_mm, { qr: qrOf(e), title: e.title, lines: [e.description, e.custom_text], branding: e.branding }, style, thermal);
}

/** Labels in print order, each copy once. */
export function expand(lines: JobLine[]) {
  const out: QrEntry[] = [];
  for (const l of lines) for (let i = 0; i < Math.max(0, Math.min(500, l.copies)); i++) out.push(l.entry);
  return out;
}
/** Same-size labels together (order kept inside a group). */
export function groupBySize(lines: JobLine[]) {
  const g = new Map<string, { size: LabelSpec; lines: JobLine[] }>();
  for (const l of lines) {
    const k = `${l.entry.label.w_mm}x${l.entry.label.h_mm}`;
    if (!g.has(k)) g.set(k, { size: { w_mm: l.entry.label.w_mm, h_mm: l.entry.label.h_mm }, lines: [] });
    g.get(k)!.lines.push(l);
  }
  return [...g.values()];
}
export function pageCount(lines: JobLine[], mode: Mode) {
  return groupBySize(lines).reduce((s, g) => {
    const n = expand(g.lines).length;
    return s + (mode === "thermal" ? n : Math.ceil(n / a4Grid(g.size.w_mm, g.size.h_mm).length));
  }, 0);
}

function qrOps(L: Layout, q: QR, ox: number, oy: number): PdfOp[] {
  const ops: PdfOp[] = [];
  const m = L.qr.mod;
  for (let y = 0; y < q.size; y++) {
    let x = 0;
    while (x < q.size) {
      if (!q.modules[y][x]) { x++; continue; }
      let w = 1;
      while (x + w < q.size && q.modules[y][x + w]) w++;
      // a hair wider/taller so neighbouring squares never leave a white seam in viewers
      ops.push({ t: "rect", x: ox + L.qr.x + (x + QUIET) * m, y: oy + L.qr.y + (y + QUIET) * m, w: w * m + 0.002, h: m + 0.002, gray: 0 });
      x += w;
    }
  }
  return ops;
}
function textOps(L: Layout, ox: number, oy: number): PdfOp[] {
  return L.texts.map((t) => ({ t: "text", x: ox + t.x, y: oy + t.y, size_mm: t.size_mm, bold: t.bold, text: t.text, anchor: t.anchor, width_mm: textWidthMm(t.text, t.size_mm, t.bold) }));
}

export function pdfPages(lines: JobLine[], mode: Mode, style: LabelStyle): PdfPage[] {
  const pages: PdfPage[] = [];
  for (const g of groupBySize(lines)) {
    const labels = expand(g.lines);
    if (mode === "thermal") {
      for (const e of labels) {
        const L = layoutFor(e, style, true, g.size);
        pages.push({ w_mm: g.size.w_mm, h_mm: g.size.h_mm, ops: [...qrOps(L, qrOf(e), 0, 0), ...textOps(L, 0, 0)] });
      }
    } else {
      const spots = a4Grid(g.size.w_mm, g.size.h_mm);
      for (let i = 0; i < labels.length; i += spots.length) {
        const ops: PdfOp[] = [];
        labels.slice(i, i + spots.length).forEach((e, k) => {
          const s = spots[k];
          const L = layoutFor(e, style, false, g.size);
          ops.push({ t: "rect", x: s.x, y: s.y, w: g.size.w_mm, h: g.size.h_mm, stroke: true, gray: 0.8, line: 0.1 }, ...qrOps(L, qrOf(e), s.x, s.y), ...textOps(L, s.x, s.y));
        });
        pages.push({ w_mm: A4.w_mm, h_mm: A4.h_mm, ops });
      }
    }
  }
  return pages;
}

/** Printable HTML for one group (thermal) or all groups on A4. Printed from a hidden frame. */
export function printHtml(lines: JobLine[], mode: Mode, style: LabelStyle): string {
  const svgFor = (e: QrEntry, size: LabelSpec, thermal: boolean) => { const q = qrOf(e); return labelSvg(layoutFor(e, style, thermal, size), qrSvgPath(q, QUIET), q.size); };
  let body = "";
  let css = "";
  const groups = groupBySize(lines);
  if (mode === "thermal") {
    const g = groups[0];
    if (!g) return "";
    css = `@page { size: ${g.size.w_mm}mm ${g.size.h_mm}mm; margin: 0 } .l { width: ${g.size.w_mm}mm; height: ${g.size.h_mm}mm; page-break-after: always; break-after: page; overflow: hidden }`;
    body = expand(g.lines).map((e) => `<div class="l">${svgFor(e, g.size, true)}</div>`).join("");
  } else {
    css = "@page { size: A4; margin: 0 } .p { position: relative; width: 210mm; height: 297mm; page-break-after: always; break-after: page; overflow: hidden } .p > div { position: absolute; outline: 0.1mm solid #ccc }";
    for (const g of groups) {
      const spots = a4Grid(g.size.w_mm, g.size.h_mm);
      const labels = expand(g.lines);
      for (let i = 0; i < labels.length; i += spots.length) {
        body += `<div class="p">${labels.slice(i, i + spots.length).map((e, k) => `<div style="left:${spots[k].x}mm;top:${spots[k].y}mm;width:${g.size.w_mm}mm;height:${g.size.h_mm}mm">${svgFor(e, g.size, false)}</div>`).join("")}</div>`;
      }
    }
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Noctaris labels</title><style>html,body{margin:0;padding:0;background:#fff} svg{display:block} ${css} @media print { * { -webkit-print-color-adjust: exact; print-color-adjust: exact } }</style></head><body>${body}</body></html>`;
}
