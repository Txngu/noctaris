/**
 * Label layout for website QR codes (owner, 2 Jan 2027) – one layout used for the preview, printing and the PDF,
 * so what you see is what comes out. Sizes in millimetres.
 *
 * The DYMO LabelWriter 400 Turbo prints at 300 dpi. Each QR module is snapped to whole printer dots so the squares
 * stay sharp, and the standard 4-module quiet zone is kept around the code. The code is never stretched or cropped.
 */
import type { QR } from "../shared/qr.mjs";

export type LabelSize = { template: "small" | "large" | "custom" | "a4"; w_mm: number; h_mm: number };
export const TEMPLATES: Record<"small" | "large", { w_mm: number; h_mm: number; name: string }> = {
  small: { w_mm: 28, h_mm: 12, name: "Small label ≈ 28 × 12 mm" },
  large: { w_mm: 89, h_mm: 28, name: "Large label 89 × 28 mm" },
};
export const A4 = { w_mm: 210, h_mm: 297, margin: 10, gap: 3 };
export const DOT_MM = 25.4 / 300; // one printer dot at 300 dpi
export const QUIET = 4;

export type LabelContent = { qr: QR; title: string; lines: string[]; branding: boolean };
export type LabelStyle = { margin_mm: number; text_scale: number; qr_scale: number; align: "left" | "center" };
export const DEFAULT_STYLE: LabelStyle = { margin_mm: 1.5, text_scale: 1, qr_scale: 1, align: "left" };

export type TextItem = { x: number; y: number; size_mm: number; bold: boolean; text: string; anchor: "start" | "middle" };
export type Layout = { w: number; h: number; qr: { x: number; y: number; side: number; mod: number }; texts: TextItem[]; scan: "ok" | "small" | "too_small" };

// Helvetica widths (1/1000 em) for ASCII 32–126 – same font the PDF uses, so text fits the same way everywhere.
const HV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
export function textWidthMm(text: string, size_mm: number, bold: boolean) {
  const t = bold ? HB : HV;
  let w = 0;
  for (const ch of text) { const c = ch.codePointAt(0)!; w += c >= 32 && c <= 126 ? t[c - 32] : 556; }
  return (w / 1000) * size_mm;
}
export function fitText(text: string, size_mm: number, bold: boolean, max: number) {
  if (textWidthMm(text, size_mm, bold) <= max) return text;
  let s = text;
  while (s.length > 1 && textWidthMm(s + "…", size_mm, bold) > max) s = s.slice(0, -1);
  return s.trimEnd() + "…";
}

/** Where the QR code and each text line go on one label. */
export function layoutLabel(w: number, h: number, c: LabelContent, st: LabelStyle = DEFAULT_STYLE, thermal = true): Layout {
  const m = Math.max(0, st.margin_mm);
  const total = c.qr.size + QUIET * 2;
  const hasText = !!(c.title || c.lines.some(Boolean) || c.branding);
  const landscape = w >= h * 1.4;
  let side: number, qx: number, qy: number;
  const texts: TextItem[] = [];
  const snap = (mod: number) => (thermal ? Math.floor(mod / DOT_MM + 1e-9) * DOT_MM : mod);
  if (landscape || !hasText) {
    side = Math.min(h - 2 * m, hasText ? w * 0.55 : w - 2 * m) * Math.min(1, Math.max(0.4, st.qr_scale));
    const mod = snap(side / total);
    side = mod * total;
    qx = hasText ? m : (w - side) / 2;
    qy = (h - side) / 2;
    if (hasText) {
      const tx = qx + side + Math.max(0.8, m * 0.6);
      const maxW = w - m - tx;
      const rows: { text: string; bold: boolean; rel: number }[] = [];
      if (c.title) rows.push({ text: c.title, bold: true, rel: 1 });
      for (const l of c.lines) if (l) rows.push({ text: l, bold: false, rel: 0.72 });
      if (c.branding) rows.push({ text: "NOCTARIS", bold: true, rel: 0.6 });
      const avail = h - 2 * m;
      let unit = Math.min(avail / (rows.reduce((s, r) => s + r.rel, 0) * 1.3 || 1), h * 0.16) * st.text_scale;
      // A long title gets a smaller font first (down to 60 %), only then "…"
      const widest = Math.max(...rows.map((r) => textWidthMm(r.text, r.rel * unit, r.bold)));
      if (widest > maxW) unit = Math.max(unit * 0.6, (unit * maxW) / widest);
      const block = rows.reduce((s, r) => s + r.rel * unit * 1.25, 0);
      let y = (h - block) / 2;
      const center = st.align === "center";
      for (const r of rows) {
        const size = r.rel * unit;
        y += size * 1.25;
        texts.push({ x: center ? tx + maxW / 2 : tx, y: y - size * 0.3, size_mm: size, bold: r.bold, text: fitText(r.text, size, r.bold, maxW), anchor: center ? "middle" : "start" });
      }
    }
  } else {
    // portrait or square: code on top, text below, centred
    const rows: { text: string; bold: boolean; rel: number }[] = [];
    if (c.title) rows.push({ text: c.title, bold: true, rel: 1 });
    for (const l of c.lines) if (l) rows.push({ text: l, bold: false, rel: 0.75 });
    if (c.branding) rows.push({ text: "NOCTARIS", bold: true, rel: 0.6 });
    let unit = Math.min(w, h) * 0.075 * st.text_scale;
    const widest = Math.max(0, ...rows.map((r) => textWidthMm(r.text, r.rel * unit, r.bold)));
    if (widest > w - 2 * m) unit = Math.max(unit * 0.6, (unit * (w - 2 * m)) / widest);
    const block = rows.reduce((s, r) => s + r.rel * unit * 1.25, 0);
    side = Math.min(w - 2 * m, h - 2 * m - block) * Math.min(1, Math.max(0.4, st.qr_scale));
    const mod = snap(side / total);
    side = mod * total;
    qx = (w - side) / 2;
    qy = m + Math.max(0, (h - 2 * m - block - side) / 2);
    let y = qy + side;
    for (const r of rows) {
      const size = r.rel * unit;
      y += size * 1.25;
      texts.push({ x: w / 2, y: y - size * 0.3, size_mm: size, bold: r.bold, text: fitText(r.text, size, r.bold, w - 2 * m), anchor: "middle" });
    }
  }
  const mod = side / total;
  // Phones read ~0.4 mm modules reliably at close range; below 0.3 mm most can't.
  const scan = mod < 0.3 ? "too_small" : mod < 0.42 ? "small" : "ok";
  return { w, h, qr: { x: qx, y: qy, side, mod }, texts, scan };
}

export function labelSvg(L: Layout, path: string, qrModules: number) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const n = qrModules + QUIET * 2;
  const t = L.texts.map((x) => `<text x="${x.x.toFixed(3)}" y="${x.y.toFixed(3)}" font-size="${x.size_mm.toFixed(3)}" font-weight="${x.bold ? 700 : 400}" text-anchor="${x.anchor}" font-family="Helvetica, Arial, sans-serif" fill="#000">${esc(x.text)}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${L.w}mm" height="${L.h}mm" viewBox="0 0 ${L.w} ${L.h}"><rect width="${L.w}" height="${L.h}" fill="#fff"/>`
    + `<svg x="${L.qr.x.toFixed(4)}" y="${L.qr.y.toFixed(4)}" width="${L.qr.side.toFixed(4)}" height="${L.qr.side.toFixed(4)}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`
    + `${t}</svg>`;
}

/** A4 sheet positions for labels of one size (left-to-right, top-to-bottom). */
export function a4Grid(w: number, h: number) {
  const cols = Math.max(1, Math.floor((A4.w_mm - 2 * A4.margin + A4.gap) / (w + A4.gap)));
  const rows = Math.max(1, Math.floor((A4.h_mm - 2 * A4.margin + A4.gap) / (h + A4.gap)));
  const spots: { x: number; y: number }[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) spots.push({ x: A4.margin + c * (w + A4.gap), y: A4.margin + r * (h + A4.gap) });
  return spots;
}
