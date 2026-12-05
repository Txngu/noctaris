import type { SupabaseClient } from "@supabase/supabase-js";
import type { Lang } from "../lib/i18n";

export type TcgGame = "pokemon" | "yugioh" | "onepiece" | "magic" | "lorcana" | "digimon" | "riftbound";
export const TCG_GAMES: TcgGame[] = ["pokemon", "yugioh", "onepiece", "magic", "lorcana", "digimon", "riftbound"];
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
  return row.names?.[lang] || row.name_noctaris || row.name;
}

/** Pokémon AS card: original language, and whether a reliable translated name exists. */
export function asNameInfo(card: { name: string; names?: Record<string, string>; details?: Record<string, unknown> }, lang: Lang) {
  const orig = typeof card.details?.orig_lang === "string" ? (card.details.orig_lang as string) : null;
  if (!orig) return null;
  return { origLang: orig, original: card.name, translated: !!card.names?.[lang] };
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
  const [{ data: card, error }, { data: price }, { data: history }] = await Promise.all([
    db.from("tcg_card_list").select("*").eq("id", id).maybeSingle(),
    db.from("tcg_prices").select("*").eq("card_id", id).maybeSingle(),
    db.from("tcg_price_history").select("week,eur_market,converted").eq("card_id", id).order("week"),
  ]);
  if (error) throw error;
  if (!card) return null;
  const set = await fetchSet(db, (card as TcgCard).set_id);
  return {
    card: card as TcgCard,
    set,
    price: (price as PriceRow | null) ?? null,
    history: (history ?? []) as { week: string; eur_market: number | null; converted: boolean }[],
  };
}

// ─── Collection ──────────────────────────────────────────────────
export type Condition = "NM" | "EX" | "GD" | "LP" | "PO";
export const CONDITIONS: Condition[] = ["NM", "EX", "GD", "LP", "PO"];

export type CollectionItem = { card_id: number; condition: Condition; foil: boolean; quantity: number };

export async function fetchMyItemsForCards(db: SupabaseClient, cardIds: number[]) {
  if (!cardIds.length) return { items: [] as CollectionItem[], wants: new Set<number>() };
  const items: CollectionItem[] = [];
  const wants = new Set<number>();
  for (let i = 0; i < cardIds.length; i += 300) {
    const chunk = cardIds.slice(i, i + 300);
    const [a, b] = await Promise.all([
      db.from("collection_items").select("card_id,condition,foil,quantity").in("card_id", chunk),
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
      .match({ user_id: userId, card_id: item.card_id, condition: item.condition, foil: item.foil });
    if (error) throw error;
    return;
  }
  const { error } = await db
    .from("collection_items")
    .upsert({ user_id: userId, ...item, updated_at: new Date().toISOString() }, { onConflict: "user_id,card_id,condition,foil" });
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
  "card:tcg_cards!inner(*,set:tcg_sets!inner(id,name,names,name_noctaris,game,region,lang,cards_available),price:tcg_prices(eur_market,eur_low,eur_avg,eur_foil,converted,scope,original_currency,source,source_updated_at))";

type RawCard = Omit<TcgCard, "eur_market" | "eur_low" | "eur_avg" | "eur_foil" | "converted" | "price_scope" | "original_currency" | "price_source" | "price_updated_at"> & {
  set: CollectionEntry["card"]["set"];
  price: (Pick<PriceRow, "eur_market" | "eur_low" | "eur_avg" | "eur_foil" | "converted" | "scope" | "original_currency" | "source" | "source_updated_at">) | null;
};

/** Flatten the embedded price into the same shape the set pages use. */
function flatten(raw: RawCard): CollectionEntry["card"] {
  const { price: p, ...rest } = raw;
  return {
    ...rest,
    eur_market: p?.eur_market ?? null,
    eur_low: p?.eur_low ?? null,
    eur_avg: p?.eur_avg ?? null,
    eur_foil: p?.eur_foil ?? null,
    converted: p?.converted ?? null,
    price_scope: p?.scope ?? null,
    original_currency: p?.original_currency ?? null,
    price_source: p?.source ?? null,
    price_updated_at: p?.source_updated_at ?? null,
  };
}

/** Whole collection of the signed-in user with card, set and price. */
export async function fetchMyCollection(db: SupabaseClient) {
  const [items, wants] = await Promise.all([
    db.from("collection_items").select(`card_id,condition,foil,quantity,${EMBED}`).limit(5000),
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

/** Card rarities of modern Pokémon sets, best first ("top hits"). */
const TOP_RARITIES = ["Mega Hyper Rare", "Special illustration rare", "Hyper rare", "Secret Rare", "Illustration rare", "Ultra Rare", "Mega Attack Rare", "Double rare", "Holo Rare", "Rare Holo"];

export type TopHitSet = {
  set: Pick<TcgSet, "id" | "name" | "names" | "name_noctaris" | "release_date">;
  cards: Pick<TcgCard, "id" | "name" | "names" | "number" | "rarity" | "image_small" | "image_large">[];
};

/** The 3 best cards (rarest, then highest number) of each of the 3 newest Pokémon sets (EU) that have card images. */
export async function fetchTopHitsBySet(db: SupabaseClient): Promise<TopHitSet[]> {
  const { data: sets, error: e1 } = await db
    .from("tcg_sets")
    .select("id,name,names,name_noctaris,release_date")
    .eq("game", "pokemon")
    .eq("region", "eu")
    .eq("lang", "en")
    .gt("cards_available", 0)
    .not("release_date", "is", null)
    .order("release_date", { ascending: false })
    .limit(6);
  if (e1) throw e1;
  const out: TopHitSet[] = [];
  for (const set of sets ?? []) {
    const { data, error } = await db
      .from("tcg_cards")
      .select("id,name,names,number,number_sort,rarity,image_small,image_large")
      .eq("set_id", set.id)
      .in("rarity", TOP_RARITIES)
      .not("image_large", "is", null)
      .limit(400);
    if (error) throw error;
    const cards = ((data ?? []) as (TopHitSet["cards"][number] & { number_sort: number | null })[])
      .sort((a, b) => TOP_RARITIES.indexOf(a.rarity ?? "") - TOP_RARITIES.indexOf(b.rarity ?? "") || (b.number_sort ?? 0) - (a.number_sort ?? 0))
      .slice(0, 3);
    if (cards.length === 3) out.push({ set: set as TopHitSet["set"], cards });
    if (out.length === 3) break;
  }
  return out;
}
