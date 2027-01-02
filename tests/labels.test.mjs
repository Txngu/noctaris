// Label layout + PDF writer (src/lib/labels.ts, src/lib/pdf.ts). Printed-and-scanned check was done separately:
// 13 thermal labels + 13 A4 labels rendered at 300 dpi, all read back by OpenCV (2 Jan 2027).
import assert from "node:assert/strict";
import { encodeQR } from "../src/shared/qr.mjs";
import { layoutLabel, a4Grid, DOT_MM, QUIET, fitText, textWidthMm } from "../src/lib/labels.ts";
import { makePdf } from "../src/lib/pdf.ts";
let n = 0; const t = (_, f) => { f(); n++; };
const c = (url, title = "Sell & Trade") => ({ qr: encodeQR(url, "M"), title, lines: ["Scan to open"], branding: true });
const style = { margin_mm: 1.5, text_scale: 1, qr_scale: 1, align: "left" };
t("large label: code inside, square, quiet zone kept", () => {
  const L = layoutLabel(89, 28, c("https://txngu.github.io/noctaris/#/sell-trade"), style, true);
  assert.ok(L.qr.x >= 1.5 - 1e-9 && L.qr.y >= 0 && L.qr.x + L.qr.side <= 89 && L.qr.y + L.qr.side <= 28);
  const q = encodeQR("https://txngu.github.io/noctaris/#/sell-trade", "M");
  assert.ok(Math.abs(L.qr.side - L.qr.mod * (q.size + 2 * QUIET)) < 1e-9, "side = modules × module size");
  assert.ok(Math.abs(L.qr.mod / DOT_MM - Math.round(L.qr.mod / DOT_MM)) < 1e-6, "module = whole printer dots");
  assert.equal(L.scan, "ok");
  for (const x of L.texts) assert.ok(x.x + textWidthMm(x.text, x.size_mm, x.bold) <= 89 - 1.5 + 0.01, `text fits: ${x.text}`);
});
t("small label warns for long addresses", () => {
  assert.equal(layoutLabel(28, 12, c("https://txngu.github.io/noctaris/#/product/pikachu-ex-sv08-238-de-nm-holo"), style).scan, "too_small");
  assert.notEqual(layoutLabel(89, 28, c("https://noctaris.lu/"), style).scan, "too_small");
});
t("square label: code on top, text below", () => {
  const L = layoutLabel(50, 50, c("https://noctaris.lu/"), style, false);
  assert.ok(L.texts.every((x) => x.y > L.qr.y + L.qr.side && x.y <= 50));
});
t("long titles shrink, then end with …", () => {
  assert.equal(fitText("short", 3, true, 50), "short");
  assert.ok(fitText("a very long title that does not fit on a label at all", 3, true, 20).endsWith("…"));
});
t("A4 grid stays on the sheet", () => {
  const g = a4Grid(89, 28);
  assert.equal(g.length, 18);
  for (const s of g) assert.ok(s.x >= 10 && s.x + 89 <= 200.001 && s.y >= 10 && s.y + 28 <= 287.001);
});
t("pdf structure", () => {
  const b = makePdf([{ w_mm: 89, h_mm: 28, ops: [{ t: "rect", x: 1, y: 1, w: 2, h: 2 }, { t: "text", x: 5, y: 5, size_mm: 3, bold: true, text: "Pokémon (Ü) \\ € ✓", anchor: "start", width_mm: 10 }] }]);
  const s = Buffer.from(b).toString("latin1");
  assert.ok(s.startsWith("%PDF-1.4") && s.trimEnd().endsWith("%%EOF"));
  const xref = Number(s.match(/startxref\n(\d+)/)[1]);
  assert.equal(s.slice(xref, xref + 4), "xref", "xref offset correct");
  assert.ok(s.includes("\\(") && s.includes("\\\\") && s.includes("\\351"), "escaped text and WinAnsi é");
});
console.log(`labels: ${n} tests passed`);
