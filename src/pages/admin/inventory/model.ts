import { numberKey } from "../../../shared/cardNumber.mjs";
import { looseSetName, opSetMatches, sameCardNumber } from "../../../data/printing";
/**
 * Excel import – turning sheet rows into products, and matching them against the shop.
 * Pure functions (no React, no database) so they are easy to test.
 */
import type { Cell, Sheet } from "../../../lib/xlsx";
import { aliasSetIds, codeVariants } from "../../../data/cardLink";
import { setIdForPw, setIdsForPwCode, sheetPwId } from "../../../data/setMaster";

// ─── Fields ────────────────────────────────────────────────────
export const FIELDS = [
  "sku", "name", "game", "category", "product_type", "set_code", "set_name", "card_number", "language", "condition",
  "variant", "rarity", "qty", "price", "cost", "image", "description", "location", "notes", "owner", "brand",
  "grader", "grade", "grade_label", "cert", "cardkey",
  "batch", "scan_no", "batch_no", "lockey", "csv_file", "number_full",
] as const;
export type Field = (typeof FIELDS)[number];

export const FIELD_LABEL: Record<Field, string> = {
  sku: "SKU / product ID", name: "Name", game: "TCG", category: "Category", product_type: "Product type",
  set_code: "Set code", set_name: "Set name", card_number: "Card number", language: "Language", condition: "Condition",
  variant: "Variant", rarity: "Rarity", qty: "Quantity / stock", price: "Sale price €", cost: "Purchase price € (internal)",
  image: "Image URL", description: "Description", location: "Storage place (internal)", notes: "Notes (internal)",
  owner: "Owner (internal)", brand: "Brand", grader: "Grading company", grade: "Grade", grade_label: "Grade label",
  cert: "Certificate number", cardkey: "Card key (bulk)",
  batch: "Batch (bulk, internal)", scan_no: "Scan No (bulk, internal)", batch_no: "Batch No (bulk, internal)",
  lockey: "Location key (bulk)", csv_file: "Original CSV file (bulk)", number_full: "Full card number",
};

/** Column names → field. Compared without spaces, punctuation and case. */
const ALIASES: Record<Field, string[]> = {
  sku: ["sku", "artikelnummer", "productid", "produktid", "itemid", "artikelid"],
  name: ["kartenname", "cardname", "produktname", "productname", "name", "titel", "title", "artikel"],
  game: ["tcg", "spiel", "game"],
  category: ["kategorie", "category", "art"],
  product_type: ["produkttyp", "producttype", "typ", "type"],
  set_code: ["setcode", "setkürzel", "setkuerzel"],
  set_name: ["setname", "setnamecode", "set", "edition", "expansion"],
  card_number: ["kartennummer", "cardnumber", "nummer", "number", "nr"],
  language: ["sprache", "language", "lang"],
  condition: ["zustand", "condition"],
  variant: ["variante", "variant", "printing", "finish"],
  rarity: ["rarität", "raritaet", "rarity", "seltenheit"],
  qty: ["bestand", "stock", "lagerbestand", "quantity", "menge", "qty", "anzahl"],
  price: ["vkstk", "vkstk€", "saleprice€vk", "salepricevk", "saleprice", "verkaufspreis", "vk", "preis", "price"],
  cost: ["ekstk", "ekstk€", "einkaufspreis", "purchaseprice", "costprice", "cost", "ek"],
  image: ["imageurl", "bildurl", "image", "bild", "foto", "photo", "imagelink"],
  description: ["beschreibung", "description"],
  location: ["lagerplatz", "location", "storage", "standort", "lagerort"],
  notes: ["notizen", "notes", "notiz", "note", "bemerkung", "bemerkungen"],
  owner: ["eigentümer", "eigentuemer", "owner"],
  brand: ["marke", "brand", "hersteller", "manufacturer"],
  grader: ["gradingcompany", "grader", "gradingfirma"],
  grade: ["grade"],
  grade_label: ["auszeichnung", "gradelabel"],
  cert: ["certnumber", "certificatenumber", "zertifikat", "zertifikatsnummer", "cert"],
  cardkey: ["cardkey"],
  batch: ["batch"],
  scan_no: ["scanno", "scannr", "scan", "scannummer"],
  batch_no: ["batchno", "batchnr", "batchnummer"],
  lockey: ["lockey", "locationkey"],
  csv_file: ["originalcsvfile", "csvfile", "originalcsv"],
  number_full: ["kartennummerkomplett", "fullcardnumber", "cardnumberfull"],
};

export const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9äöüß€]/g, "");
const ALIAS_INDEX = new Map<string, Field>();
for (const f of FIELDS) for (const a of ALIASES[f]) ALIAS_INDEX.set(a, f);

export type Category = "single" | "bulk" | "sealed" | "graded" | "accessory";
export const CATEGORY_LABEL: Record<Category, string> = {
  single: "Single cards",
  bulk: "Bulk cards (one row per copy)",
  sealed: "Sealed products",
  graded: "Graded cards (slabs)",
  accessory: "Accessories",
};

export type SheetPlan = {
  name: string;
  headerRow: number; // 0-based
  headers: string[];
  mapping: (Field | null)[]; // per column
  category: Category;
  dataRows: number;
  selected: boolean;
  /** Why the sheet was not preselected (shown to the owner). */
  note?: string;
};

/** Sheets that only show or summarise data from other sheets. */
const DERIVED = /(read only|nur lesen|sorted|find|dashboard|duplicate|check|einkäufe|verkäufe|purchases|sales|log|lists|anleitung|guide|start|sku-auswahl|^grading$|^sets$)/i;

export function planSheet(s: Sheet): SheetPlan | null {
  let best = -1;
  let bestHits = 0;
  for (let r = 0; r < Math.min(20, s.rows.length); r++) {
    const hits = new Set((s.rows[r] ?? []).map((c) => ALIAS_INDEX.get(norm(c))).filter(Boolean)).size;
    if (hits > bestHits) { best = r; bestHits = hits; }
  }
  if (best < 0 || bestHits < 3) return null;
  const headers = (s.rows[best] ?? []).map((c) => String(c ?? "").trim());
  const used = new Set<Field>();
  const mapping = headers.map((h) => {
    const f = ALIAS_INDEX.get(norm(h)) ?? null;
    if (!f || used.has(f)) return null;
    used.add(f);
    return f;
  });
  const has = (f: Field) => mapping.includes(f);
  const data = s.rows.slice(best + 1).filter((r) => r && (hasName(r, mapping) || (has("sku") && text(r[mapping.indexOf("sku")]) != null)));
  const title = String(s.rows[0]?.[0] ?? "");
  const lname = s.name.toLowerCase();

  let category: Category = "single";
  if (/sealed|versiegelt/.test(lname) || (has("product_type") && !has("card_number"))) category = "sealed";
  if (/slab|graded|gegradet/.test(lname) || has("grader") || has("cert")) category = "graded";
  if (/zubehör|zubehoer|accessor/.test(lname)) category = "accessory";
  if (has("cardkey") || (category === "single" && headers.some((h) => /^batch$|^scan/i.test(h)))) category = "bulk";

  let note: string | undefined;
  if (DERIVED.test(s.name) || DERIVED.test(title)) note = "Looks like a summary or helper sheet.";
  else if (!has("name")) note = "No name column found.";
  else if (!has("qty") && category !== "bulk") note = "No quantity column found.";
  else if (!data.length) note = "No rows.";
  return { name: s.name, headerRow: best, headers, mapping, category, dataRows: data.length, selected: !note, note };
}

function hasName(r: Cell[], mapping: (Field | null)[]) {
  const i = mapping.indexOf("name");
  return i >= 0 && text(r[i]) != null;
}

// ─── Normalising values ────────────────────────────────────────
function text(v: Cell | undefined) {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" || s === "0" || /^#(ref|n\/a|value|name|div)/i.test(s) || s.toLowerCase() === "n/a" ? null : s;
}
const num = (v: Cell | undefined) => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[€\s]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};

const GAME: [RegExp, string][] = [
  [/pok[eé]mon|^pkm$/i, "pokemon"], [/one ?piece|^op$/i, "onepiece"], [/yu-?gi-?oh|^ygo$/i, "yugioh"],
  [/magic|^mtg$/i, "magic"], [/lorcana/i, "lorcana"], [/digimon/i, "digimon"], [/riftbound/i, "riftbound"],
];
export function normGame(v: string | null) {
  if (!v) return null;
  return GAME.find(([re]) => re.test(v))?.[1] ?? null;
}

const LANG: [RegExp, string][] = [
  [/^(en|eng|englisch|english|anglais)$/i, "EN"], [/^(de|ger|deutsch|german|allemand)$/i, "DE"],
  [/^(fr|fra|französisch|franzoesisch|french|français|francais)$/i, "FR"], [/^(jp|ja|jpn|japanisch|japanese|japonais)$/i, "JP"],
  [/^(ko|kr|kor|koreanisch|korean|coréen)$/i, "KO"], [/^(zh|cn|chinesisch|chinese|chinois)$/i, "ZH"],
  [/^(zh-tw|traditional chinese|chinesisch \(traditionell\))$/i, "ZH-TW"], [/^(zh-cn|simplified chinese|chinesisch \(vereinfacht\))$/i, "ZH-CN"],
  [/^(it|ita|italienisch|italian|italien)$/i, "IT"], [/^(es|spa|spanisch|spanish|espagnol)$/i, "ES"],
  [/^(pt|portugiesisch|portuguese)$/i, "PT"], [/^(id|indonesisch|indonesian)$/i, "ID"], [/^(th|thai|thailändisch)$/i, "TH"],
];
export function normLang(v: string | null) {
  if (!v) return null;
  return LANG.find(([re]) => re.test(v.trim()))?.[1] ?? null;
}

// Noctaris' scale (like Cardmarket): MT · NM · EX · GD · LP · PL · PO. Anything else is flagged, never guessed.
const COND: [RegExp, string][] = [
  [/^(mt|mint|m)$/i, "MT"], [/^(nm|near ?mint)$/i, "NM"], [/^(ex|excellent)$/i, "EX"], [/^(gd|good)$/i, "GD"],
  [/^(lp|light(ly)? played)$/i, "LP"], [/^(pl|played)$/i, "PL"], [/^(po|poor)$/i, "PO"],
];
export function normCondition(v: string | null) {
  if (!v) return null;
  return COND.find(([re]) => re.test(v.trim()))?.[1] ?? undefined; // undefined = unknown value
}

const SEALED_TYPE: [RegExp, string][] = [
  [/^(display|booster ?display|booster ?box)$/i, "booster_display"], [/^(etb|elite ?trainer ?box|top-?trainer-?box)$/i, "elite_trainer_box"],
  [/^(premium ?box|premium ?collection|premium ?kollektion)$/i, "premium_collection"], [/^(collection ?box|collection|kollektion)$/i, "collection"],
  [/^(special ?collection|special ?set)$/i, "special_collection"], [/^(starter ?deck|starterdeck)$/i, "starter_deck"],
  [/^(theme ?deck|themendeck)$/i, "theme_deck"], [/^(booster ?bundle|bundle)$/i, "booster_bundle"], [/^(booster|booster ?pack)$/i, "booster_pack"],
  [/^(mini ?tin)$/i, "mini_tin"], [/^(tin|tin ?box)$/i, "tin"], [/^(blister)$/i, "blister"], [/^(case)$/i, "case"],
  [/^(andere|other|sonstiges|misc)$/i, "other"],
];
const ACC_TYPE: [RegExp, string][] = [
  [/graded ?(card ?)?guard|slab ?(guard|protector|case|hülle)|graded ?protector/i, "graded_guard"],
  [/sleeve|hülle/i, "sleeves"], [/toploader|case|semi ?rigid/i, "toploader"], [/binder ?(pages?|seiten)|pages?/i, "binder"],
  [/binder|ordner|album/i, "binder"], [/deck ?box/i, "deckbox"], [/playmat|spielmatte/i, "playmat"], [/storage|aufbewahr|box/i, "storage_box"],
  [/protect|schutz/i, "card_protection"],
];
export function normKind(category: Category, v: string | null): string | null | undefined {
  if (category === "single" || category === "bulk") return "single";
  if (category === "graded") return "graded";
  if (!v) return category === "sealed" ? "other" : undefined;
  const list = category === "sealed" ? SEALED_TYPE : ACC_TYPE;
  return list.find(([re]) => re.test(v.trim()))?.[1] ?? undefined;
}

/** "149/128" → "149", "007" → "7", "GG10/GG70" → "gg10". */
export const normNumber = (v: string | null) => numberKey(v); // the one shared rule (src/shared/cardNumber.mjs)
/** "30th Celebration · 30th" → "30th Celebration". */
const cleanSetName = (v: string | null) => (v ? v.split(" · ")[0].trim() : null);
/** "Pokémon GO · S10b" → "S10b" (when the Set-Code column is a formula without a saved value). */
const codeFromSetName = (v: string | null) => (v && v.includes(" · ") ? v.split(" · ").pop()!.trim() || null : null);

// ─── Rows → items ──────────────────────────────────────────────
export type Item = {
  key: string; // unique within this import
  sheet: string;
  rowNo: number; // Excel row number (1-based) of the first row
  category: Category;
  sku: string | null;
  name: string | null;
  game: string | null;
  kind: string | null;
  setCode: string | null;
  setName: string | null;
  number: string | null;
  language: string | null;
  condition: string | null;
  variant: string | null;
  rarity: string | null;
  qty: number | null;
  priceCents: number | null;
  costCents: number | null;
  image: string | null;
  description: string | null;
  location: string | null;
  notes: string | null;
  owner: string | null;
  brand: string | null;
  grader: string | null;
  grade: string | null;
  gradeLabel: string | null;
  cert: string | null;
  /** Physical storage rows of this item (bulk: one per scanned copy; other sheets: one per SKU). Admin-only. */
  locations: LocRow[];
  errors: string[];
  warnings: string[];
};

/** One physical place of an item, as sent to admin_import_locations (shop35.sql). */
export type LocRow = {
  source_key: string;
  source: "bulk" | "single" | "sealed" | "graded";
  workbook: "bulk" | "main";
  sheet: string;
  sku: string | null;
  lagerplatz: string | null;
  batch: string | null;
  scan_no: number | null;
  batch_no: number | null;
  card_key: string | null;
  loc_key: string | null;
  csv_file: string | null;
  cert_number: string | null;
  number_full: string | null;
  qty: number;
};

const cents = (n: number | null) => (n == null || Number.isNaN(n) ? null : Math.round(n * 100));

export function itemsFromSheet(s: Sheet, plan: SheetPlan): Item[] {
  const col = (f: Field) => plan.mapping.indexOf(f);
  const get = (r: Cell[], f: Field) => (col(f) >= 0 ? r[col(f)] : undefined);
  const out: Item[] = [];
  const bulk = new Map<string, Item>();
  const seenKeys = new Map<string, number>();
  const fallbackN = new Map<string, number>();

  s.rows.forEach((r, i) => {
    if (i <= plan.headerRow || !r) return;
    const name = text(get(r, "name"));
    const sku = text(get(r, "sku"));
    if (!name && !sku) return;
    const errors: string[] = [];
    const warnings: string[] = [];

    const gameRaw = text(get(r, "game"));
    const game = plan.category === "accessory" && !gameRaw ? "accessories" : normGame(gameRaw);
    if (!game) errors.push(gameRaw ? `Unknown TCG "${gameRaw}"` : "TCG missing");

    const langRaw = text(get(r, "language"));
    const language = normLang(langRaw) ?? (langRaw ? langRaw.toUpperCase() : null);
    if (langRaw && !normLang(langRaw)) warnings.push(`Language "${langRaw}" not recognised – kept as written`);

    const condRaw = text(get(r, "condition"));
    let condition = normCondition(condRaw);
    if (condition === undefined) { warnings.push(`Condition "${condRaw}" not recognised – left empty`); condition = null; }

    const typeRaw = text(get(r, "product_type"));
    let kind = normKind(plan.category, typeRaw);
    if (kind === undefined) { warnings.push(`Product type "${typeRaw}" not recognised – saved as "other"`); kind = plan.category === "accessory" ? "other" : "other"; }

    const qRaw = get(r, "qty");
    let qty = num(qRaw);
    // Bulk workbook rule (column "Qty Count" = IF(ISNUMBER(Quantity), Quantity, 1)): empty = 1 copy, a number = that number.
    if (plan.category === "bulk" && qty == null) qty = 1;
    if (qty != null && (Number.isNaN(qty) || qty < 0 || !Number.isInteger(qty))) { errors.push(`Quantity "${qRaw}" is not a whole number ≥ 0`); qty = null; }
    if (qty == null && plan.category !== "bulk") warnings.push("No quantity – stock is not changed");

    const p = num(get(r, "price"));
    if (p != null && Number.isNaN(p)) errors.push(`Price "${get(r, "price")}" is not a number`);
    const c = num(get(r, "cost"));

    const number = text(get(r, "card_number"));
    const setCode = text(get(r, "set_code")) ?? codeFromSetName(text(get(r, "set_name")));
    const variant = text(get(r, "variant"));
    const graderRaw = text(get(r, "grader"));
    const gradeRaw = get(r, "grade");

    const item: Item = {
      key: `${plan.name}#${i + 1}`,
      sheet: plan.name,
      rowNo: i + 1,
      category: plan.category,
      sku,
      name,
      game,
      kind,
      setCode,
      setName: cleanSetName(text(get(r, "set_name"))),
      number,
      language,
      condition,
      variant,
      rarity: text(get(r, "rarity")),
      qty,
      priceCents: p != null && !Number.isNaN(p) && p > 0 ? cents(p) : null,
      costCents: c != null && !Number.isNaN(c) && c > 0 ? cents(c) : null,
      image: (() => { const u = text(get(r, "image")); return u && /^https?:\/\//i.test(u) ? u : null; })(),
      description: text(get(r, "description")),
      location: text(get(r, "location")),
      notes: text(get(r, "notes")),
      owner: text(get(r, "owner")),
      brand: text(get(r, "brand")),
      grader: graderRaw,
      grade: gradeRaw == null || gradeRaw === "" ? null : String(gradeRaw),
      gradeLabel: text(get(r, "grade_label")),
      cert: (() => { const v = get(r, "cert"); return v == null || String(v).trim() === "" ? null : String(v).trim(); })(),
      locations: [],
      errors,
      warnings,
    };
    if (!name) item.errors.push("Name missing");

    const lagerplatz = text(get(r, "location"));
    if (plan.category === "bulk") {
      // Same card (language + set + number + variant) → one product, quantity = number of copies.
      const ck = text(get(r, "cardkey")) ?? [langRaw ?? "", setCode ?? "", number ?? "", variant ?? ""].map((x) => x.toLowerCase()).join("|");
      const excelSku = sku;
      item.sku = `BULK:${ck.toLowerCase()}`;
      // The physical copy: Batch + Scan No identify one scan (never the Excel row number).
      const batch = text(get(r, "batch"));
      const scanRaw = num(get(r, "scan_no"));
      const scan = scanRaw != null && Number.isInteger(scanRaw) ? scanRaw : null;
      const bnRaw = num(get(r, "batch_no"));
      let key: string;
      const locWarn: string[] = [];
      if (batch && scan != null) key = `bulk|${(langRaw ?? "").toLowerCase()}|${batch.toLowerCase()}|${scan}`;
      else {
        const g = `${ck.toLowerCase()}|${(lagerplatz ?? "").toLowerCase()}`;
        const n = (fallbackN.get(g) ?? 0) + 1;
        fallbackN.set(g, n);
        key = `bulk|nobatch|${g}|${n}`;
        locWarn.push(`Row ${i + 1}: Batch or Scan No missing`);
      }
      const times = (seenKeys.get(key) ?? 0) + 1;
      seenKeys.set(key, times);
      if (times > 1) { locWarn.push(`Row ${i + 1}: ${batch} · Scan No ${scan} appears ${times}× – possible duplicate copy`); key = `${key}|dup${times}`; }
      if (!lagerplatz) locWarn.push(`Row ${i + 1}: Storage location missing`);
      const loc: LocRow = {
        source_key: key, source: "bulk", workbook: "bulk", sheet: plan.name, sku: excelSku, lagerplatz, batch, scan_no: scan,
        batch_no: bnRaw != null && Number.isInteger(bnRaw) ? bnRaw : null, card_key: text(get(r, "cardkey")), loc_key: text(get(r, "lockey")),
        csv_file: text(get(r, "csv_file")), cert_number: null, number_full: text(get(r, "number_full")), qty: qty ?? 0,
      };
      const prev = bulk.get(item.sku);
      if (prev) {
        prev.qty = (prev.qty ?? 0) + (qty ?? 1);
        prev.locations.push(loc);
        prev.warnings.push(...locWarn);
        return;
      }
      item.locations.push(loc);
      item.warnings.push(...locWarn);
      if (!setCode) item.warnings.push("Set code missing – card cannot be linked");
      bulk.set(item.sku, item);
    } else if (plan.category !== "accessory" && sku) {
      // Main workbook (Einzelkarten / Sealed / Slabs): one place per SKU; quantity = Bestand. No batch is invented.
      item.locations.push({
        source_key: `main|${plan.name.toLowerCase()}|${sku.toLowerCase()}`,
        source: plan.category === "sealed" ? "sealed" : plan.category === "graded" ? "graded" : "single",
        workbook: "main", sheet: plan.name, sku, lagerplatz, batch: null, scan_no: null, batch_no: null,
        card_key: null, loc_key: null, csv_file: null, cert_number: item.cert, number_full: text(get(r, "number_full")), qty: qty ?? 0,
      });
      if (!lagerplatz && (qty ?? 0) > 0) item.warnings.push("Storage location missing");
    }
    out.push(item);
  });
  return out;
}

/**
 * Rows with a note stay admin-only – except notes saying the item will be sold
 * ("Will be sold NM"), as decided by Noctaris.
 */
export const noteHides = (notes: string | null) => !!notes && !/^\s*(will be sold|wird verkauft|à vendre|for sale)\b/i.test(notes);

/** Same SKU on two different rows → both are errors (we never guess which one is right). */
export function markDuplicateSkus(items: Item[]) {
  const seen = new Map<string, Item[]>();
  for (const it of items) if (it.sku) seen.set(it.sku, [...(seen.get(it.sku) ?? []), it]);
  for (const [sku, list] of seen) {
    if (list.length > 1) {
      const where = list.map((x) => `${x.sheet} row ${x.rowNo}`).join(", ");
      for (const it of list) it.errors.push(`SKU "${sku}" is used ${list.length}× (${where}) – make it unique in Excel`);
    }
  }
}

// ─── Matching ──────────────────────────────────────────────────
export type ShopProduct = {
  id: string; sku: string | null; name_de: string; stock: number; price_cents: number; status: string; kind: string;
  game: string; card_id: number | null; card_language: string | null; condition: string | null; variant: string | null; grader: string | null;
  set_code?: string | null; set_name?: string | null; card_number?: string | null; created_at?: string | null; product_language?: string | null;
  cert_number?: string | null; images?: string[] | null;
};
export type DbSet = { id: number; game: string; region: string; lang: string; external_id: string; code: string | null; name: string; names: Record<string, string> };
export type DbCard = { id: number; set_id: number; number: string | null; name: string; names: Record<string, string>; rarity: string | null; image_small: string | null };

/** Which card-database sets can hold a card in this language. */
export function regionsFor(game: string, language: string | null): { region: string; langs: string[] }[] {
  if (game !== "pokemon") return [{ region: "global", langs: ["en"] }];
  // Other spellings of the same language (typed in the product editor or the Excel): CH/CHN/Chinesisch, JA/JPN, KR …
  const L = String(language ?? "").trim().toUpperCase();
  const lang = /^(CH|CHN|CHI|CHINESE|CHINESISCH|CHINOIS)$/.test(L) ? "ZH" : /^(JA|JPN|JAP|JAPANESE|JAPANISCH)$/.test(L) ? "JP" : /^(KR|KOR|KOREAN|KOREANISCH)$/.test(L) ? "KO" : L;
  switch (lang) {
    case "JP": return [{ region: "as", langs: ["ja"] }];
    case "KO": return [{ region: "as", langs: ["ko"] }];
    case "ZH": return [{ region: "as", langs: ["zh-tw", "zh-cn"] }];
    case "ZH-TW": return [{ region: "as", langs: ["zh-tw"] }];
    case "ZH-CN": return [{ region: "as", langs: ["zh-cn"] }];
    case "ID": return [{ region: "as", langs: ["id"] }];
    case "TH": return [{ region: "as", langs: ["th"] }];
    default: return [{ region: "eu", langs: ["en"] }];
  }
}

export function candidateSets(item: Item, sets: DbSet[]): DbSet[] {
  if (!item.game || item.game === "accessories") return [];
  const regions = regionsFor(item.game, item.language);
  const pool = sets.filter((s) => s.game === item.game && regions.some((r) => r.region === s.region && r.langs.includes(s.lang)));
  if (item.game === "pokemon") {
    // 1) Excel "Sets" sheet: Set-Code + Sprache → PokéWallet Set ID → our set (same language only)
    const viaSheet = setIdForPw(sheetPwId(item.setCode, item.language));
    const hit = viaSheet != null ? pool.find((s) => s.id === viaSheet) : undefined;
    if (hit) return [hit];
    // 2) PokéWallet master list by code + language
    const viaCode = setIdsForPwCode(item.setCode, item.language);
    const hits = pool.filter((s) => viaCode.includes(s.id));
    if (hits.length) return hits;
  }
  // Same set-code rules as Admin → Card linking: "MEP En" → MEP, PR-SW → SWSH promos, Simplified-Chinese "C" editions, sister sets.
  const codes = codeVariants(item.setCode, item.language);
  const aliased = new Set(aliasSetIds(item.game, item.setCode, item.language));
  if (codes.length) {
    // One Piece: "EB04" / "OP14" are parts of the merged database set "OP14-EB04" (owner, 29 Dec 2026)
    const byCode = pool.filter((s) => aliased.has(s.id) || codes.some((c) => c === norm(s.code) || c === norm(s.external_id)) || (item.game === "onepiece" && opSetMatches(item.setCode, s.code, s.external_id)));
    if (byCode.length) {
      const sister = pool.filter((s) => !byCode.includes(s) && s.code && byCode.some((b) => b.code && (s.code === b.code || s.code!.startsWith(b.code + ":"))));
      return [...byCode, ...sister];
    }
  }
  const name = norm(item.setName);
  if (name) {
    const exact = pool.filter((s) => norm(s.name) === name || Object.values(s.names ?? {}).some((n) => norm(n) === name));
    if (exact.length || item.game === "pokemon") return exact;
    // other games: a small spelling difference in the set name ("Spiritforge" = "Spiritforged"), only if one set fits
    const loose = looseSetName(item.setName, pool) ?? looseSetName(item.setCode, pool);
    return loose ? [loose] : [];
  }
  return [];
}

const PROMO_PREFIX = /^(XY|SM|SWSH|BW|HGSS|DP)(?=\d)/i;
const promoCore = (v: string | null) => { const x = normNumber(v); return x ? x.replace(PROMO_PREFIX, "").replace(/^0+(?=\d)/, "") : null; };
export function candidateCards(item: Item, sets: DbSet[], cardsBySet: Map<number, DbCard[]>): DbCard[] {
  const sets2 = candidateSets(item, sets);
  const n = normNumber(item.number);
  // "OP14-112" (database) and "112" (Excel) are the same number; so are "LOB-EN001" and "EN001".
  const tail = (v: string | null) => { const x = normNumber(v); return x ? x.split("-").pop()!.replace(/^0+(?=\w)/, "") : null; };
  const t = tail(item.number);
  // Black Star Promos: Cardmarket writes "149", the database "XY149" / "SM82" / "SWSH076".
  const pc = promoCore(item.number);
  const byNumber = n ? sets2.flatMap((s) =>
    (cardsBySet.get(s.id) ?? []).filter((c) => normNumber(c.number) === n || (t != null && tail(c.number) === t) ||
      (pc != null && PROMO_PREFIX.test(c.number ?? "") && promoCore(c.number) === pc) ||
      // other games: "LOB-DE001" = "LOB-EN001", "SFD-237" = "237" … (src/data/printing.ts)
      (item.game !== "pokemon" && sameCardNumber(item.game ?? "", item.number, c.number))),
  ) : [];
  // Magic: "73★" and "73" are different cards – an exact number wins
  if (item.game === "magic") { const exact = byNumber.filter((c) => String(c.number ?? "").toUpperCase() === String(item.number ?? "").trim().toUpperCase()); if (exact.length) return exact; }
  if (byNumber.length) return byNumber;
  // Classic Collections reprint old cards with their ORIGINAL number ("UF 108/115", "BS 4/102"), while the card
  // database numbers them 1–30. There every name exists once, so the name decides (top/bottom halves included).
  const classic = sets2.filter((s) => /classic collection|^cel25c$|^30th-c$/i.test(`${s.name ?? ""} ${s.external_id ?? ""}`) || /:CC$/i.test(s.code ?? ""));
  if (classic.length && item.name) {
    const words = nameWords(item.name);
    const hits = classic.flatMap((s) => cardsBySet.get(s.id) ?? []).filter((c) => sameWords(nameWords(c.name), words) || Object.values(c.names ?? {}).some((x) => sameWords(nameWords(x), words)));
    return hits;
  }
  return [];
}

/** Loose name check for languages we can compare (EU cards): at least one word in common. */
/** Words of a card name that tell cards apart: owner prefixes ("Team Rocket's", "Misty's"), filler and numbers are dropped. */
const NAME_STOP = new Set(["the", "der", "die", "das", "les", "promo", "team", "and", "und", "et"]);
export function nameWords(s: string) {
  return new Set(
    s.replace(/\S+['’]s\b/gi, " ").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 2 && !NAME_STOP.has(w) && !/^\d+$/.test(w)),
  );
}
/** Levenshtein ratio of two words (typos like "Cobaliom" / "Cobalion"). */
function wordSimilar(a: string, b: string) {
  if (a.length < 5 || b.length < 5) return false;
  const d: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return 1 - d[b.length] / Math.max(a.length, b.length) >= 0.75;
}
const ASIAN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/**
 * Does the Excel name fit this card? Compared with every Latin-script name of the card (English, German, French …),
 * also for Japanese/Korean/Chinese cards (the database keeps their English name). Owner prefixes don't count:
 * "Team Rocket's Wobbuffet" does NOT fit "Team Rocket's Meowth".
 */
export function namesAgree(item: Item, card: DbCard) {
  if (!item.name) return true;
  const a = nameWords(item.name);
  if (!a.size) return true;
  const latin = [card.name, ...Object.values(card.names ?? {})].filter((n) => n && !ASIAN.test(n));
  if (!latin.length) return true; // only Asian-script names: no reliable comparison
  return latin.some((n) => [...nameWords(n)].some((w) => a.has(w) || [...a].some((x) => wordSimilar(x, w))));
}

export function matchProducts(item: Item, products: ShopProduct[], bySku: Map<string, ShopProduct>, cardId: number | null, fileSkus?: Set<string>): ShopProduct[] {
  if (item.sku && bySku.has(item.sku)) return [bySku.get(item.sku)!];
  // New SKU formats (owner, 30 Dec 2026): find the old product safely so its SKU is updated instead of a duplicate.
  const free = (p: ShopProduct) => !(p.sku && fileSkus?.has(p.sku)); // its old SKU is not used by another row
  // Slabs: the certificate number is unique
  if (item.category === "graded" && item.cert) {
    const c = norm(item.cert);
    const hit = products.filter((p) => p.kind === "graded" && !!p.cert_number && norm(p.cert_number) === c && free(p));
    if (hit.length === 1) return hit;
  }
  // Sealed: exactly one product with the same name, type, game and language
  if (item.category === "sealed" && item.name) {
    const n = norm(item.name);
    const hit = products.filter((p) => p.status !== "archived" && p.kind === item.kind && p.game === item.game && free(p) &&
      (p.product_language ?? p.card_language ?? "").toUpperCase() === (item.language ?? "") && norm(p.name_de) === n);
    if (hit.length === 1) return hit;
  }
  if (cardId != null) {
    // Same card + language + condition + variant, not yet carrying another SKU.
    const same = products.filter(
      (p) =>
        p.card_id === cardId && !p.sku && p.kind === item.kind &&
        (p.card_language ?? "").toUpperCase() === (item.language ?? "") &&
        (p.condition ?? null) === (item.condition ?? null) &&
        norm(p.variant) === norm(item.variant),
    );
    if (same.length) return same;
  }
  return matchByIdentity(item, products, fileSkus);
}

/**
 * The SKU changed because the set was corrected in the Excel (e.g. "PKM-DRI-…" → "PKM-SVP-…"):
 * find the old product by name + collector number + language + condition + variant, in any set.
 * Only products whose old SKU is not in this file anymore, so a correction never takes another row's product.
 */
export function matchByIdentity(item: Item, products: ShopProduct[], fileSkus?: Set<string>): ShopProduct[] {
  if (!item.sku || !item.name || !item.number || !["single", "graded", "bulk"].includes(item.category)) return [];
  const num = numberCore(item.number);
  const words = nameWords(item.name);
  if (!num || !words.size) return [];
  return products.filter(
    (p) =>
      p.sku !== item.sku && !(p.sku && fileSkus?.has(p.sku)) && p.game === item.game && p.kind === item.kind &&
      numberCore(p.card_number ?? null) === num &&
      (p.card_language ?? "").toUpperCase() === (item.language ?? "") &&
      (p.condition ?? null) === (item.condition ?? null) && norm(p.variant) === norm(item.variant) &&
      sameWords(nameWords(p.name_de), words),
  );
}
/**
 * The SKU is built from set code + number + language …, so correcting the set or number in the Excel gives the row a
 * NEW SKU. Old shop products whose SKU is no longer anywhere in the file, with the same name, language, condition,
 * variant (and grading), are probably that product. Never chosen automatically – the admin picks one or "new product".
 */
export function orphanCandidates(item: Item, products: ShopProduct[], fileSkus: Set<string>): ShopProduct[] {
  if (!item.sku || !item.name) return [];
  // Sealed products: the name may change completely ("Fatale Flammen" → "Phantasmal Flames" when the set code
  // FF became PFL) – same game, type and language, and the old product's set or name equals the new name/set.
  if (!["single", "graded", "bulk"].includes(item.category)) {
    const want = new Set([norm(item.name), norm(item.setName ?? null)].filter(Boolean));
    return products.filter(
      (p) =>
        p.status !== "archived" && !!p.sku && !fileSkus.has(p.sku) && p.game === item.game && p.kind === item.kind &&
        (p.card_language ?? p.product_language ?? "").toUpperCase() === (item.language ?? "") &&
        (want.has(norm(p.set_name ?? null)) || want.has(norm(p.name_de))),
    ).slice(0, 8);
  }
  const words = nameWords(item.name);
  if (!words.size) return [];
  return products.filter(
    (p) =>
      p.status !== "archived" && !!p.sku && !fileSkus.has(p.sku) && p.game === item.game && p.kind === item.kind &&
      (p.card_language ?? "").toUpperCase() === (item.language ?? "") &&
      (p.condition ?? null) === (item.condition ?? null) && norm(p.variant) === norm(item.variant) &&
      (item.kind !== "graded" || norm(p.grader) === norm(item.grader)) &&
      sameWords(nameWords(p.name_de), words),
  ).slice(0, 8);
}

/** Pairs "new product (SKU in the file) ↔ older product (SKU not in the file)" = duplicates made by an earlier import. */
export function duplicatePairs(rows: { item: Item; product: ShopProduct | null }[], products: ShopProduct[], fileSkus: Set<string>) {
  const used = new Set<string>();
  const out: { keep: ShopProduct; dup: ShopProduct; item: Item }[] = [];
  for (const r of rows) {
    const p = r.product;
    if (!p || !p.created_at || p.sku !== r.item.sku) continue;
    const old = orphanCandidates(r.item, products, fileSkus).filter((o) => o.id !== p.id && !used.has(o.id) && (o.created_at ?? "") < p.created_at!);
    if (old.length !== 1) continue; // only clear cases
    used.add(old[0].id);
    out.push({ keep: old[0], dup: p, item: r.item });
  }
  return out;
}
const sameWords = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((w) => b.has(w));
/** "203", "203/198", "SVP 203", "#0203" → "203"; letter prefixes like TG01 / SWSH180 are kept. */
export function numberCore(v: string | null) {
  const s = String(v ?? "").trim().split("/")[0].replace(/^#/, "").replace(/\s+/g, "").toUpperCase();
  const m = s.match(/^([A-Z]*?)0*(\d+)([A-Z]*)$/);
  return m ? `${m[1]}${m[2]}${m[3]}` : s || null;
}

/** Did the Excel change what card this is (set, number, name or language)? Then an old card link may be wrong. */
export function identityChanged(item: Item, p: ShopProduct) {
  const code = (v: string | null | undefined) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (item.setCode != null && code(item.setCode) !== code(p.set_code)) ||
    (item.number != null && numberCore(item.number) !== numberCore(p.card_number ?? null)) ||
    (item.language != null && item.language !== (p.card_language ?? "").toUpperCase()) ||
    (!!item.name && !sameWords(nameWords(item.name), nameWords(p.name_de)));
}

/** Public product name. Graded cards get their grade, e.g. "Mew VMAX · PSA 10". */
export function productName(it: Item) {
  const base = (it.name ?? "").trim();
  if (it.category === "graded" && it.grader) return `${base} · ${it.grader}${it.grade ? ` ${it.grade}` : ""}`;
  return base;
}
