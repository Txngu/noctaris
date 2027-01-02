/**
 * Safe "rich text" for admin-written page texts (Sell & Trade instructions, FAQ …) – owner, 2 Jan 2027.
 * A small Markdown subset is turned into plain data, then into React elements (components/ui/RichText.tsx).
 * No HTML is ever inserted into the page, so scripts or unsafe tags cannot get in.
 * Links and pictures: only https:// addresses or internal "#/…" / "/…" pages.
 *
 *   # Heading   ## Heading   ### Heading
 *   **bold**    _italic_    [text](https://…)    ![description](https://…picture)
 *   - bullet    1. numbered    > important note
 */
export type Inline =
  | { t: "text"; v: string }
  | { t: "b"; c: Inline[] }
  | { t: "i"; c: Inline[] }
  | { t: "a"; href: string; c: Inline[] };
export type Block =
  | { t: "h"; level: 2 | 3 | 4; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "ul"; items: Inline[][] }
  | { t: "ol"; items: Inline[][]; start: number }
  | { t: "note"; c: Inline[] }
  | { t: "img"; src: string; alt: string };

/** Only https links, or pages of this site. Everything else (javascript:, data:, http:) is dropped. */
export function safeHref(raw: string): string | null {
  const s = raw.trim();
  if (/^#\/[^\s<>"]*$/.test(s)) return s;
  if (/^\/[^/\s<>"][^\s<>"]*$/.test(s) || s === "/") return `#${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || !u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let i = 0;
  let text = "";
  const flush = () => { if (text) { out.push({ t: "text", v: text }); text = ""; } };
  while (i < src.length) {
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^\*\*(.+?)\*\*/))) { flush(); out.push({ t: "b", c: parseInline(m[1]) }); i += m[0].length; continue; }
    if ((m = rest.match(/^_(.+?)_(?![A-Za-z0-9])/)) && (i === 0 || !/[A-Za-z0-9]/.test(src[i - 1]))) { flush(); out.push({ t: "i", c: parseInline(m[1]) }); i += m[0].length; continue; }
    if ((m = rest.match(/^\[([^\]]+)\]\(([^)\s]+)\)/))) {
      flush();
      const href = safeHref(m[2]);
      if (href) out.push({ t: "a", href, c: parseInline(m[1]) });
      else out.push({ t: "text", v: m[1] });
      i += m[0].length;
      continue;
    }
    text += src[i];
    i++;
  }
  flush();
  return out;
}

export function parseRich(src: string): Block[] {
  const lines = String(src ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const endPara = () => { if (para.length) { blocks.push({ t: "p", c: parseInline(para.join(" ")) }); para = []; } };
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k].trim();
    if (!line) { endPara(); continue; }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(#{1,3})\s+(.+)$/))) { endPara(); blocks.push({ t: "h", level: (m[1].length + 1) as 2 | 3 | 4, c: parseInline(m[2]) }); continue; }
    if ((m = line.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/))) {
      endPara();
      const src2 = safeHref(m[2]);
      if (src2 && /^https:/.test(src2)) blocks.push({ t: "img", src: src2, alt: m[1].slice(0, 200) });
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      endPara();
      const items: Inline[][] = [];
      while (k < lines.length && /^[-*]\s+/.test(lines[k].trim())) { items.push(parseInline(lines[k].trim().replace(/^[-*]\s+/, ""))); k++; }
      k--;
      blocks.push({ t: "ul", items });
      continue;
    }
    if ((m = line.match(/^(\d{1,3})[.)]\s+/))) {
      endPara();
      const start = Number(m[1]);
      const items: Inline[][] = [];
      while (k < lines.length && /^\d{1,3}[.)]\s+/.test(lines[k].trim())) { items.push(parseInline(lines[k].trim().replace(/^\d{1,3}[.)]\s+/, ""))); k++; }
      k--;
      blocks.push({ t: "ol", items, start });
      continue;
    }
    if (line.startsWith(">")) {
      endPara();
      const parts: string[] = [];
      while (k < lines.length && lines[k].trim().startsWith(">")) { parts.push(lines[k].trim().replace(/^>\s?/, "")); k++; }
      k--;
      blocks.push({ t: "note", c: parseInline(parts.join(" ")) });
      continue;
    }
    para.push(line);
  }
  endPara();
  return blocks;
}
