import { pokedexNow } from "./pokedex";
import { displayCardName, displaySetName } from "../lib/displayName";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Lang } from "../lib/i18n";

export type TcgGame = "pokemon" | "yugioh" | "onepiece" | "magic" | "lorcana" | "digimon" | "riftbound";
export const TCG_GAMES: TcgGame[] = ["pokemon", "yugioh", "onepiece", "magic", "riftbound"];
export type Region = "eu" | "as" | "global";
export const AS_LANGS = ["ja", "zh-tw", "zh-cn", "ko", "id", "th"] as const;

export type GameStats = {
  id: TcgGame;
  name: string;
  source: string;
  source_url: string;
  price_note: string | null;
  set_count: number;
  card_count: number;
  last_sync: string | null;
};

export type TcgSet = {
  id: number;
  game: TcgGame;
  region: Region;
  lang: string;
  external_id: string;
  code: string | null;
  name: string;
  names: Record<string, string>;
  /** English name of an Asian set from the Noctaris Excel (labelled "Name von Noctaris"). */
  name_noctaris?: string | null;
  series: string | null;
  release_date: string | null;
  card_count_official: number | null;
  card_count_total: number | null;
  cards_available: number;
  logo_url: string | null;
  symbol_url: string | null;
  synced_at: string;
};

export type TcgCard = {
  id: number;
  set_id: number;
  game: TcgGame;
  external_id: string;
  number: string | null;
  number_sort: number | null;
  name: string;
  names: Record<string, string>;
  rarity: string | null;
  category: string | null;
  image_small: string | null;
  image_large: string | null;
  /** Where the image comes from when it is not the database's own image (e.g. "lang:ja", "pokemontcg", "admin"). */
  image_note?: string | null;
  details: Record<string, unknown>;
  eur_market: number | null;
  eur_low: number | null;
  eur_avg: number | null;
  eur_foil: number | null;
  converted: boolean | null;
  price_scope: "printing" | "card_name" | null;
  original_currency: string | null;
  price_source: string | null;
  price_updated_at: string | null;
};

export type PriceRow = {
  card_id: number;
  source: string;
  eur_market: number | null;
  eur_low: number | null;
  eur_avg: number | null;
  eur_foil: number | null;
  original_currency: string;
  original_market: number | null;
  fx_rate: number | null;
  converted: boolean;
  scope: "printing" | "card_name";
  source_updated_at: string | null;
  fetched_at: string;
};

/**
 * Name in the website language where the data has one (Pokémon EU names from TCGdex,
 * Pokémon AS species names from PokéAPI), otherwise the source name.
 */
export function localName(row: { name: string; names?: Record<string, string>; name_noctaris?: string | null }, lang: Lang) {
  // Shown names never use Japanese/Korean/Chinese characters (central rules in lib/displayName).
  if ("name_noctaris" in row) return displaySetName(row, lang);
  return displayCardName(row.names?.[lang] || row.name, pokedexNow(), row.names);
}

/** Pokémon AS card: original language, and whether a reliable translated name exists. */
export function asNameInfo(card: { name: string; names?: Record<string, string>; details?: Record<string, unknown> }, lang: Lang) {
  const orig = typeof card.details?.orig_lang === "string" ? (card.details.orig_lang as string) : null;
  if (!orig) return null;
  return { origLang: orig, original: card.name, translated: !!(card.names?.[lang] || card.names?.en) };
}

/** A set is complete only if every card the source lists is in our database. */
export function setCompleteness(s: TcgSet): "complete" | "partial" | "unknown" {
  const expected = s.card_count_total ?? s.card_count_official;
  if (!expected) return "unknown";
  return s.cards_available >= expected ? "complete" : "partial";
}

const SET_FIELDS =
  "id,game,region,lang,external_id,code,name,names,name_noctaris,series,release_date,card_count_official,card_count_total,cards_available,logo_url,symbol_url,synced_at";

export async function fetchGameStats(db: SupabaseClient): Promise<GameStats[]> {
  const { data, error } = await db.from("tcg_game_stats").select("*").order("sort");
  if (error) throw error;
  return data as GameStats[];
}

/** All sets of one game/region/lang (≤ ~1100 rows, filtered client-side). */
export async function fetchSets(db: SupabaseClient, game: TcgGame, region: Region, lang: string): Promise<TcgSet[]> {
  const out: TcgSet[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("tcg_sets")
      .select(SET_FIELDS)
      .eq("game", game)
      .eq("region", region)
      .eq("lang", lang)
      .order("release_date", { ascending: false, nullsFirst: false })
      .range(from, from + 999);
    if (error) throw error;
    out.push(...(data as TcgSet[]));
    if (data.length < 1000) break;
  }
  return out;
}

export async function fetchSet(db: SupabaseClient, id: number): Promise<TcgSet | null> {
  const { data, error } = await db.from("tcg_sets").select(SET_FIELDS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as TcgSet | null;
}

export async function fetchSetCards(db: SupabaseClient, setId: number): Promise<TcgCard[]> {
  const out: TcgCard[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("tcg_card_list")
      .select("*")
      .eq("set_id", setId)
      .order("number_sort", { ascending: true, nullsFirst: false })
      .order("number")
      .range(from, from + 999);
    if (error) throw error;
    out.push(...(data as TcgCard[]));
    if (data.length < 1000) break;
  }
  return out;
}

export async function fetchCard(db: SupabaseClient, id: number) {
  // Market prices are not used anywhere (owner decision 10 Dec 2026) – only our own shop prices.
  const { data: card, error } = await db.from("tcg_card_list").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!card) return null;
  const set = await fetchSet(db, (card as TcgCard).set_id);
  return {
    card: card as TcgCard,
    set,
    price: null as PriceRow | null,
    history: [] as { week: string; eur_market: number | null; converted: boolean }[],
  };
}

// ─── Collection ──────────────────────────────────────────────────
export type Condition = "MT" | "NM" | "EX" | "GD" | "LP" | "PL" | "PO";
export const CONDITIONS: Condition[] = ["MT", "NM", "EX", "GD", "LP", "PL", "PO"];

/** lang = physical card language ("en", "de", "ja" …); "" = not known (entries from before languages were saved). */
export type CollectionItem = { card_id: number; condition: Condition; foil: boolean; quantity: number; lang: string };

export async function fetchMyItemsForCards(db: SupabaseClient, cardIds: number[]) {
  if (!cardIds.length) return { items: [] as CollectionItem[], wants: new Set<number>() };
  const items: CollectionItem[] = [];
  const wants = new Set<number>();
  for (let i = 0; i < cardIds.length; i += 300) {
    const chunk = cardIds.slice(i, i + 300);
    const [a, b] = await Promise.all([
      db.from("collection_items").select("card_id,condition,foil,quantity,lang").in("card_id", chunk),
      db.from("collection_wants").select("card_id").in("card_id", chunk),
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    items.push(...(a.data as CollectionItem[]));
    (b.data as { card_id: number }[]).forEach((w) => wants.add(w.card_id));
  }
  return { items, wants };
}

/** Set quantity for one card/condition/foil. 0 removes the row. */
export async function setQuantity(db: SupabaseClient, userId: string, item: CollectionItem) {
  if (item.quantity <= 0) {
    const { error } = await db
      .from("collection_items")
      .delete()
      .match({ user_id: userId, card_id: item.card_id, condition: item.condition, foil: item.foil, lang: item.lang ?? "" });
    if (error) throw error;
    return;
  }
  const { error } = await db
    .from("collection_items")
    .upsert({ user_id: userId, ...item, lang: item.lang ?? "", updated_at: new Date().toISOString() }, { onConflict: "user_id,card_id,condition,foil,lang" });
  if (error) throw error;
}

export async function setWanted(db: SupabaseClient, userId: string, cardId: number, wanted: boolean) {
  const q = wanted
    ? db.from("collection_wants").upsert({ user_id: userId, card_id: cardId }, { onConflict: "user_id,card_id" })
    : db.from("collection_wants").delete().match({ user_id: userId, card_id: cardId });
  const { error } = await q;
  if (error) throw error;
}

export type CollectionEntry = CollectionItem & { card: TcgCard & { set: Pick<TcgSet, "id" | "name" | "names" | "game" | "region" | "lang" | "cards_available"> } };

const EMBED =
  "card:tcg_cards!inner(*,set:tcg_sets!inner(id,name,names,name_noctaris,game,region,lang,cards_available))";

type RawCard = Omit<TcgCard, "eur_market" | "eur_low" | "eur_avg" | "eur_foil" | "converted" | "price_scope" | "original_currency" | "price_source" | "price_updated_at"> & {
  set: CollectionEntry["card"]["set"];
  price?: null; // market prices are no longer loaded
};

/** Flatten the embedded price into the same shape the set pages use. */
function flatten(raw: RawCard): CollectionEntry["card"] {
  const { price: _unused, ...rest } = raw;
  return {
    ...rest,
    eur_market: null, eur_low: null, eur_avg: null, eur_foil: null, converted: null,
    price_scope: null, original_currency: null, price_source: null, price_updated_at: null,
  };
}

/** Whole collection of the signed-in user with card, set and price. */
export async function fetchMyCollection(db: SupabaseClient) {
  const [items, wants] = await Promise.all([
    db.from("collection_items").select(`card_id,condition,foil,quantity,lang,${EMBED}`).limit(5000),
    db.from("collection_wants").select(`card_id,${EMBED}`).limit(5000),
  ]);
  if (items.error) throw items.error;
  if (wants.error) throw wants.error;
  type Row = { card_id: number; condition: Condition; foil: boolean; quantity: number; card: RawCard };
  return {
    items: (items.data as unknown as Row[]).map((r) => ({ ...r, card: flatten(r.card) })) as CollectionEntry[],
    wants: (wants.data as unknown as { card_id: number; card: RawCard }[]).map((r) => ({ card_id: r.card_id, card: flatten(r.card) })),
  };
}

// ─── Featured cards (home banner) ─────────────────────────────────
export type FeaturedCard = { id: number; card_id: number; position: number; visible: boolean; card: Pick<TcgCard, "id" | "name" | "names" | "number" | "rarity" | "image_small" | "image_large"> & { set: Pick<TcgSet, "id" | "name" | "names" | "name_noctaris"> } };

export async function fetchFeatured(db: SupabaseClient, all = false): Promise<FeaturedCard[]> {
  let q = db
    .from("featured_cards")
    .select("id,card_id,position,visible,card:tcg_cards!inner(id,name,names,number,rarity,image_small,image_large,set:tcg_sets!inner(id,name,names,name_noctaris))")
    .order("position")
    .order("id");
  if (!all) q = q.eq("visible", true);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as FeaturedCard[];
}

/** Gold cards (Hyper Rare) are never shown in the banner. */
export const isGold = (rarity: string | null | undefined) => /hyper|gold/i.test(rarity ?? "");

export type HeroCard = { id: number | null; to: string; src: string; alt: string };

/**
 * Banner slots the admin set by hand: position (1–3) → card (links to its product page when we sell it).
 * A picked card without a picture is kept (src "") so the banner shows a neutral placeholder in its place –
 * never another card. `null` = the slots could not be read (network error / before shop34.sql).
 */
export async function featuredSlots(db: SupabaseClient): Promise<Map<number, HeroCard> | null> {
  const out = new Map<number, HeroCard>();
  const { data, error } = await db.from("featured_slots").select("position,card:tcg_cards!inner(id,name,image_small,image_large)");
  if (error) return null;
  type R = { position: number; card: { id: number; name: string; image_small: string | null; image_large: string | null } };
  const rows = (data ?? []) as unknown as R[];
  if (!rows.length) return out;
  const { data: prods } = await db.from("products").select("slug,card_id,stock").in("card_id", rows.map((r) => r.card.id)).neq("status", "draft").order("stock", { ascending: false });
  const slug = new Map<number, string>();
  for (const p of (prods ?? []) as { slug: string; card_id: number }[]) if (!slug.has(p.card_id)) slug.set(p.card_id, p.slug);
  for (const r of rows) {
    out.set(r.position, { id: r.card.id, to: slug.has(r.card.id) ? `/produkt/${slug.get(r.card.id)}` : `/karten/karte/${r.card.id}`, src: r.card.image_large ?? r.card.image_small ?? "", alt: r.card.name });
  }
  return out;
}

/** Automatic banner picks (shop32.sql: best card in stock from each of the newest Pokémon sets). */
export async function heroAuto(db: SupabaseClient): Promise<HeroCard[] | null> {
  const auto = await db.rpc("featured_auto", { p_limit: 6 });
  if (auto.error || !Array.isArray(auto.data)) return null;
  type A = { card_id: number; slug: string; name: string; image: string };
  return (auto.data as A[]).map((a) => ({ id: a.card_id, to: `/produkt/${a.slug}`, src: a.image, alt: a.name }));
}

/** 3 slots: a slot the admin set shows that card; every other slot gets the next automatic pick. */
export function combineHero(slots: Map<number, HeroCard>, auto: HeroCard[] | null): HeroCard[] {
  const used = new Set([...slots.values()].map((x) => x.id));
  const queue = (auto ?? []).filter((a) => !used.has(a.id));
  const out: HeroCard[] = [];
  for (let pos = 1; pos <= 3; pos++) {
    const own = slots.get(pos);
    if (own) { out.push(own); continue; }
    const a = queue.shift();
    if (a) out.push(a);
  }
  return out;
}

/** Last automatic fallback (no slots, no automatic pick): older featured list, then our most expensive singles from €75 – no bulk, no gold. */
export async function heroFallback(db: SupabaseClient): Promise<HeroCard[]> {
  const picked = (await fetchFeatured(db).catch(() => [])).filter((f) => f.visible && !isGold(f.card.rarity) && (f.card.image_large || f.card.image_small));
  if (picked.length) {
    return picked.slice(0, 3).map((f) => ({ id: f.card.id, to: `/karten/karte/${f.card.id}`, src: (f.card.image_large ?? f.card.image_small)!, alt: f.card.name }));
  }
  const { data, error } = await db
    .from("products")
    .select("id,slug,name_de,name_en,price_cents,stock,status,sku,rarity,images,card_id,card:tcg_cards(image_large,image_small,rarity)")
    .eq("kind", "single")
    .in("status", ["active"])
    .gt("stock", 0)
    .gte("price_cents", 7500)
    .order("price_cents", { ascending: false })
    .limit(40);
  if (error) throw error;
  type Row = { id: string; slug: string; name_de: string; name_en: string | null; sku: string | null; rarity: string | null; images: string[] | null; card: { image_large: string | null; image_small: string | null; rarity: string | null } | null };
  const seen = new Set<string>();
  return ((data ?? []) as unknown as Row[])
    .filter((p) => !(p.sku ?? "").startsWith("BULK:") && !isGold(p.rarity ?? p.card?.rarity))
    .map((p) => ({ id: null, to: `/produkt/${p.slug}`, src: p.card?.image_large ?? p.card?.image_small ?? p.images?.[0] ?? "", alt: p.name_en ?? p.name_de }))
    .filter((c) => c.src && !seen.has(c.src) && seen.add(c.src))
    .slice(0, 3);
}
