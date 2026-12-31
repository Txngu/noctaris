import { ilikeOr } from "../shared/searchText.mjs";
import { sameNumberKey } from "../shared/cardNumber.mjs";
// Card database linking for shop products (Admin → Card linking, product form, Needs attention).
// One place decides why a product is (not) linked and what would fix it.
// Rules: set + collector number first, the name only confirms. A product is linked automatically only when
// exactly one card fits set + number AND the name agrees. Everything else needs an admin decision.
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanCardName, nameAgrees, parseNumber } from "../pages/binder/importList";
import { cardPrinting, looseSetName, narrowCards, nameClose, opPrefix, pickRarity, sameCardNumber, sortNumber } from "./printing";
import { dexIdsFor, fold, type DexEntry } from "./pokedex";
import { regionsFor } from "../pages/admin/inventory/model";
import { langGroup, loadPwSets, setGroup, setIdsForPwCode } from "./setMaster";

export type LinkProduct = {
  id: string; game: string; kind?: string; name_de: string; name_en: string | null; set_name: string | null; set_code: string | null;
  card_number: string | null; card_language: string | null; rarity: string | null; variant: string | null;
  stock: number; price_cents: number; images: string[] | null; card_id: number | null; status?: string;
};
export type LinkSet = {
  id: number; game: string; region: string; lang: string; external_id: string; code: string | null; name: string;
  name_noctaris: string | null; names: Record<string, string> | null; card_count_total: number | null; card_count_official?: number | null;
};
export type LinkCard = {
  id: number; set_id: number; number: string | null; name: string; names: Record<string, string> | null; rarity: string | null;
  image_small: string | null; image_large: string | null; details: { dex_id?: number[] } | null;
};

export const PRODUCT_FIELDS = "id,game,kind,status,name_de,name_en,set_name,set_code,card_number,card_language,rarity,variant,stock,price_cents,images,card_id";
const SET_FIELDS = "id,game,region,lang,external_id,code,name,name_noctaris,names,card_count_total,card_count_official";
const CARD_FIELDS = "id,set_id,number,name,names,rarity,image_small,image_large,details";

/** Games that have a card database. */
export const CATALOGUE_GAMES = ["pokemon", "onepiece", "magic", "yugioh", "riftbound"];

const LANG_NAMES: Record<string, string> = { en: "English", ja: "Japanese", ko: "Korean", "zh-tw": "Chinese (Traditional)", "zh-cn": "Chinese (Simplified)", th: "Thai", id: "Indonesian" };
export const langName = (l: string) => LANG_NAMES[l] ?? l;

// ─── Normalising ───────────────────────────────────────────────────────────
const n = (s: string | null | undefined) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const EMPTY_SET = /^(unbekannt|unknown|inconnu|n\/?a|-|–|\?)$/i;
/** Promo codes as people write them → the set id in the card database. */
const CODE_ALIASES: Record<string, string> = { prwb: "basep", prw: "basep", exdragon: "ex3", fossil: "pmcg3", prsw: "swshp", prswsh: "swshp", prxy: "xyp", prsm: "smp", prbw: "bwp", prsv: "svp", prdp: "dpp", prhs: "hgssp", prhgss: "hgssp", prnp: "np" };

// ─── Saved set aliases (Admin → PokéWallet API → Set management / Card linking) ───
export type SetAlias = { game: string; alias: string; alias_norm: string; lang: string | null; set_id: number };
let ALIASES: SetAlias[] = [];
export async function loadAliases(db: SupabaseClient): Promise<SetAlias[]> {
  const { data, error } = await db.from("set_aliases").select("game,alias,alias_norm,lang,set_id").limit(5000);
  ALIASES = error ? ALIASES : ((data ?? []) as SetAlias[]); // before shop19.sql: no aliases
  return ALIASES;
}
/** Set ids saved as alias for this code (same game; alias for all languages or for this card language). */
export function aliasSetIds(game: string, code: string | null, lang: string | null): number[] {
  const k = n(code);
  if (!k) return [];
  // alias language = language group ("eng" covers EN/DE/FR/IT/ES …, "jap", "chn", "kor"); none = all languages
  return ALIASES.filter((a) => a.game === game && (a.alias_norm === k || n(a.alias) === k) && (!a.lang || langGroup(a.lang) === langGroup(lang))).map((a) => a.set_id);
}
export async function saveAlias(db: SupabaseClient, game: string, alias: string, setId: number, lang: string | null, note = "") {
  const { error } = await db.from("set_aliases").insert({ game, alias: alias.trim().slice(0, 80), set_id: setId, lang: lang ? langGroup(lang) : null, note: note.slice(0, 200) || null });
  if (error && !/duplicate|unique/i.test(error.message)) throw new Error(/set_aliases/.test(error.message) ? "Run shop19.sql in Supabase first." : error.message);
  await loadAliases(db);
}
/** Same correction for every product with this game + set code (only set name/code – nothing else). */
export async function correctSetEverywhere(db: SupabaseClient, game: string, fromCode: string, to: { set_code: string; set_name: string }) {
  const { data, error } = await db.from("products").update(to).eq("game", game).eq("set_code", fromCode).is("card_id", null).select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length;
}

/** Set code variants to try: as typed, without a trailing language word ("MEP En"), known promo aliases, Simplified-Chinese "C" editions. */
export function codeVariants(code: string | null, lang: string | null): string[] {
  const raw = String(code ?? "").trim();
  if (!raw || EMPTY_SET.test(raw)) return [];
  const out = new Set<string>([n(raw)]);
  const noLang = raw.replace(/[\s_-]+(en|de|fr|it|es|jp|ja|ko|kr|zh)$/i, "");
  out.add(n(noLang));
  for (const v of [...out]) if (CODE_ALIASES[v]) out.add(CODE_ALIASES[v]);
  if (/^(ZH|ZH-CN|CH|CHN)$/.test(String(lang ?? "").toUpperCase())) for (const v of [...out]) if (!v.endsWith("c")) out.add(v + "c");
  return [...out].filter(Boolean);
}

/** Collector number variants: "215/203" → "215"; leading zeros; "OP01-001" ↔ "001". */
export function numberVariants(v: string | null): string[] {
  const p = parseNumber(v);
  if (!p) return [];
  const num = p.num;
  const out = new Set<string>([num, num.toUpperCase()]);
  const digits = /^(\D*)(\d+)(\D*)$/.exec(num);
  if (digits) {
    const [, pre, d, post] = digits;
    const bare = String(Number(d));
    for (const len of [bare.length, 2, 3]) out.add(`${pre}${bare.padStart(len, "0")}${post}`.toUpperCase());
    out.add(`${pre}${bare.padStart(3, "0")}${post}`);
    out.add(`${pre}${bare}${post}`);
  }
  if (num.includes("-")) out.add(num.split("-").pop()!);
  // Black Star Promos: Cardmarket writes "149", the card database "XY149" / "SM82" / "SWSH076".
  if (/^\d+$/.test(num)) {
    const bare = String(Number(num));
    for (const pre of ["XY", "SM", "SWSH", "BW", "HGSS", "DP"]) for (const len of [bare.length, 2, 3]) out.add(`${pre}${bare.padStart(len, "0")}`);
  }
  return [...out];
}
const sameNumber = (a: string | null, b: string | null) => {
  if (sameNumberKey(a, b)) return true; // the one shared rule; the variants below add promo prefixes (149 ↔ XY149)
  const x = numberVariants(a).map((v) => v.toLowerCase());
  return numberVariants(b).some((v) => x.includes(v.toLowerCase()));
};

/** Similar spelling (typos like "Heliolisc" / "Heliolisk"): Levenshtein ratio. */
function similar(a: string, b: string) {
  const x = fold(a).trim(), y = fold(b).trim();
  if (!x || !y) return 0;
  const d: number[] = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= y.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (x[i - 1] === y[j - 1] ? 0 : 1)); prev = t; }
  }
  return 1 - d[y.length] / Math.max(x.length, y.length);
}

export const productName = (p: LinkProduct) => p.name_en || p.name_de;
const cardNames = (c: LinkCard) => [c.name, ...Object.values(c.names ?? {})];
export const cardEnglishName = (c: LinkCard) => (/[぀-ヿ㐀-鿿가-힯]/.test(c.name) ? c.names?.en ?? c.name : c.name);
const namesMatch = (p: LinkProduct, c: LinkCard, dex: DexEntry[] | null) =>
  [p.name_en, p.name_de].filter(Boolean).some((nm) => nameAgrees(nm!, c as never, dex, "en"));
const nameCheckable = (c: LinkCard) => cardNames(c).some((x) => !/[぀-ヿ㐀-鿿가-힯]/.test(x)) || (c.details?.dex_id ?? []).length > 0;
/** Owner prefixes ("Team Rocket's", "Misty's") are shared by many cards – they never prove the same card. */
const species = (x: string) => x.replace(/\S+['’]s\b/gi, " ").replace(/\bteam\b/gi, " ").replace(/\s+/g, " ").trim();
/** True only when the linked card clearly is another card (checked on Latin names or the Pokédex number). */
/** Product name and linked card are different Pokémon (Pokédex numbers don't overlap). */
export function speciesConflict(p: LinkProduct, c: LinkCard, dex: DexEntry[] | null) {
  if (!dex?.length) return false;
  const latin = cardNames(c).filter((x) => x && !/[぀-ヿ㐀-鿿가-힯]/.test(x));
  const cardDex = c.details?.dex_id?.length ? c.details.dex_id : [...new Set(latin.flatMap((x) => dexIdsFor(cleanCardName(species(x)), dex)))];
  if (!cardDex.length) return false;
  const ids = new Set([p.name_en, p.name_de].filter(Boolean).flatMap((x) => dexIdsFor(cleanCardName(species(x!)), dex)));
  return ids.size > 0 && !cardDex.some((d) => ids.has(d));
}
export function nameIsWrong(p: LinkProduct, c: LinkCard, dex: DexEntry[] | null) {
  if (!productName(p) || !nameCheckable(c)) return false;
  const sp: LinkProduct = { ...p, name_en: p.name_en ? species(p.name_en) || p.name_en : null, name_de: species(p.name_de) || p.name_de };
  const sc: LinkCard = { ...c, name: species(c.name) || c.name, names: Object.fromEntries(Object.entries(c.names ?? {}).map(([k, v]) => [k, species(v) || v])) };
  return !namesMatch(sp, sc, dex) && bestSimilarity(sp, sc) < 0.7;
}
const bestSimilarity = (p: LinkProduct, c: LinkCard) =>
  Math.max(0, ...[p.name_en, p.name_de].filter(Boolean).flatMap((a) => cardNames(c).map((b) => similar(cleanCardName(a!), cleanCardName(b)))));

// ─── Diagnosis ─────────────────────────────────────────────────────────────
export type Level = "exact" | "number" | "name" | "otherSet" | "otherLang";
export const LEVEL_LABEL: Record<Level, string> = {
  exact: "Set + number + name agree",
  number: "Set + number agree, name differs",
  name: "Set + name agree, number differs",
  otherSet: "Number + name agree, other set",
  otherLang: "Same set in another language (different printing)",
};
export type FieldCheck = { field: string; product: string; card: string; state: "same" | "equivalent" | "differs" | "missing" | "info"; blocking: boolean };
export type Suggestion = { card: LinkCard; set: LinkSet; level: Level; matching: string[]; conflicting: string[]; fields: FieldCheck[] };
export type Correction = { field: "set_name" | "set_code" | "card_number" | "name_en" | "rarity"; label: string; from: string | null; to: string; setId?: number };
export type State = "linked" | "wrong" | "auto" | "confirm" | "conflict" | "multiple" | "notfound" | "noset" | "missing" | "nocatalogue";
export const STATE_LABEL: Record<State, string> = {
  linked: "Linked",
  wrong: "Linked to a card of another set / language",
  auto: "Can be linked automatically",
  confirm: "One card fits – please confirm",
  conflict: "Card with this number has another name",
  multiple: "Several cards fit",
  notfound: "Number not in this set",
  noset: "Set not found",
  missing: "Information missing",
  nocatalogue: "No card database for this game",
};
export type Diagnosis = {
  product: LinkProduct;
  state: State;
  summary: string;
  reasons: string[];
  fix: string;
  sets: LinkSet[];
  suggestions: Suggestion[];
  corrections: Correction[];
  linked?: LinkCard | null;
  /** Linked card has another name (its picture shows a different card). */
  wrongName?: boolean;
};

export type LinkContext = { db: SupabaseClient; sets: LinkSet[]; dex: DexEntry[] | null; cache?: Map<string, LinkCard[]>; cards?: Map<number, LinkCard> };

export async function loadLinkSets(db: SupabaseClient): Promise<LinkSet[]> {
  await loadAliases(db).catch(() => []);
  await loadPwSets(db).catch(() => []);
  const out: LinkSet[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("tcg_sets").select(SET_FIELDS).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as LinkSet[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

async function cardsByNumber(ctx: LinkContext, setIds: number[], number: string | null, game = "pokemon"): Promise<LinkCard[]> {
  const nums = numberVariants(number);
  if (!setIds.length || !nums.length) return [];
  const key = `n:${game}:${setIds.join(",")}:${nums.join(",")}`;
  if (ctx.cache?.has(key)) return ctx.cache.get(key)!;
  const { data, error } = await ctx.db.from("tcg_cards").select(CARD_FIELDS).in("set_id", setIds.slice(0, 50)).in("number", nums).limit(50);
  if (error) throw new Error(error.message);
  let rows = (data ?? []) as LinkCard[];
  // Other games write numbers differently in the Excel and the database ("112" / "OP14-112", "LOB-DE001" / "LOB-EN001",
  // "SFD-237" / "237"): search by the plain number and compare with the game's rule (owner, 29 Dec 2026).
  const plain = game !== "pokemon" ? sortNumber(number) : null;
  if (plain != null) {
    const { data: more, error: e2 } = await ctx.db.from("tcg_cards").select(CARD_FIELDS).in("set_id", setIds.slice(0, 50)).eq("number_sort", plain).limit(60);
    if (e2) throw new Error(e2.message);
    const seen = new Set(rows.map((r) => r.id));
    rows = [...rows, ...((more ?? []) as LinkCard[]).filter((c) => !seen.has(c.id) && sameCardNumber(game, number, c.number))];
    // Magic "73★" and "73" are different cards: an exact number wins
    const exact = rows.filter((c) => String(c.number ?? "").toUpperCase() === String(number ?? "").trim().toUpperCase());
    if (exact.length) rows = exact;
  }
  ctx.cache?.set(key, rows);
  return rows;
}
async function cardsByName(ctx: LinkContext, setIds: number[], p: LinkProduct): Promise<LinkCard[]> {
  if (!setIds.length) return [];
  const key = `s:${setIds.join(",")}`;
  let rows = ctx.cache?.get(key);
  if (!rows) {
    rows = [];
    for (const id of setIds.slice(0, 6)) {
      const { data, error } = await ctx.db.from("tcg_cards").select(CARD_FIELDS).eq("set_id", id).limit(1000);
      if (error) throw new Error(error.message);
      rows.push(...((data ?? []) as LinkCard[]));
    }
    ctx.cache?.set(key, rows);
  }
  return rows.filter((c) => (namesMatch(p, c, ctx.dex) || bestSimilarity(p, c) >= 0.8) && !nameIsWrong(p, c, ctx.dex));
}
/** Linked cards for many products at once (a recheck of all products would otherwise ask once per product). */
export async function prefetchCards(ctx: LinkContext, ids: number[]) {
  ctx.cards ??= new Map();
  const want = [...new Set(ids)].filter((id) => !ctx.cards!.has(id));
  for (let i = 0; i < want.length; i += 200) {
    const { data, error } = await ctx.db.from("tcg_cards").select(CARD_FIELDS).in("id", want.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const c of (data ?? []) as LinkCard[]) ctx.cards.set(c.id, c);
  }
}
export async function fetchCard(db: SupabaseClient, id: number): Promise<LinkCard | null> {
  const { data } = await db.from("tcg_cards").select(CARD_FIELDS).eq("id", id).maybeSingle();
  return (data as LinkCard | null) ?? null;
}

const setLabel = (s: LinkSet) => `${s.name_noctaris || (/[぀-ヿ㐀-鿿가-힯]/.test(s.name) ? s.code ?? s.external_id : s.name)} (${s.code ?? s.external_id}, ${langName(s.lang)})`;

function compare(p: LinkProduct, c: LinkCard, s: LinkSet, dex: DexEntry[] | null): FieldCheck[] {
  const nameOk = namesMatch(p, c, dex);
  const sim = bestSimilarity(p, c);
  const code = s.code ?? s.external_id;
  const codeOk = codeVariants(p.set_code, p.card_language).some((v) => v === n(s.code) || v === n(s.external_id));
  const setNameOk = !!p.set_name && [s.name, s.name_noctaris, ...Object.values(s.names ?? {})].some((x) => x && n(x) === n(p.set_name));
  const numOk = sameNumber(p.card_number, c.number);
  const total = parseNumber(p.card_number)?.total;
  const lang = regionsFor(p.game, p.card_language);
  const langOk = lang.some((r) => r.region === s.region && r.langs.includes(s.lang));
  return [
    { field: "Card name", product: productName(p) || "—", card: cardEnglishName(c), state: !productName(p) ? "missing" : nameOk ? (fold(productName(p)) === fold(cardEnglishName(c)) ? "same" : "equivalent") : "differs", blocking: !nameOk && nameCheckable(c), ...(nameOk || sim < 0.75 ? {} : { card: `${cardEnglishName(c)} (similar spelling)` }) },
    { field: "Set", product: p.set_name || "—", card: s.name_noctaris || s.name, state: !p.set_name ? "missing" : setNameOk ? "same" : codeOk ? "equivalent" : "differs", blocking: !setNameOk && !codeOk },
    { field: "Set code", product: p.set_code || "—", card: code ?? "—", state: !p.set_code ? "missing" : codeOk ? (n(p.set_code) === n(code) ? "same" : "equivalent") : "differs", blocking: false },
    { field: "Collector number", product: p.card_number || "—", card: c.number ? (total ? `${c.number}` : c.number) : "—", state: !p.card_number ? "missing" : numOk ? (p.card_number === c.number ? "same" : "equivalent") : "differs", blocking: !numOk },
    { field: "Language", product: p.card_language || "—", card: langName(s.lang), state: langOk ? "same" : "differs", blocking: !langOk },
    { field: "Rarity", product: p.rarity || "—", card: c.rarity || "—", state: !p.rarity ? "missing" : !c.rarity || fold(p.rarity) === fold(c.rarity) ? "same" : "info", blocking: false },
    { field: "Variant", product: p.variant || "—", card: "printing of this number", state: "info", blocking: false },
  ];
}
function suggestion(p: LinkProduct, c: LinkCard, s: LinkSet, level: Level, dex: DexEntry[] | null): Suggestion {
  const fields = compare(p, c, s, dex);
  return { card: c, set: s, level, fields, matching: fields.filter((f) => f.state === "same" || f.state === "equivalent").map((f) => f.field), conflicting: fields.filter((f) => f.state === "differs").map((f) => f.field) };
}
function correctionsFor(p: LinkProduct, c: LinkCard, s: LinkSet): Correction[] {
  const out: Correction[] = [];
  const setName = s.name_noctaris || s.name;
  if (!p.set_name || (n(p.set_name) !== n(s.name) && n(p.set_name) !== n(s.name_noctaris) && !Object.values(s.names ?? {}).some((x) => n(x) === n(p.set_name))))
    if (!/[぀-ヿ㐀-鿿가-힯]/.test(setName)) out.push({ field: "set_name", label: "Set", from: p.set_name, to: setName, setId: s.id });
  const code = s.code ?? s.external_id;
  if (code && !codeVariants(p.set_code, p.card_language).some((v) => v === n(s.code) || v === n(s.external_id))) out.push({ field: "set_code", label: "Set code", from: p.set_code, to: code, setId: s.id });
  if (c.number && !sameNumber(p.card_number, c.number)) out.push({ field: "card_number", label: "Collector number", from: p.card_number, to: c.number });
  const en = cardEnglishName(c);
  if (en && !/[぀-ヿ㐀-鿿가-힯]/.test(en) && (!p.name_en || fold(cleanCardName(p.name_en)) !== fold(cleanCardName(en)))) out.push({ field: "name_en", label: "English name", from: p.name_en, to: en });
  if (!p.rarity && c.rarity) out.push({ field: "rarity", label: "Rarity", from: null, to: c.rarity });
  return out;
}

/** Which sets the product's set code / set name point to – in the product's language and in all others. */
export function setsFor(p: LinkProduct, all: LinkSet[]) {
  const codes = codeVariants(p.set_code, p.card_language);
  const name = p.set_name && !EMPTY_SET.test(p.set_name.trim()) ? n(p.set_name) : "";
  // set code + language decide: PokéWallet master list and saved aliases (same language group only)
  const aliased = new Set([...aliasSetIds(p.game, p.set_code, p.card_language), ...(p.game === "pokemon" ? setIdsForPwCode(p.set_code, p.card_language) : [])]);
  // One Piece: the card database merges some sets ("OP14-EB04" = The Azure Sea's Seven + Egghead Crisis EB04),
  // so the code "EB04" or "OP-14" in the Excel is one part of that set code (owner, 29 Dec 2026).
  const pre = p.game === "onepiece" ? opPrefix(p.set_code) : null;
  const opPart = (s: LinkSet) => !!pre && [s.code, s.external_id].some((c) => (c ?? "").split(/[\s-]+/).some((x) => opPrefix(x.replace(/^([a-z]+)(\d)/i, "$1-$2")) === pre));
  const hit = (s: LinkSet) => s.game === p.game && (aliased.has(s.id) || codes.some((v) => v === n(s.code) || v === n(s.external_id)) || opPart(s) || (!!name && [s.name, s.name_noctaris, ...Object.values(s.names ?? {})].some((x) => x && n(x) === name)));
  const regions = regionsFor(p.game, p.card_language);
  const inLang = (s: LinkSet) => regions.some((r) => r.region === s.region && r.langs.includes(s.lang));
  let any = all.filter(hit);
  // other games: set name typed a little differently ("Spiritforge" = "Spiritforged"), only when one set fits
  if (!any.length && p.game !== "pokemon") { const loose = looseSetName(p.set_name, all.filter((s) => s.game === p.game)) ?? looseSetName(p.set_code, all.filter((s) => s.game === p.game)); if (loose) any = [loose]; }
  const own = any.filter(inLang);
  // Sister sets with the same official code ("30th Celebration" + "30th Classic Collection" = 30C) or a sub-set code ("CRZ:GG").
  const codes2 = new Set(own.map((s) => s.code).filter(Boolean) as string[]);
  for (const s of all) if (s.game === p.game && inLang(s) && !own.includes(s) && s.code && [...codes2].some((c) => s.code === c || s.code!.startsWith(c + ":"))) own.push(s);
  return { own, other: any.filter((s) => !inLang(s)), pool: all.filter((s) => s.game === p.game && inLang(s)) };
}

/** "043/192" but the set has 183 cards: look for sets of this language whose printed total is 192 and hold this card. */
async function bySetTotal(p: LinkProduct, ctx: LinkContext, pool: LinkSet[], exclude: number[]): Promise<Suggestion[]> {
  const total = Number(/^\d+$/.test(parseNumber(p.card_number)?.total ?? "") ? parseNumber(p.card_number)!.total : NaN);
  if (!total) return [];
  const cand = pool.filter((s) => !exclude.includes(s.id) && (s.card_count_official === total)).slice(0, 25);
  if (!cand.length) return [];
  const cards = await cardsByNumber(ctx, cand.map((s) => s.id), p.card_number, p.game);
  return cards.filter((c) => namesMatch(p, c, ctx.dex) || bestSimilarity(p, c) >= 0.8).slice(0, 4).map((c) => suggestion(p, c, cand.find((s) => s.id === c.set_id)!, "otherSet", ctx.dex));
}
const isSubset = (s: LinkSet, own: LinkSet[]) => own.length > 1 && (s.card_count_total ?? 999) <= 60 && own.some((o) => o.id !== s.id && (o.card_count_total ?? 0) > (s.card_count_total ?? 0));

export async function diagnose(p: LinkProduct, ctx: LinkContext): Promise<Diagnosis> {
  const base = { product: p, sets: [] as LinkSet[], suggestions: [] as Suggestion[], corrections: [] as Correction[] };
  if (p.card_id) {
    const c = ctx.cards?.get(p.card_id) ?? await fetchCard(ctx.db, p.card_id);
    const s = c ? ctx.sets.find((x) => x.id === c.set_id) : undefined;
    if (c && s) {
      // Pokémon: set code + language decide too – a Japanese card must not sit on an English set (or the other way
      // round), and a product whose set code points to another set is linked wrongly.
      const pk = p.game === "pokemon";
      const wrongLang = pk && !!p.card_language && setGroup(s) !== langGroup(p.card_language);
      const { own } = setsFor(p, ctx.sets);
      const wrongSet = pk && !wrongLang && own.length > 0 && !own.some((o) => o.id === s.id);
      // The linked card must show the same card. Sure only when the Pokémon differ (Wobbuffet ≠ Meowth, Kingdra ≠ Seadra);
      // trainer and item names are often translated freely ("Nemona's Rucksack" = "Nemona's Backpack"), so for them a link
      // counts as wrong only when another card of the set fits the name exactly.
      const wrongName = speciesConflict(p, c, ctx.dex);
      let otherCard = false;
      if (!wrongName && !wrongLang && !wrongSet && nameIsWrong(p, c, ctx.dex)) {
        const alt = await diagnose({ ...p, card_id: null }, ctx);
        otherCard = alt.state === "auto" && alt.suggestions[0]?.card.id !== c.id;
      }
      if (wrongName || otherCard || wrongLang || wrongSet) {
        const fresh = await diagnose({ ...p, card_id: null }, ctx);
        const why = wrongName || otherCard ? `the product is ${productName(p)}` : wrongLang ? `the product is a ${p.card_language} card` : `the product is set ${p.set_code ?? p.set_name}`;
        return {
          ...fresh, state: "wrong", linked: c, wrongName,
          summary: `Linked to ${cardEnglishName(c)} #${c.number} in ${setLabel(s)}, but ${why}. ${fresh.state === "auto" ? `The correct card is ${cardEnglishName(fresh.suggestions[0].card)} #${fresh.suggestions[0].card.number} in ${setLabel(fresh.suggestions[0].set)}.` : fresh.summary}`,
          reasons: [wrongName ? "The linked card shows another Pokémon – its picture is a different card." : otherCard ? "Another card of the set has exactly this name." : wrongLang ? "Card language and set language differ." : "Set code of the product points to another set.", ...fresh.reasons],
          fix: fresh.state === "auto" ? "Relink to the correct card (Link verified matches does it)." : wrongName ? `Unlink (the wrong picture disappears), then: ${fresh.fix}` : `Unlink, then: ${fresh.fix}`,
        };
      }
    }
    return { ...base, state: "linked", linked: c, summary: c ? `Linked to ${cardEnglishName(c)} #${c.number}.` : "Linked card no longer exists.", reasons: [], fix: c ? "" : "Unlink and link the correct card." };
  }
  // One Piece DON!! cards are in none of the free card databases (checked 30 Dec 2026: 0 in EB03 and every other
  // set) – so no link is possible. Not an error in the Excel: the product needs its own photo instead.
  if (p.game === "onepiece" && /^\s*don\s*!!\s*$/i.test(p.name_en ?? p.name_de ?? ""))
    return { ...base, state: "nocatalogue", summary: "DON!! cards are not in the card database (no free source has them), so they can't be linked.", reasons: ["The One Piece card database has no DON!! cards."], fix: "Nothing to fix – upload your own photo of this DON!! card (Admin → Bulk photos or the product)." };
  if (!CATALOGUE_GAMES.includes(p.game))
    return { ...base, state: "nocatalogue", summary: `There is no card database for ${p.game} yet, so this product cannot be linked.`, reasons: ["No data source for this game is connected."], fix: "Nothing to fix on the product – it stays unlinked until a card database for this game exists." };
  const hasCode = codeVariants(p.set_code, p.card_language).length > 0;
  const hasSetName = !!p.set_name?.trim() && !EMPTY_SET.test(p.set_name.trim());
  const missing = [!productName(p) && "card name", !hasCode && !hasSetName && "set name or set code", !p.card_number?.trim() && "collector number"].filter(Boolean) as string[];
  if (!p.card_number?.trim() || (!hasCode && !hasSetName)) {
    const unknownWord = !hasCode && !hasSetName && (p.set_name || p.set_code) ? ` (it says “${p.set_name || p.set_code}”)` : "";
    return { ...base, state: "missing", summary: `The product has no ${missing.join(", ")}${unknownWord}.`, reasons: missing.map((m) => `Missing ${m}.`), fix: `Add the ${missing.join(" and ")} in the product, then retry.` };
  }
  if (!parseNumber(p.card_number))
    return { ...base, state: "missing", summary: `The collector number “${p.card_number}” is not a valid card number.`, reasons: ["Collector number has an unexpected format."], fix: "Write the number as printed on the card, e.g. 215/203, TG01 or SWSH180." };

  const { own, other, pool } = setsFor(p, ctx.sets);
  const langs = regionsFor(p.game, p.card_language).flatMap((r) => r.langs).map(langName).join(" / ");
  if (!own.length) {
    // Not in this language: same code/name in another language catalogue?
    const sug: Suggestion[] = [];
    if (other.length) {
      const cards = await cardsByNumber(ctx, other.map((s) => s.id), p.card_number, p.game);
      for (const c of cards.slice(0, 6)) sug.push(suggestion(p, c, other.find((s) => s.id === c.set_id)!, "otherLang", ctx.dex));
      return {
        ...base, state: "noset", sets: other, suggestions: sug,
        summary: `The set ${p.set_code ?? p.set_name} exists in the card database only as ${[...new Set(other.map((s) => langName(s.lang)))].join(", ")} – not as ${langs} (the product's card language is ${p.card_language ?? "not set"}).`,
        reasons: ["The card database has no " + langs + " version of this set.", "Cards of another language are a different printing, so they are not linked."],
        fix: p.card_language ? `If the card language ${p.card_language} is correct, report the missing set (the data source has not delivered it). If the language is wrong, correct it in the product.` : "Set the card language in the product.",
      };
    }
    // Unknown code/name: try number + name across the language pool (only as suggestions)
    const fuzzy = pool.filter((s) => p.set_name && similar(p.set_name, s.name_noctaris || s.name) >= 0.75).slice(0, 5);
    for (const s of fuzzy) {
      for (const c of await cardsByNumber(ctx, [s.id], p.card_number, p.game)) if (namesMatch(p, c, ctx.dex) || bestSimilarity(p, c) >= 0.8) sug.push(suggestion(p, c, s, "otherSet", ctx.dex));
    }
    const corr = sug.length === 1 ? correctionsFor(p, sug[0].card, sug[0].set) : [];
    return {
      ...base, state: "noset", suggestions: sug, corrections: corr,
      summary: sug.length
        ? `The set “${[p.set_code, p.set_name].filter(Boolean).join(" · ")}” does not match an existing set. A matching card was found in ${setLabel(sug[0].set)} with collector number ${sug[0].card.number}.`
        : `No ${langs} set in the card database has the code “${p.set_code ?? "—"}” or the name “${p.set_name ?? "—"}”.`,
      reasons: sug.length ? ["Set name/code is spelled differently from the card database."] : ["Set code and set name are unknown to the card database – either a typo or the set is missing from the catalogue."],
      fix: sug.length ? "Check the suggested card and apply the correction (set name/code)." : "Correct the set code/name (official code, e.g. EVS or SV4a) or report the missing set.",
    };
  }

  const ids = own.map((s) => s.id);
  let byNum = await cardsByNumber(ctx, ids, p.card_number, p.game);
  const setOf = (c: LinkCard) => own.find((s) => s.id === c.set_id)!;
  // One Piece: a merged set holds OP14-025 and EB04-025 – keep the cards whose number starts with the product's set code.
  const pre = p.game === "onepiece" ? opPrefix(p.set_code) : null;
  if (pre && byNum.some((c) => (c.number ?? "").toUpperCase().startsWith(pre + "-"))) byNum = byNum.filter((c) => (c.number ?? "").toUpperCase().startsWith(pre + "-"));
  let agree = byNum.filter((c) => namesMatch(p, c, ctx.dex) && !nameIsWrong(p, c, ctx.dex));
  // One Piece (owner, 29 Dec 2026): the Excel often has a short name ("Demon Aura", "Nefeltari") – set + number already
  // decide, so the name only has to fit word for word. Then the version in "Rarität"/"Variante" picks the print
  // (Alternate Art, SP, Manga …). Unclear version → the admin still chooses.
  let printingNote = "";
  if (p.game !== "pokemon") {
    // Name: short forms and small spelling differences are fine because set + number already match.
    if (!agree.length) agree = byNum.filter((c) => [p.name_en, p.name_de].some((nm) => nm && nameClose(nm, c.name)));
    // Yu-Gi-Oh!: a full number ("LOB-DE001") is unique – German/French names can't be compared with the English list.
    const fullYgo = p.game === "yugioh" && /^[A-Z0-9]{2,5}-[A-Z]{0,2}[A-Z]?\d{2,4}$/i.test(String(p.card_number ?? "").trim());
    if (!agree.length && fullYgo && byNum.length && new Set(byNum.map((c) => cleanCardName(c.name).toLowerCase())).size === 1) agree = byNum;
    if (agree.length > 1) {
      // One Piece / Riftbound: the version is in the name ("(Alternate Art)", "(SP)", "(Signature)" …)
      const left = narrowCards(p.game, { name: productName(p), rarity: p.rarity, variant: p.variant, number: p.card_number, setCode: p.set_code }, agree, () => true);
      if (left.length === 1) { agree = left; printingNote = ` Version from the product (“${[p.card_number, p.rarity, p.variant].filter(Boolean).join(" · ")}”): ${cardPrinting(left[0].name)}${left[0].rarity ? ` · ${left[0].rarity}` : ""}.`; }
    }
    if (agree.length > 1) {
      // Yu-Gi-Oh!: one card per rarity under the same number ("UR" = Ultra Rare)
      const one = pickRarity(p.rarity, agree);
      if (one) { agree = [one]; printingNote = ` Rarity from the product (“${p.rarity}”): ${one.rarity}.`; }
    }
  }
  if (agree.length === 1) {
    const s = setOf(agree[0]);
    return {
      ...base, state: "auto", sets: own, suggestions: [suggestion(p, agree[0], s, "exact", ctx.dex)], corrections: correctionsFor(p, agree[0], s).filter((c) => c.field === "rarity"),
      summary: `Exactly one card fits: ${cardEnglishName(agree[0])} #${agree[0].number} in ${setLabel(s)}.${printingNote}`,
      reasons: ["The card was probably added to the card database after this product was created, or the product was saved before linking existed."],
      fix: "Link it (Retry automatic matching or Link to this card).",
    };
  }
  // Classic Collection (sister set of e.g. 30th Celebration): the product carries the ORIGINAL print number
  // ("UF 108/115"), the database numbers the reprints 1–30 – one card per name, so an exact name is sure.
  if (!agree.length) {
    const classic = own.filter((s) => /classic collection|^cel25c$|^30th-c$/i.test(`${s.name} ${s.name_noctaris ?? ""} ${s.external_id}`));
    if (classic.length) {
      const want = fold(cleanCardName(productName(p)));
      const hits = (await cardsByName(ctx, classic.map((s) => s.id), p)).filter((c) => fold(cleanCardName(cardEnglishName(c))) === want && !nameIsWrong(p, c, ctx.dex));
      if (hits.length === 1) {
        const c = hits[0], s = setOf(c);
        return { ...base, state: "auto", sets: own, suggestions: [suggestion(p, c, s, "exact", ctx.dex)], corrections: [],
          summary: `Classic Collection: ${cardEnglishName(c)} is #${c.number} in ${setLabel(s)} (the product uses the original print number ${p.card_number}).`,
          reasons: ["Classic Collection cards keep their original number; each name exists once in the set."], fix: "Link it (Link verified matches does it)." };
      }
    }
  }
  if (agree.length > 1) {
    const prints = p.game !== "pokemon" && new Set(agree.map((c) => c.set_id)).size === 1;
    const byRarity = new Set(agree.map((c) => cardPrinting(c.name))).size === 1; // Yu-Gi-Oh!: same name, different rarity
    return {
      ...base, state: "multiple", sets: own, suggestions: agree.map((c) => suggestion(p, c, setOf(c), "exact", ctx.dex)),
      summary: prints
        ? `${agree.length} versions of #${agree[0].number} exist (${agree.map((c) => (byRarity ? c.rarity ?? "?" : cardPrinting(c.name))).join(", ")}) and the product does not say which one.`
        : `${agree.length} cards fit set + number + name (e.g. the same number in ${agree.map((c) => setLabel(setOf(c))).join(" and ")}).`,
      reasons: [prints ? (byRarity ? "The product's rarity does not match exactly one of them." : "Rarität/Variante do not name the version (e.g. “SR” + “Full Art”).") : "The set code/name points to more than one set or printing."],
      fix: prints ? (byRarity ? "Choose the card – or write the exact rarity in the Excel (e.g. Ultra Rare, Secret Rare, Quarter Century Secret Rare)." : "Choose the version – or write it in the Excel's “Variante” (Normal, Alternate Art, SP, Manga, Signature …) so the next import links it by itself.") : "Choose the correct printing.",
    };
  }
  if (byNum.length) {
    const checkable = byNum.some(nameCheckable);
    const sims = byNum.map((c) => ({ c, sim: bestSimilarity(p, c) })).sort((a, b) => b.sim - a.sim);
    if (!checkable && byNum.length === 1) {
      const c = byNum[0], s = setOf(c);
      return { ...base, state: "confirm", sets: own, suggestions: [suggestion(p, c, s, "number", ctx.dex)], corrections: [], summary: `One card has this number in ${setLabel(s)}, but its name cannot be compared automatically (no English name in the card database yet).`, reasons: ["Card name could not be checked."], fix: "Compare the picture and confirm the link." };
    }
    const top = sims[0];
    // Maybe the number is wrong: same name elsewhere in the set
    const byName = (await cardsByName(ctx, ids, p)).filter((c) => !byNum.some((x) => x.id === c.id));
    const reprint = byName.filter((c) => isSubset(setOf(c), own) && namesMatch(p, c, ctx.dex));
    if (reprint.length === 1 && top.sim < 0.75) {
      const c = reprint[0], s = setOf(c);
      return { ...base, state: "confirm", sets: own, suggestions: [suggestion(p, c, s, "name", ctx.dex)], corrections: [],
        summary: `This looks like the reprint in ${setLabel(s)}: the product uses the original print number ${p.card_number}, the card database lists it as #${c.number}.`,
        reasons: ["Classic/reprint cards carry their original number, the database numbers them inside the reprint set."], fix: "Compare the picture and confirm the link (the product's number can stay as printed)." };
    }
    const sug = sims.map(({ c }) => suggestion(p, c, setOf(c), "number", ctx.dex));
    const elsewhere = top.sim < 0.75 && !byName.length ? await bySetTotal(p, ctx, pool, ids) : [];
    if (elsewhere.length) {
      return { ...base, state: "conflict", sets: own, suggestions: [...elsewhere, ...sug], corrections: elsewhere.length === 1 ? correctionsFor(p, elsewhere[0].card, elsewhere[0].set) : [],
        summary: `#${top.c.number} in ${setLabel(setOf(top.c))} is “${cardEnglishName(top.c)}”, not “${productName(p)}”. The number ${p.card_number} fits ${elsewhere.map((x) => `${cardEnglishName(x.card)} in ${setLabel(x.set)}`).join(" and ")} – the set is probably wrong.`,
        reasons: ["The set name/code is probably wrong (the printed total belongs to another set)."], fix: "Check the suggested card and apply the set correction." };
    }
    for (const c of byName.slice(0, 4)) sug.push(suggestion(p, c, setOf(c), "name", ctx.dex));
    const mech = (x: string) => (/\b(vmax|vstar|v union|gx|ex|v|break|lv x|prime|legend|tag team)\s*$/i.exec(fold(cleanCardName(x)).trim())?.[1] ?? "");
    const mechDiffers = mech(productName(p)) !== mech(cardEnglishName(top.c));
    const typo = top.sim >= 0.75 && !mechDiffers;
    return {
      ...base, state: "conflict", sets: own, suggestions: sug,
      corrections: (typo || (mechDiffers && top.sim >= 0.6)) && byNum.length === 1 ? correctionsFor(p, top.c, setOf(top.c)) : byName.length === 1 ? correctionsFor(p, byName[0], setOf(byName[0])) : [],
      summary: mechDiffers && top.sim >= 0.6
        ? `#${top.c.number} in ${setLabel(setOf(top.c))} is “${cardEnglishName(top.c)}” – the product says “${productName(p)}”. The card type (ex / V / VMAX …) differs, so this is either a different card or the product name is incomplete.`
        : typo
        ? `#${top.c.number} in ${setLabel(setOf(top.c))} is “${cardEnglishName(top.c)}” – the product says “${productName(p)}”. This looks like a spelling difference.`
        : `#${top.c.number} in ${setLabel(setOf(top.c))} is “${cardEnglishName(top.c)}”, not “${productName(p)}”.` + (byName.length ? ` “${cardEnglishName(byName[0])}” in this set has #${byName[0].number}.` : ""),
      reasons: mechDiffers && top.sim >= 0.6 ? ["Card type (ex / V / VMAX …) in the name differs."] : typo ? ["Card name is spelled differently."] : byName.length ? ["The collector number is probably wrong."] : ["Name and number do not belong to the same card."],
      fix: (typo || (mechDiffers && top.sim >= 0.6)) ? "Check the picture; if it is the same card, link it and apply the name correction." : byName.length ? "Check the suggested card and correct the collector number." : "Check the card in hand: correct the name or the number.",
    };
  }
  // Number not in the set
  const s0 = own[0];
  const byName = await cardsByName(ctx, ids, p);
  const reprint = byName.filter((c) => isSubset(setOf(c), own) && namesMatch(p, c, ctx.dex));
  if (reprint.length === 1) {
    const c = reprint[0], s = setOf(c);
    // Classic Collection: one card per name, the product uses the original print number → sure.
    if (/classic collection|^cel25c$|^30th-c$/i.test(`${s.name} ${s.name_noctaris ?? ""} ${s.external_id}`) && !nameIsWrong(p, c, ctx.dex) &&
        fold(cleanCardName(productName(p))) === fold(cleanCardName(cardEnglishName(c))))
      return { ...base, state: "auto", sets: own, suggestions: [suggestion(p, c, s, "exact", ctx.dex)], corrections: [],
        summary: `Classic Collection: ${cardEnglishName(c)} is #${c.number} in ${setLabel(s)} (the product uses the original print number ${p.card_number}).`,
        reasons: ["Classic Collection cards keep their original number; each name exists once in the set."], fix: "Link it (Link verified matches does it)." };
    return { ...base, state: "confirm", sets: own, suggestions: [suggestion(p, c, s, "name", ctx.dex)], corrections: [],
      summary: `This looks like the reprint in ${setLabel(s)}: the product uses the original print number ${p.card_number}, the card database lists it as #${c.number}.`,
      reasons: ["Classic/reprint cards carry their original number, the database numbers them inside the reprint set."], fix: "Compare the picture and confirm the link." };
  }
  const elsewhere = byName.length ? [] : await bySetTotal(p, ctx, pool, ids);
  if (elsewhere.length) {
    return { ...base, state: "notfound", sets: own, suggestions: elsewhere, corrections: elsewhere.length === 1 ? correctionsFor(p, elsewhere[0].card, elsewhere[0].set) : [],
      summary: `${setLabel(own[0])} has no card ${p.card_number}, but ${elsewhere.map((x) => `${setLabel(x.set)} has ${cardEnglishName(x.card)} #${x.card.number}`).join(" and ")} – the set is probably wrong.`,
      reasons: ["The set name/code is probably wrong (the printed total belongs to another set)."], fix: "Check the suggested card and apply the set correction." };
  }
  const sug = byName.slice(0, 6).map((c) => suggestion(p, c, setOf(c), "name", ctx.dex));
  if (other.length) for (const c of (await cardsByNumber(ctx, other.map((s) => s.id), p.card_number, p.game)).slice(0, 3)) sug.push(suggestion(p, c, other.find((s) => s.id === c.set_id)!, "otherLang", ctx.dex));
  const count = own.reduce((a, s) => a + (s.card_count_total ?? 0), 0);
  const biggerOther = other.filter((s) => (s.card_count_total ?? 0) > count);
  const num = parseNumber(p.card_number);
  return {
    ...base, state: "notfound", sets: own, suggestions: sug, corrections: byName.length === 1 ? correctionsFor(p, byName[0], setOf(byName[0])) : [],
    summary: (Number(num?.num) > count && count > 0 && !byName.length
      ? `Our card database only has ${count} cards of ${setLabel(s0)}, card ${num?.num ?? p.card_number} is not there yet (secret/shiny cards are often missing in our main source). It is loaded from CardCorpus or PokéWallet – then it links automatically.`
      : `${setLabel(s0)} has ${count} cards in the card database, but none with number ${num?.num ?? p.card_number}.`) + (biggerOther.length ? ` The ${biggerOther.map((s) => langName(s.lang)).join("/")} version has ${biggerOther[0].card_count_total} cards – the ${langs} list is probably incomplete (e.g. secret rares missing).` : ""),
    reasons: byName.length ? ["The collector number is probably wrong (a card with this name exists in the set)."] : ["The card is missing from the card database (the data source has not delivered it yet), or the number is wrong."],
    fix: byName.length ? "Check the suggested card and correct the number." : Number(num?.num) > count && count > 0 ? "Click “Load missing cards” (CardCorpus, free) – or wait for the hourly PokéWallet job." : "Check the number on the card. If it is correct, report the missing card – it will link once the data source adds it.",
  };
}

/** Search the card database by name / set / number (manual linking). */
export async function searchCatalogue(ctx: LinkContext, game: string, q: { name: string; set: string; number: string; lang: string | null }): Promise<{ card: LinkCard; set: LinkSet }[]> {
  const regions = regionsFor(game, q.lang);
  let sets = ctx.sets.filter((s) => s.game === game && (!q.lang || regions.some((r) => r.region === s.region && r.langs.includes(s.lang))));
  if (q.set.trim()) {
    const codes = codeVariants(q.set, q.lang);
    const t = fold(q.set).trim();
    sets = sets.filter((s) => codes.some((v) => v === n(s.code) || v === n(s.external_id)) || [s.name, s.name_noctaris, ...Object.values(s.names ?? {})].some((x) => x && fold(x).includes(t)));
  }
  if (!sets.length) return [];
  let query = ctx.db.from("tcg_cards").select(CARD_FIELDS).in("set_id", sets.slice(0, 80).map((s) => s.id)).limit(60);
  const nums = numberVariants(q.number);
  if (nums.length) query = query.in("number", nums);
  const name = q.name.trim().replace(/[%,()]/g, " ").slice(0, 60);
  if (name) query = query.or(ilikeOr(["name", "names->>en", "names->>de", "names->>fr"], name));
  if (!nums.length && !name) return [];
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as LinkCard[]).map((c) => ({ card: c, set: sets.find((s) => s.id === c.set_id)! })).filter((x) => x.set);
}

// ─── Picture language rules ─────────────────────────────────────────────────────────────────────────────
// The physical card language never changes; only the PICTURE may come from another language:
//   EN/DE/FR/IT/ES/PT …  → English picture (our European catalogue is English – nothing to do)
//   JP                   → Japanese picture
//   KO, TH, ID …         → Japanese picture of the same card (reference)
//   ZH (simpl./trad.)    → Chinese picture, else the Japanese picture of the same card (reference)
// A reference is only taken when the Japanese card is SURE: same set code, collector number and name.
export const PICTURE_RULES: { languages: string; picture: string; fallback: string }[] = [
  { languages: "English, German, French, Italian, Spanish, Portuguese …", picture: "English", fallback: "–" },
  { languages: "Japanese", picture: "Japanese", fallback: "–" },
  { languages: "Korean, Thai, Indonesian …", picture: "Japanese", fallback: "–" },
  { languages: "Chinese (simplified / traditional)", picture: "Chinese", fallback: "Japanese" },
];
/** Card languages whose picture may come from the Japanese card when their own printing is missing. */
export function usesJapaneseReference(cardLanguage: string | null | undefined) {
  const g = langGroup(cardLanguage);
  return g === "kor" || g === "tha" || g === "ind" || g === "chn";
}
/** The sure Japanese card with the same artwork (same set code + number + name), or null. Never a guess. */
export async function findReference(p: LinkProduct, ctx: LinkContext): Promise<Suggestion | null> {
  if (p.game !== "pokemon" || !usesJapaneseReference(p.card_language)) return null;
  const d = await diagnose({ ...p, card_id: null, card_language: "JP" }, ctx);
  return d.state === "auto" ? d.suggestions[0] ?? null : null;
}
/** Set or clear the reference picture (needs shop23.sql). Price, stock and language stay. */
export async function setReference(db: SupabaseClient, productId: string, cardId: number | null) {
  const { error } = await db.from("products").update({ ref_card_id: cardId }).eq("id", productId);
  if (error) throw new Error(/ref_card_id/.test(error.message) ? "Run shop23.sql in Supabase first." : error.message);
}
/** Current reference pictures of some products (empty before shop23.sql). */
export async function loadReferences(db: SupabaseClient, ids: string[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("products").select("id,ref_card_id").in("id", ids.slice(i, i + 200));
    if (error) return out;
    for (const r of (data ?? []) as { id: string; ref_card_id: number | null }[]) out.set(r.id, r.ref_card_id);
  }
  return out;
}

export async function linkProduct(db: SupabaseClient, productId: string, cardId: number, auto = false, expect?: { price_cents: number; stock: number }) {
  const { data, error } = await db.rpc("admin_link_product", { p_product: productId, p_card: cardId, p_auto: auto });
  if (error) throw new Error(/function .* does not exist|PGRST202/.test(error.message) ? "Run shop18.sql in Supabase first." : error.message);
  const row = (data as { price_cents: number; stock: number }[] | null)?.[0];
  if (expect && row && (row.price_cents !== expect.price_cents || row.stock !== expect.stock)) throw new Error("Price or stock changed during linking – please reload.");
  // Linked by hand → locked: imports and rechecks keep it (needs shop25.sql; without it nothing is locked).
  if (!auto) await setLinkLock(db, productId, cardId);
}
/** Lock (cardId) or unlock (null) a hand-made card link. Silently does nothing before shop25.sql. */
export async function setLinkLock(db: SupabaseClient, productId: string, cardId: number | null) {
  await db.from("link_checks").upsert({ product_id: productId, card_id: cardId, state: cardId ? "linked" : "unlinked", action: "ok", summary: cardId ? "Linked by hand – locked" : "Unlocked", source: "manual", checked_at: new Date().toISOString(), locked: !!cardId }, { onConflict: "product_id" });
}
/** Hand-made (locked) card links of these products: product id → card id. Empty before shop25.sql. */
export async function loadLinkLocks(db: SupabaseClient, ids: string[]) {
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await db.from("link_checks").select("product_id,card_id").eq("locked", true).in("product_id", ids.slice(i, i + 300));
    if (error) return out;
    for (const r of (data ?? []) as { product_id: string; card_id: number | null }[]) if (r.card_id) out.set(r.product_id, r.card_id);
  }
  return out;
}
export async function unlinkProduct(db: SupabaseClient, productId: string, byHand = false) {
  const { error } = await db.rpc("admin_unlink_product", { p_product: productId });
  if (error) throw new Error(error.message);
  if (byHand) await setLinkLock(db, productId, null);
}
export async function applyCorrections(db: SupabaseClient, productId: string, changes: Correction[]) {
  if (!changes.length) return;
  const patch: Record<string, string> = {};
  for (const c of changes) patch[c.field] = c.to;
  const { error } = await db.from("products").update(patch).eq("id", productId);
  if (error) throw new Error(error.message);
}
export async function reportMissing(db: SupabaseClient, p: LinkProduct, reason: string, note: string) {
  const { error } = await db.from("catalog_reports").insert({ product_id: p.id, game: p.game, set_text: [p.set_code, p.set_name].filter(Boolean).join(" · "), number: p.card_number, name: productName(p), lang: p.card_language, reason, note: note.slice(0, 500) });
  if (error && !/duplicate/.test(error.message)) throw new Error(/catalog_reports/.test(error.message) ? "Run shop18.sql in Supabase first." : error.message);
}

/** Stocked singles without a card link (same rule as the Card pictures statistic). */
export async function loadUnlinked(db: SupabaseClient): Promise<LinkProduct[]> {
  const out: LinkProduct[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("products").select(PRODUCT_FIELDS).eq("kind", "single").eq("status", "active").gt("stock", 0).is("card_id", null).order("game").order("set_code").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as LinkProduct[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
