import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchSetCards, type TcgCard, type TcgSet } from "./catalog";
import type { Product } from "./types";

export type BinderOptions = { dim_missing?: boolean; show_prices?: boolean; show_badge?: boolean };
export type Binder = {
  id: string;
  name: string;
  kind: "custom" | "set" | "pokemon";
  set_id: number | null;
  category: string | null;
  slots: number;
  cols: number;
  dex_id: number | null;
  region: string | null;
  lang: string | null;
  options: BinderOptions;
  created_at: string;
  set?: Pick<TcgSet, "id" | "name" | "names" | "game" | "region" | "lang" | "cards_available"> | null;
  binder_cards?: { count: number }[];
};

export type BinderCard = Pick<TcgCard, "id" | "set_id" | "game" | "name" | "names" | "number" | "rarity" | "image_small" | "image_large" | "details"> & {
  position: number;
  set?: Pick<TcgSet, "id" | "name" | "names" | "game" | "region" | "lang"> | null;
};

const SET_EMBED = "set:tcg_sets(id,name,names,name_noctaris,game,region,lang,cards_available)";

export async function fetchMyBinders(db: SupabaseClient): Promise<Binder[]> {
  const { data, error } = await db.from("binders").select(`*,${SET_EMBED},binder_cards(count)`).order("created_at");
  if (error) throw error;
  return data as Binder[];
}

/** Grid sizes (columns × rows), like physical binders. */
export const GRIDS = [[2, 2], [3, 3], [4, 3], [4, 4], [5, 4], [5, 5], [6, 6]] as const;
export const optionsOf = (b: Pick<Binder, "options">): Required<BinderOptions> => ({ dim_missing: true, show_prices: true, show_badge: true, ...(b.options ?? {}) });

export async function createBinder(db: SupabaseClient, b: { name: string; kind: Binder["kind"]; set_id: number | null; slots: number; cols: number; category: string | null; dex_id?: number | null; region?: string | null; lang?: string | null }) {
  const { data, error } = await db.from("binders").insert(b).select("id").single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function updateBinder(db: SupabaseClient, id: string, patch: Partial<Pick<Binder, "name" | "category" | "slots" | "cols" | "options">>) {
  const { error } = await db.from("binders").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteBinder(db: SupabaseClient, id: string) {
  const { error } = await db.from("binders").delete().eq("id", id);
  if (error) throw error;
}

/** Binder with its cards: a set binder shows the whole set in number order, a custom binder the cards placed in it. */
export async function fetchBinder(db: SupabaseClient, id: string) {
  const { data, error } = await db.from("binders").select(`*,${SET_EMBED}`).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const binder = data as Binder;
  let cards: BinderCard[] = [];
  if (binder.kind === "set" && binder.set_id) {
    cards = (await fetchSetCards(db, binder.set_id)).map((c, i) => ({ ...c, position: i }));
  } else if (binder.kind === "pokemon" && binder.dex_id) {
    cards = (await fetchPokemonCards(db, binder.dex_id, binder.region ?? "eu", binder.lang ?? "en")).map((c, i) => ({ ...c, position: i }));
  } else {
    const { data: rows, error: e } = await db
      .from("binder_cards")
      .select("position,card:tcg_cards!inner(id,set_id,game,name,names,number,rarity,image_small,image_large,details,set:tcg_sets(id,name,names,name_noctaris,game,region,lang))")
      .eq("binder_id", id)
      .order("position");
    if (e) throw e;
    cards = ((rows ?? []) as unknown as { position: number; card: Omit<BinderCard, "position"> }[]).map((r) => ({ ...r.card, position: r.position }));
  }
  return { binder, cards };
}

export async function addToBinder(db: SupabaseClient, binderId: string, cardId: number) {
  const { data } = await db.from("binder_cards").select("position").eq("binder_id", binderId).order("position", { ascending: false }).limit(1);
  const next = ((data as { position: number }[] | null)?.[0]?.position ?? -1) + 1;
  const { error } = await db.from("binder_cards").upsert({ binder_id: binderId, card_id: cardId, position: next }, { onConflict: "binder_id,card_id", ignoreDuplicates: true });
  if (error) throw error;
}

/** Add several cards; with `at` they go to that place and the others move back. */
export async function addCardsToBinder(db: SupabaseClient, binderId: string, cardIds: number[], at: number | null) {
  const { data, error } = await db.rpc("binder_add_cards", { p_binder: binderId, p_cards: cardIds, p_at: at });
  if (error) throw error;
  return Number(data ?? 0);
}

const CARD_FIELDS = "id,set_id,game,name,names,number,number_sort,rarity,category,image_small,image_large,details";
const CARD_SET = "set:tcg_sets!inner(id,name,names,name_noctaris,game,region,lang,release_date,code,external_id)";

/** Every card of one Pokémon (National Pokédex number) in one region/language, oldest set first. */
export async function fetchPokemonCards(db: SupabaseClient, dex: number, region: string, lang: string) {
  const out: (BinderCard & { set: { release_date: string | null } })[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("tcg_cards")
      .select(`${CARD_FIELDS},${CARD_SET}`)
      .eq("game", "pokemon")
      .filter("details->dex_id", "cs", JSON.stringify([dex]))
      .eq("set.region", region)
      .eq("set.lang", lang)
      .range(from, from + 999);
    if (error) throw error;
    out.push(...(data as unknown as typeof out));
    if ((data ?? []).length < 1000) break;
  }
  return out.sort((a, b) => String(a.set?.release_date ?? "").localeCompare(String(b.set?.release_date ?? "")) || (a.set_id - b.set_id) || ((a as unknown as { number_sort: number }).number_sort ?? 0) - ((b as unknown as { number_sort: number }).number_sort ?? 0));
}

/** Pokémon (by Pokédex number) whose name matches – one sample card each, for the "one Pokémon" binder. */
export async function findPokemon(db: SupabaseClient, term: string) {
  const t = term.replace(/[%,()]/g, " ").trim();
  if (t.length < 2) return [];
  const { data, error } = await db
    .from("tcg_cards")
    .select(`id,name,names,image_small,details,${CARD_SET}`)
    .eq("game", "pokemon")
    .eq("category", "Pokemon")
    .eq("set.region", "eu")
    .or(`name.ilike.%${t}%,names->>de.ilike.%${t}%,names->>fr.ilike.%${t}%`)
    .limit(200);
  if (error) throw error;
  const byDex = new Map<number, { dex: number; name: string; names: Record<string, string>; image: string | null; count: number }>();
  for (const c of (data ?? []) as unknown as { name: string; names: Record<string, string>; image_small: string | null; details: { dex_id?: number[] | null } }[]) {
    const dex = c.details?.dex_id;
    if (!Array.isArray(dex) || dex.length !== 1) continue; // only cards of exactly one Pokémon
    const cur = byDex.get(dex[0]);
    // Prefer the plain species name (shortest), and a card that has an image.
    if (!cur || (c.image_small && !cur.image) || c.name.length < cur.name.length) byDex.set(dex[0], { dex: dex[0], name: c.name, names: c.names, image: c.image_small ?? cur?.image ?? null, count: (cur?.count ?? 0) + 1 });
    else cur.count++;
  }
  return [...byDex.values()].sort((a, b) => b.count - a.count).slice(0, 12);
}

export type CardFilter = { term: string; game: string; region: string; lang: string; setId: number | null; rarity: string; category: string; sort: "number" | "name" };
export type CardResult = BinderCard & { set: NonNullable<BinderCard["set"]> & { release_date: string | null; code: string | null; external_id: string } };

/** Card search for the "Add cards" window – filters work with or without a search word. */
export async function browseCards(db: SupabaseClient, f: CardFilter, page: number): Promise<{ rows: CardResult[]; more: boolean }> {
  const t = f.term.replace(/[%,()]/g, " ").trim();
  const size = 48;
  let q = db.from("tcg_cards").select(`${CARD_FIELDS},${CARD_SET}`).eq("game", f.game);
  if (f.game === "pokemon") q = q.eq("set.region", f.region).eq("set.lang", f.region === "as" ? f.lang : "en");
  if (f.setId) q = q.eq("set_id", f.setId);
  if (f.rarity) q = q.eq("rarity", f.rarity);
  if (f.category) q = q.eq("category", f.category);
  if (t) q = q.or(`name.ilike.%${t}%,names->>de.ilike.%${t}%,names->>fr.ilike.%${t}%,names->>en.ilike.%${t}%,number.ilike.${t}`);
  if (!t && !f.setId) q = q.not("image_small", "is", null); // browsing without filters: start with cards that have a picture
  if (f.sort === "name") q = q.order("name").order("id");
  else q = q.order("set_id", { ascending: false }).order("number_sort", { nullsFirst: false }).order("id"); // newest sets first, then card number
  const { data, error } = await q.range(page * size, page * size + size);
  if (error) throw error;
  const rows = (data ?? []) as unknown as CardResult[];
  return { rows: rows.slice(0, size), more: rows.length > size };
}

export async function removeFromBinder(db: SupabaseClient, binderId: string, cardId: number) {
  const { error } = await db.from("binder_cards").delete().match({ binder_id: binderId, card_id: cardId });
  if (error) throw error;
}

/** Put a card at a new place (0-based) and renumber the binder. */
export async function moveInBinder(db: SupabaseClient, binderId: string, order: number[], cardId: number, to: number) {
  const next = order.filter((id) => id !== cardId);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, cardId);
  // Only rows whose place changed are written.
  for (let i = 0; i < next.length; i++) {
    if (order[i] === next[i]) continue;
    const { error } = await db.from("binder_cards").update({ position: i }).match({ binder_id: binderId, card_id: next[i] });
    if (error) throw error;
  }
}

/** Swap two cards' slots. */
export async function swapInBinder(db: SupabaseClient, binderId: string, a: { id: number; position: number }, b: { id: number; position: number }) {
  const r1 = await db.from("binder_cards").update({ position: b.position }).match({ binder_id: binderId, card_id: a.id });
  if (r1.error) throw r1.error;
  const r2 = await db.from("binder_cards").update({ position: a.position }).match({ binder_id: binderId, card_id: b.id });
  if (r2.error) throw r2.error;
}

export type CardHit = Pick<TcgCard, "id" | "name" | "names" | "number" | "image_small" | "game"> & { set: Pick<TcgSet, "id" | "name" | "names" | "region" | "lang"> | null };

/** Card search for adding to a binder (name in any stored language). */
export async function searchCards(db: SupabaseClient, term: string, game?: string): Promise<CardHit[]> {
  const t = term.replace(/[%,()]/g, " ").trim();
  if (t.length < 2) return [];
  let q = db
    .from("tcg_cards")
    .select("id,name,names,number,image_small,game,set:tcg_sets(id,name,names,name_noctaris,region,lang)")
    .or(`name.ilike.%${t}%,names->>de.ilike.%${t}%,names->>fr.ilike.%${t}%,names->>en.ilike.%${t}%`)
    .limit(30);
  if (game) q = q.eq("game", game);
  const { data, error } = await q;
  if (error) throw error;
  return data as unknown as CardHit[];
}

// ─── Card wishlist ──────────────────────────────────────────────
export type WantRow = {
  card_id: number;
  quantity: number;
  created_at: string;
  card: Pick<TcgCard, "id" | "name" | "names" | "number" | "rarity" | "image_small" | "game" | "details"> & {
    set: Pick<TcgSet, "id" | "name" | "names" | "game" | "region" | "lang">;
    price: { eur_market: number | null; eur_foil: number | null; converted: boolean | null; scope: string | null; original_currency: string | null } | null;
  };
};

export async function fetchMyWants(db: SupabaseClient) {
  const { data, error } = await db
    .from("collection_wants")
    .select("card_id,quantity,created_at,card:tcg_cards!inner(id,name,names,number,rarity,image_small,game,details,set:tcg_sets!inner(id,name,names,name_noctaris,game,region,lang),price:tcg_prices(eur_market,eur_foil,converted,scope,original_currency))")
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) throw error;
  const wants = data as unknown as WantRow[];
  // Which wanted cards are in the shop right now?
  const ids = wants.map((w) => w.card_id);
  const offers = new Map<number, Pick<Product, "id" | "slug" | "price_cents" | "stock" | "card_language" | "condition">[]>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data: ps, error: e } = await db
      .from("product_cards")
      .select("id,slug,card_id,price_cents,stock,card_language,condition")
      .in("card_id", ids.slice(i, i + 300))
      .neq("status", "draft")
      .gt("stock", 0);
    if (e) throw e;
    for (const p of (ps ?? []) as (Pick<Product, "id" | "slug" | "price_cents" | "stock" | "card_language" | "condition"> & { card_id: number })[]) {
      offers.set(p.card_id, [...(offers.get(p.card_id) ?? []), p]);
    }
  }
  return { wants, offers };
}

export async function setWantQty(db: SupabaseClient, userId: string, cardId: number, quantity: number) {
  const { error } = await db.from("collection_wants").update({ quantity }).match({ user_id: userId, card_id: cardId });
  if (error) throw error;
}
