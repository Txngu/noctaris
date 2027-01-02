/**
 * Tiny PDF writer for label sheets (owner, 2 Jan 2027) – no library, free. Vector QR squares (always sharp, never
 * distorted) and Helvetica text. Coordinates in millimetres from the top-left, like the label layout.
 */
export type PdfPage = { w_mm: number; h_mm: number; ops: PdfOp[] };
export type PdfOp =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill?: boolean; stroke?: boolean; gray?: number; line?: number }
  | { t: "text"; x: number; y: number; size_mm: number; bold: boolean; text: string; anchor: "start" | "middle"; width_mm: number };

const PT = 72 / 25.4;
const n = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** WinAnsi bytes for the standard fonts; characters that don't exist there become "?". */
function winAnsi(s: string): number[] {
  const map: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99, "œ": 0x9c, "Œ": 0x8c, "š": 0x9a, "Š": 0x8a, "ž": 0x9e, "Ž": 0x8e, "Ÿ": 0x9f };
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c >= 32 && c <= 126) out.push(c);
    else if (map[ch]) out.push(map[ch]);
    else if (c >= 0xa0 && c <= 0xff) out.push(c);
    else out.push(0x3f);
  }
  return out;
}
function pdfString(s: string) {
  return "(" + winAnsi(s).map((b) => (b === 0x28 || b === 0x29 || b === 0x5c ? "\\" + String.fromCharCode(b) : b < 32 || b > 126 ? "\\" + b.toString(8).padStart(3, "0") : String.fromCharCode(b))).join("") + ")";
}

export function makePdf(pages: PdfPage[], title = "Noctaris labels"): Uint8Array {
  const objs: string[] = [];
  const add = (s: string) => { objs.push(s); return objs.length; };
  const catalog = add("");
  const pagesObj = add("");
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids: number[] = [];
  for (const p of pages) {
    const H = p.h_mm * PT;
    let c = "";
    let fillGray = -1;
    for (const o of p.ops) {
      if (o.t === "rect") {
        const g = o.gray ?? 0;
        if (o.fill !== false && !o.stroke) { if (g !== fillGray) { c += `${n(g)} g\n`; fillGray = g; } c += `${n(o.x * PT)} ${n(H - (o.y + o.h) * PT)} ${n(o.w * PT)} ${n(o.h * PT)} re f\n`; }
        else c += `${n(g)} G ${n((o.line ?? 0.1) * PT)} w ${n(o.x * PT)} ${n(H - (o.y + o.h) * PT)} ${n(o.w * PT)} ${n(o.h * PT)} re S\n`;
      } else {
        if (fillGray !== 0) { c += "0 g\n"; fillGray = 0; }
        const size = o.size_mm * PT;
        const x = (o.anchor === "middle" ? o.x - o.width_mm / 2 : o.x) * PT;
        c += `BT /${o.bold ? "F2" : "F1"} ${n(size)} Tf ${n(x)} ${n(H - o.y * PT)} Td ${pdfString(o.text)} Tj ET\n`;
      }
    }
    const content = add(`<< /Length ${latin1Length(c)} >>\nstream\n${c}endstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${n(p.w_mm * PT)} ${n(H)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${pdfString(title)} /Producer (Noctaris) >>`);
  let out = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(latin1Length(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = latin1Length(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
function latin1Length(s: string) { return s.length; } // every character we write is one byte (content uses escapes)
