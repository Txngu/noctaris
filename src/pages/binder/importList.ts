// Card-list import for binders (PDF, Excel .xlsx, CSV). Everything runs in the visitor's browser: the file is never
// uploaded or sent anywhere, macros/formulas are never run, links inside the file are never opened.
// Every row needs Card name + Set (name or code) + Collector number; a card is only taken when those three agree.
import type { SupabaseClient } from "@supabase/supabase-js";
import { readCsv, readXlsx, type Cell, type Sheet } from "../../lib/xlsx";
import { type CardInfo, type Currency, type SetRow3, fetchSetCards3, variantsOf, type Variant } from "../../data/binder3";
import { dexIdsFor, fold, makeMatcher, type DexEntry } from "../../data/pokedex";
import { isCardmarketUrl } from "./cardmarket";

export const MAX_FILE_MB = 10;
export const MAX_ROWS = 2000;

// ─── Fields and column headings ─────────────────────────────────────────────
export const FIELDS = ["name", "set", "number", "setnum", "price", "max", "qty", "percent", "lang", "variant", "rarity", "condition", "cm_url", "note", "date", "game"] as const;
export type Field = (typeof FIELDS)[number];
export const REQUIRED: Field[] = ["name", "set", "number"];

/** Recognised headings (EN / DE / FR), compared without accents, case or punctuation. */
const HEADINGS: Record<Field, string[]> = {
  name: ["card name", "name", "card", "karte", "kartenname", "nom", "nom de la carte", "carte", "pokemon"],
  set: ["set", "set name", "set code", "expansion", "erweiterung", "edition", "extension", "serie", "série", "set name or code"],
  setnum: ["set nr", "set no", "set number", "set & number", "set and number", "set und nummer", "set nummer", "set numero", "set et numero", "set n"],
  number: ["card number", "collector number", "number", "no", "nr", "kartennummer", "nummer", "sammlernummer", "numero", "numéro", "numero de carte", "numéro de carte", "#"],
  price: ["price", "my price", "preis", "wert", "wert eur", "value", "valeur", "marktwert", "marktpreis", "cardmarket preis", "cm preis", "prix", "mon prix", "trend", "listed price"],
  max: ["max ek", "max price", "max purchase price", "maximum purchase price", "einkaufspreis", "max einkauf", "ek", "prix d achat maximum", "prix max"],
  qty: ["quantity", "qty", "anzahl", "menge", "stuck", "stück", "quantite", "quantité", "count"],
  percent: ["percentage", "percent", "%", "prozent", "pourcentage"],
  lang: ["language", "lang", "sprache", "langue"],
  variant: ["variant", "version", "foil", "holo", "variante"],
  rarity: ["rarity", "seltenheit", "rarete", "rareté"],
  condition: ["condition", "zustand", "etat", "état"],
  cm_url: ["link", "url", "cardmarket", "cardmarket link", "cardmarket url", "lien"],
  note: ["note", "notes", "notiz", "bemerkung", "kommentar", "remarque", "commentaire"],
  date: ["date", "datum", "price date"],
  game: ["game", "spiel", "jeu", "tcg"],
};
const norm = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9%#]+/g, " ").trim();

export function guessField(heading: string): Field | null {
  const h = norm(heading);
  if (!h) return null;
  for (const f of FIELDS) if (HEADINGS[f].some((x) => norm(x) === h)) return f;
  // looser: heading contains a known word ("Kartenname (DE)", "Price €")
  for (const f of ["setnum", "max", "cm_url", "number", "name", "set", "price", "qty", "percent", "lang", "variant", "rarity", "condition", "note", "date"] as Field[]) {
    if (HEADINGS[f].some((x) => norm(x).length >= 3 && ` ${h} `.includes(` ${norm(x)} `))) return f;
  }
  return null;
}

// ─── Values ─────────────────────────────────────────────────────────────────
/**
 * Money in European or international notation → cents. "12,50 €", "€12.50", "1.250,00 €", "€1,250.00", "1 250", 12.5 (number).
 * "" / null → null; not a valid amount → undefined. Negative amounts are invalid.
 */
/** "____ / ____", "offen", "-", "n/a" … = nothing filled in. */
export const isBlank = (v: unknown) => v == null || /^[\s_/–—.?-]*$|^(offen|open|ouvert|n\/?a|tbd|leer|vide)$/i.test(String(v).trim());
/** "100-180", "80–144 €" → both amounts in cents (a range is never turned into one price). */
export function parseRange(v: unknown): { low: number; high: number } | null {
  const m = /^\s*([^-–—]+?)\s*[-–—]\s*([^-–—]+?)\s*$/.exec(String(v ?? ""));
  if (!m) return null;
  const a = parseAmount(m[1]), b = parseAmount(m[2]);
  return a != null && b != null && a <= b ? { low: a, high: b } : null;
}

export function parseAmount(v: unknown): number | null | undefined {
  if (isBlank(v)) return null;
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 && v <= 1_000_000 ? Math.round(v * 100) : undefined;
  let s = String(v).trim().replace(/\s| /g, "").replace(/€|eur|usd|\$|£|gbp|chf|¥|jpy|fr\.?/gi, "");
  if (!s) return null;
  if (/^-/.test(s)) return undefined;
  const lastComma = s.lastIndexOf(","), lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // the later one is the decimal mark
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    if (/^\d{1,3}(,\d{3})+$/.test(s) && s.split(",").length > 2) s = s.replace(/,/g, ""); // 1,250,000
    else if (/^\d{1,3},\d{3}$/.test(s)) return undefined; // "1,250": 1.25 or 1250? – never guessed
    else s = s.replace(",", ".");
  } else if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\.(?=\d{3}(\.|$))/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return undefined;
  const c = Math.round(Number(s) * 100);
  return c <= 100_000_000 ? c : undefined;
}
export function currencyOf(v: unknown): Currency | null {
  const s = String(v ?? "");
  if (/€|\beur\b/i.test(s)) return "EUR";
  if (/\$|\busd\b/i.test(s)) return "USD";
  if (/£|\bgbp\b/i.test(s)) return "GBP";
  if (/\bchf\b|\bfr\./i.test(s)) return "CHF";
  if (/¥|\bjpy\b/i.test(s)) return "JPY";
  return null;
}
export function parsePercent(v: unknown): number | null | undefined {
  if (isBlank(v)) return null;
  if (typeof v === "number") return Math.abs(v) <= 1 && v !== 0 && !String(v).includes("%") ? Math.round(v * 10000) / 100 : Math.round(v * 100) / 100; // Excel stores 83.33 % as 0.8333
  const s = String(v).trim().replace("%", "").replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d{1,4}(\.\d+)?$/.test(s)) return undefined;
  const n = Math.round(Number(s) * 100) / 100;
  return Math.abs(n) <= 1000 ? n : undefined;
}
export function parseQty(v: unknown): number | null | undefined {
  if (isBlank(v)) return null;
  // "2 / 150" (quantity / price paid) → the quantity
  if (typeof v === "string" && /^\s*\d+\s*\/\s*[_\d.,\s€]*$/.test(v)) v = v.split("/")[0];
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(/x$/i, ""));
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : undefined;
}

/**
 * Collector number → { num, total }. Keeps leading zeros, prefixes and suffixes:
 * "215/203", "001/198", "TG01/TG30", "GG70/GG70", "SV49/SV94", "SWSH020", "OP01-001", "BT1-001", "215 of 203", "215 von 203", "215 sur 203".
 */
export function parseNumber(v: unknown): { num: string; total: string | null } | null {
  let s = typeof v === "number" ? String(v) : String(v ?? "").trim();
  if (!s) return null;
  s = s.replace(/^(no\.?|nr\.?|#|n°)\s*/i, "");
  // Classic Collection rows carry the original set code: "UF 108/115", "BS 58/102" → "108/115"
  s = s.replace(/^[A-Za-z]{1,5}\s+(?=[A-Za-z]{0,6}-?\d{1,4}[a-zA-Z]?\s*\/)/, "");
  const m = /^([A-Za-z]{0,6}-?\d{1,4}[a-zA-Z]?)\s*(?:\/|\bof\b|\bvon\b|\bsur\b|\bde\b)\s*([A-Za-z]{0,6}\d{1,4})$/i.exec(s);
  if (m) return { num: m[1], total: m[2] };
  if (/^[A-Za-z0-9][A-Za-z0-9-]{0,15}$/.test(s)) return { num: s, total: null };
  return null;
}
/** "EVS 215", "CRZ GG69", "Evolving Skies 215/203", "PROMO SWSH180" → set text + collector number (the last word). */
export function splitSetNumber(v: unknown): { set: string; number: string } | null {
  const m = /^(.*\S)\s+(?:#|no\.?\s*|nr\.?\s*)?([A-Za-z]{0,6}-?\d{1,4}[a-zA-Z]?(?:\s*\/\s*[A-Za-z]{0,6}\d{1,4})?)$/i.exec(String(v ?? "").trim());
  return m ? { set: m[1].trim(), number: m[2].replace(/\s+/g, "") } : null;
}

/** Excel sometimes turns "215/203" into a date or "001" into 1 – this is reported, never guessed. */
export const looksDamagedNumber = (v: Cell) => typeof v === "number" && v > 40000 && v < 60000;

// ─── Reading files ──────────────────────────────────────────────────────────
export type Table = { name: string; rows: Cell[][]; links: Map<string, string> };
export type ReadResult = { kind: "pdf" | "xlsx" | "csv"; tables: Table[]; warnings: string[] };

async function signature(f: File) {
  const b = new Uint8Array(await f.slice(0, 8).arrayBuffer());
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf";
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return "zip";
  if (b[0] === 0xd0 && b[1] === 0xcf) return "ole"; // old .xls / .doc – not supported
  return "text";
}

export async function readListFile(f: File): Promise<ReadResult> {
  if (f.size > MAX_FILE_MB * 1024 * 1024) throw new Error("too_big");
  if (f.size < 4) throw new Error("empty");
  const ext = (f.name.split(".").pop() ?? "").toLowerCase();
  const sig = await signature(f);
  if (sig === "pdf" && ext === "pdf") return readPdf(f);
  if (sig === "zip" && (ext === "xlsx" || ext === "xlsm")) {
    const sheets = await readXlsx(await f.arrayBuffer());
    return { kind: "xlsx", tables: sheets.map((s) => ({ name: s.name, rows: s.rows, links: s.links ?? new Map() })), warnings: ext === "xlsm" ? ["macros_ignored"] : [] };
  }
  if (sig === "text" && (ext === "csv" || ext === "txt" || ext === "tsv")) {
    const text = await f.text();
    if (text.includes("\u0000")) throw new Error("bad_type");
    const s: Sheet = readCsv(text, f.name, { keepText: true });
    return { kind: "csv", tables: [{ name: s.name, rows: s.rows, links: new Map() }], warnings: [] };
  }
  if (sig === "ole") throw new Error("old_excel");
  throw new Error("bad_type");
}

/** PDF: text with positions → lines → columns. Link annotations (e.g. Cardmarket) are kept per line. */
async function readPdf(f: File): Promise<ReadResult> {
  const pdfjs = await import("pdfjs-dist");
  // Runs the PDF reader in this page (no extra worker file needed); never evaluates code from the PDF.
  await import("pdfjs-dist/build/pdf.worker.min.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false, enableXfa: false, disableFontFace: true });
  const doc = await task.promise;
  const warnings: string[] = [];
  const rows: Cell[][] = [];
  const links = new Map<string, string>();
  let textItems = 0;
  const pages = Math.min(doc.numPages, 60);
  if (doc.numPages > 60) warnings.push("pdf_pages_cut");
  for (let n = 1; n <= pages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    type It = { str: string; x: number; y: number; w: number };
    const items: It[] = [];
    for (const it of content.items as { str?: string; transform?: number[]; width?: number }[]) {
      if (!it.str || !it.str.trim() || !it.transform) continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0 });
    }
    textItems += items.length;
    const annots = (await page.getAnnotations()) as { subtype?: string; url?: string; rect?: number[] }[];
    const pageLinks = annots.filter((a) => a.subtype === "Link" && a.url && a.rect).map((a) => ({ url: a.url!, y0: Math.min(a.rect![1], a.rect![3]), y1: Math.max(a.rect![1], a.rect![3]) }));
    // group into lines (same baseline ± 2.5 pt), top to bottom
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: It[][] = [];
    for (const it of items) {
      const l = lines.find((x) => Math.abs(x[0].y - it.y) <= 2.5);
      if (l) l.push(it); else lines.push([it]);
    }
    for (const l of lines) {
      l.sort((a, b) => a.x - b.x);
      // a gap of more than ~1.5 characters starts a new cell
      const cells: string[] = [];
      let cur = "", end = -Infinity;
      for (const it of l) {
        const charW = it.w / Math.max(1, it.str.length);
        if (cur && it.x - end > Math.max(6, charW * 1.6)) { cells.push(cur.trim()); cur = ""; }
        cur += (cur && it.x - end > charW * 0.25 ? " " : "") + it.str;
        end = it.x + it.w;
      }
      if (cur.trim()) cells.push(cur.trim());
      const r = rows.length;
      rows.push(cells);
      const y = l[0].y;
      const link = pageLinks.find((k) => y >= k.y0 - 3 && y <= k.y1 + 3);
      if (link) links.set(`${r}`, link.url);
    }
  }
  if (!textItems) warnings.push("pdf_no_text"); // scanned PDF – no text layer; OCR is not available here
  await task.destroy();
  return { kind: "pdf", tables: [{ name: f.name, rows, links }], warnings };
}

// ─── Header row and mapping ─────────────────────────────────────────────────
export type Mapping = (Field | null)[];

/** First row (within the first 30) that looks like a heading row: ≥ 2 recognised headings incl. name or number. */
export function findHeader(rows: Cell[][]): { header: number; mapping: Mapping } {
  for (let r = 0; r < Math.min(30, rows.length); r++) {
    const m = (rows[r] ?? []).map((c) => (typeof c === "string" ? guessField(c) : null));
    const found = m.filter(Boolean) as Field[];
    if (found.length >= 2 && (found.includes("name") || found.includes("number"))) {
      // one column per field: keep the first
      const seen = new Set<Field>();
      return { header: r, mapping: m.map((f) => (f && !seen.has(f) ? (seen.add(f), f) : null)) };
    }
  }
  return { header: -1, mapping: (rows[0] ?? []).map(() => null) };
}

// ─── Rows ───────────────────────────────────────────────────────────────────
export type Status = "exact" | "missing" | "multiple" | "conflict" | "notfound" | "invalid";
export type ImportRow = {
  row: number; // 1-based row in the file
  raw: Record<Field, Cell | undefined>;
  name: string; setText: string; num: { num: string; total: string | null } | null;
  price: number | null; max: number | null; qty: number | null; percent: number | null; currency: Currency | null;
  lang: string; variant: Variant | null; cmUrl: string | null; note: string | null;
  problems: string[]; // keys
  status: Status;
  candidates: CardInfo[];
  pick: CardInfo | null;
  setMatch: SetRow3[];
  include: boolean;
  duplicateOf?: number; // another row (same printing)
  inBinder?: number;    // copies of this printing already in the binder
};

const LANGS: Record<string, string> = { en: "en", english: "en", englisch: "en", anglais: "en", de: "de", deutsch: "de", german: "de", allemand: "de",
  fr: "fr", french: "fr", francais: "fr", franzosisch: "fr", it: "it", italian: "it", italienisch: "it", es: "es", spanish: "es", spanisch: "es",
  pt: "pt", ja: "ja", jp: "ja", japanese: "ja", japanisch: "ja", japonais: "ja", ko: "ko", kr: "ko", korean: "ko", zh: "zh", chinese: "zh" };
const VARIANT_WORDS: [RegExp, Variant][] = [[/reverse|rev\.?\s?holo|\brh\b/i, "reverse"], [/1st|first|1\.\s?edition/i, "firstEdition"], [/holo|foil/i, "holo"], [/normal|non.?holo|regular/i, "normal"]];

/** A one-cell line between the rows, e.g. "S-Tier | EK-Limit 80%": a section title (its % applies to the rows below). */
function sectionOf(cells: Cell[]): { title: string; percent: number | null } | null {
  const filled = cells.filter((c) => c != null && String(c).trim() !== "");
  if (filled.length !== 1 || typeof filled[0] !== "string") return null;
  const title = filled[0].trim();
  if (splitSetNumber(title) && !/%/.test(title)) return null;
  const m = /(\d{1,3}(?:[.,]\d{1,2})?)\s*%/.exec(title);
  return { title: title.slice(0, 80), percent: m ? Number(m[1].replace(",", ".")) : null };
}

export function buildRows(t: Table, header: number, mapping: Mapping, defaultLang: string): ImportRow[] {
  const out: ImportRow[] = [];
  const col = (f: Field) => mapping.indexOf(f);
  // A section title above the heading row counts for the first rows.
  let section: { title: string; percent: number | null } | null = null;
  for (let r = 0; r < header; r++) section = sectionOf(t.rows[r] ?? []) ?? section;
  for (let r = header + 1; r < t.rows.length && out.length < MAX_ROWS; r++) {
    const cells = t.rows[r] ?? [];
    if (!cells.some((c) => c != null && String(c).trim() !== "")) continue; // empty row
    // repeated heading rows (multi-page PDFs)
    if (cells.filter((c) => typeof c === "string" && guessField(c)).length >= 2) continue;
    const sec = sectionOf(cells);
    if (sec) { section = sec; continue; }
    const raw = Object.fromEntries(FIELDS.map((f) => [f, col(f) >= 0 ? cells[col(f)] : undefined])) as Record<Field, Cell | undefined>;
    // One column "Set / Nr." → set + number
    if (col("setnum") >= 0) {
      const sn = splitSetNumber(raw.setnum);
      if (sn) { raw.set ??= sn.set; raw.number ??= sn.number; }
      else if (!isBlank(raw.setnum)) { raw.set ??= raw.setnum; }
    }
    const problems: string[] = [];
    const name = String(raw.name ?? "").trim();
    const setText = String(raw.set ?? "").trim();
    const num = looksDamagedNumber(raw.number ?? null) ? null : parseNumber(raw.number);
    if (!name) problems.push("noName");
    if (!setText) problems.push("noSet");
    if (raw.number == null || String(raw.number).trim() === "") problems.push("noNumber");
    else if (!num) problems.push("badNumber");
    // A range ("100-180") is not one price: it is kept as a note, the price stays empty.
    const priceRange = parseRange(raw.price), maxRange = parseRange(raw.max);
    const price = priceRange ? null : parseAmount(raw.price), max = maxRange ? null : parseAmount(raw.max), qty = parseQty(raw.qty);
    const percent = isBlank(raw.percent) && section?.percent != null ? section.percent : parsePercent(raw.percent);
    if (price === undefined) problems.push("badPrice");
    if (max === undefined) problems.push("badMax");
    if (qty === undefined) problems.push("badQty");
    if (percent === undefined) problems.push("badPercent");
    // A link anywhere in the row (PDF: on the line; Excel: on any cell of the row) or a link column.
    // Other links (e.g. a Google image search) are ignored; only a typed link column must be a Cardmarket link.
    const rowLinks = [t.links.get(`${r}`), ...[...t.links].filter(([k]) => k.startsWith(`${r},`)).map(([, u]) => u)].filter(Boolean) as string[];
    const typed = typeof raw.cm_url === "string" ? raw.cm_url.trim() : "";
    const cmUrl = [typed, ...rowLinks].find((u) => u && isCardmarketUrl(u)) ?? null;
    if (typed && !isCardmarketUrl(typed)) problems.push("badLink");
    const langWord = norm(raw.lang);
    const lang = (langWord && LANGS[langWord]) || defaultLang;
    const vText = String(raw.variant ?? "");
    const variant = vText ? VARIANT_WORDS.find(([re]) => re.test(vText))?.[1] ?? null : null;
    out.push({
      row: r + 1, raw, name, setText, num,
      price: price ?? null, max: max ?? null, qty: qty ?? null, percent: percent ?? null,
      currency: currencyOf(raw.price) ?? currencyOf(raw.max),
      lang, variant, cmUrl,
      note: [
        raw.note != null && String(raw.note).trim() ? String(raw.note).trim() : "",
        section?.title ?? "",
        priceRange ? `${String(raw.price).trim()} €` : "",
        maxRange ? `Max EK ${String(raw.max).trim()} €` : "",
      ].filter(Boolean).join(" · ").slice(0, 300) || null,
      problems, status: problems.some((p) => ["noName", "noSet", "noNumber", "badNumber"].includes(p)) ? "missing" : problems.length ? "invalid" : "notfound",
      candidates: [], pick: null, setMatch: [], include: true,
    });
  }
  return out;
}

// ─── Matching ───────────────────────────────────────────────────────────────
const setKey = (s: string) => fold(s).replace(/\bpokemon\b|\btcg\b|\bset\b/g, " ").replace(/\band\b/g, " ").replace(/\s+/g, " ").trim();

/** Sets a row's set text can mean: exact name (any language we know), our English name or set code. Never a "similar" set. */
// "PROMO" + number prefix → the Black Star promo set of that era (by its database id).
const PROMO_SETS: [RegExp, string][] = [[/^swsh/i, "swshp"], [/^svp?\d/i, "svp"], [/^sm\d/i, "smp"], [/^xy\d/i, "xyp"], [/^bw\d/i, "bwp"], [/^hgss/i, "hgssp"], [/^dp\d/i, "dpp"], [/^mep/i, "mep"]];
const PROMO_WORDS = /^(promo|promos|black ?star( promos?)?|pr|wizards promo)$/i;

/**
 * Sets a row's set text can mean: exact name (any language we know), our English name or set code. Never a "similar" set.
 * A code also covers its sub-sets ("CRZ" → Crown Zenith + Galarian Gallery "CRZ:GG", "BRS" → Trainer Gallery "BRS:TG").
 */
export function resolveSets(text: string, sets: SetRow3[], num?: string): SetRow3[] {
  const k = setKey(text);
  if (!k) return [];
  const code = text.trim().toLowerCase();
  if (PROMO_WORDS.test(text.trim()) && num) {
    const ext = PROMO_SETS.find(([re]) => re.test(num))?.[1];
    return ext ? sets.filter((s) => s.external_id?.toLowerCase() === ext) : [];
  }
  return sets.filter((s) =>
    [s.name, s.name_noctaris ?? "", ...Object.values(s.names ?? {})].some((n) => n && setKey(n) === k)
    || (!!s.code && (s.code.toLowerCase() === code || s.code.toLowerCase().startsWith(code + ":")))
    || (!!s.external_id && s.external_id.toLowerCase() === code));
}

/** Words that describe the look of a printing, not its name ("Pikachu VMAX Rainbow", "Mew Gold", "Charizard Classic"). */
const DECOR = /\b(rainbow|shiny|classic|gold star|gold|full art|alt(ernate)? art|secret|delta species|holo|reverse holo|promo|art rare|special art|textured|sar|sir|ar|ir|ur|sr|hr|chr|csr|ssr|rrr|lv\.? ?\d{1,3})\b|[☆★δ]/gi;
const ALIASES: [RegExp, string][] = [[/^birthday pikachu$/i, "_____'s Pikachu"]];
export const cleanCardName = (s: string) => {
  const t = String(s ?? "").replace(DECOR, " ").replace(/\s+/g, " ").trim();
  return ALIASES.find(([re]) => re.test(t))?.[1] ?? t;
};

/** Does the card's name agree with the name in the file? Any language ("Nachtara VMAX" = "Umbreon VMAX" = "Noctali VMAX"). */
export function nameAgrees(rowNameIn: string, c: CardInfo, dex: DexEntry[] | null, siteLang: string) {
  const rowName = cleanCardName(rowNameIn);
  // The mechanic in the name must agree too: "Umbreon V" is a different card than "Umbreon VMAX".
  const suffix = (s: string) => (/\b(vmax|vstar|v union|gx|ex|v|break|lv x|prime|legend|tag team)\s*$/i.exec(fold(s).trim())?.[1] ?? "").replace(/\s/g, "");
  const names = [c.name, ...Object.values(c.names ?? {})].map(cleanCardName);
  if (!names.some((n) => suffix(n) === suffix(rowName))) return false;
  if (names.some((n) => fold(n) === fold(rowName))) return true;
  const match = makeMatcher(rowName, siteLang, dex);
  if (match(...names)) return true;
  // Same Pokémon (any language) on a card with the same suffix
  const ids = new Set(dexIdsFor(rowName, dex));
  return ids.size > 0 && (c.details?.dex_id ?? []).some((n) => ids.has(n));
}

/**
 * Match all rows: set (exact) → collector number (exact, leading zeros tolerated) → name check → variant/language.
 * The card database is asked once for the whole list.
 */
export async function matchRows(db: SupabaseClient, rows: ImportRow[], sets: SetRow3[], dex: DexEntry[] | null, siteLang: string, catalogue: "en" | "ja") {
  const ask: { row: number; set_ids: number[]; num: string }[] = [];
  for (const r of rows) {
    if (r.status === "missing" || !r.num) continue;
    // Japanese cards → Japanese sets first; everything else → the European/English sets first.
    const all = resolveSets(r.setText, sets, r.num.num);
    const pref = all.filter((s) => (r.lang === "ja") === (s.lang === "ja"));
    r.setMatch = pref.length ? pref : all;
    if (!r.setMatch.length) { r.status = "notfound"; r.problems = [...r.problems, "setUnknown"]; continue; }
    ask.push({ row: r.row, set_ids: r.setMatch.map((s) => s.id), num: r.num.num });
  }
  const found = new Map<number, CardInfo[]>();
  for (let i = 0; i < ask.length; i += 400) {
    const { data, error } = await db.rpc("binder_match_rows", { p: ask.slice(i, i + 400) });
    if (error) throw new Error(/binder_match_rows|schema cache/.test(error.message) ? "needs_update" : error.message);
    for (const c of (data ?? []) as (CardInfo & { row_no: number; card_id: number })[]) {
      const info: CardInfo = { ...c, id: c.card_id };
      if (!found.has(c.row_no)) found.set(c.row_no, []);
      found.get(c.row_no)!.push(info);
    }
  }
  // Sub-sets with their own numbering (e.g. Celebrations "Classic Collection": the file uses the original
  // print number "15/102", the database "CC003"). Only there a card may be found by its name – and only if exactly one card fits.
  const subsetCards = new Map<number, CardInfo[]>();
  const subsetIds = new Set<number>();
  for (const r of rows) for (const s of r.setMatch) if (s.code?.includes(":") && (s.card_count_total ?? s.card_count_official ?? 999) <= 60) subsetIds.add(s.id);
  for (const id of subsetIds) subsetCards.set(id, await fetchSetCards3(db, id).catch(() => []));
  const byName = (r: ImportRow) => {
    const pool = r.setMatch.flatMap((s) => subsetCards.get(s.id) ?? []);
    const hits = pool.filter((c) => nameAgrees(r.name, c, dex, siteLang));
    return hits.length === 1 ? hits[0] : null;
  };
  for (const r of rows) {
    if (r.status === "missing" || !r.setMatch.length) continue;
    const all = found.get(r.row) ?? [];
    const named0 = all.filter((c) => nameAgrees(r.name, c, dex, siteLang));
    if (!named0.length) {
      const alt = byName(r);
      if (alt) {
        r.pick = alt; r.candidates = [alt];
        r.status = r.problems.some((p) => ["badPrice", "badMax", "badQty", "badPercent"].includes(p)) ? "invalid" : "exact";
        continue;
      }
    }
    if (!all.length) { r.status = "notfound"; r.problems = [...r.problems, "numberUnknown"]; continue; }
    const named = named0;
    if (!named.length) { r.status = "conflict"; r.candidates = all; r.problems = [...r.problems, "nameConflict"]; continue; }
    // the total ("/203") must agree when both are known
    const byTotal = r.num?.total ? named.filter((c) => !c.set_total || String(c.set_total) === r.num!.total!.replace(/^[A-Za-z]+/, "").replace(/^0+/, "") || !/^\d+$/.test(r.num!.total!)) : named;
    const list = byTotal.length ? byTotal : named;
    r.candidates = list;
    if (list.length === 1) {
      r.pick = list[0];
      r.status = r.problems.some((p) => ["badPrice", "badMax", "badQty", "badPercent"].includes(p)) ? "invalid" : "exact";
      if (r.variant && !variantsOf(r.pick).includes(r.variant)) r.problems = [...r.problems, "variantUnknown"];
    } else r.status = "multiple";
  }
  void catalogue;
  return rows;
}

/** Same printing twice in the file / already in the binder. */
export function markDuplicates(rows: ImportRow[], binder: { card_id: number; variant: string }[]) {
  const seen = new Map<string, number>();
  for (const r of rows) {
    r.duplicateOf = undefined;
    r.inBinder = undefined;
    if (!r.pick) continue;
    const v = r.variant ?? "normal";
    const k = `${r.pick.id}|${v}|${r.lang}`;
    if (seen.has(k)) r.duplicateOf = seen.get(k);
    else seen.set(k, r.row);
    const n = binder.filter((s) => s.card_id === r.pick!.id && s.variant === v).length;
    if (n) r.inBinder = n;
  }
}

/** CSV report of everything that was not imported (for the user to fix the file). */
export function errorReport(rows: ImportRow[], label: (r: ImportRow) => string) {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Row", "Card name", "Set", "Number", "Status", "Problem"].map(esc).join(";");
  const body = rows.filter((r) => !r.include || r.status !== "exact").map((r) => [r.row, r.name, r.setText, r.num ? `${r.num.num}${r.num.total ? `/${r.num.total}` : ""}` : String(r.raw.number ?? ""), r.status, label(r)].map(esc).join(";"));
  return "﻿" + [head, ...body].join("\r\n");
}
