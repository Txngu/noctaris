import type { SupabaseClient } from "@supabase/supabase-js";
import type { Product } from "./types";
import type { TcgCard, TcgSet } from "./catalog";

const CARD_SET = "set:tcg_sets!inner(id,name,names,name_noctaris,region,lang,release_date)";
import { dexMatches, loadPokedex } from "./pokedex";

/**
 * Pokémon (by Pokédex number) meant by a search in any language ("Glurak", "Dracaufeu", "リザードン", "Charizard")
 * – one sample card each, for the "one Pokémon" binder and the binder search.
 */
export async function findPokemon(db: SupabaseClient, term: string) {
  const dex = await loadPokedex().catch(() => null);
  const hits = dexMatches(term, dex).slice(0, 12);
  if (!hits.length) return [];
  const { data, error } = await db
    .from("tcg_cards")
    .select(`id,name,names,image_small,details,${CARD_SET}`)
    .eq("game", "pokemon")
    .eq("set.region", "eu")
    .or(hits.map((h) => `details->dex_id.cs.[${h.dex}]`).join(","))
    .limit(400);
  if (error) throw error;
  const byDex = new Map<number, { dex: number; name: string; names: Record<string, string>; image: string | null; count: number }>();
  for (const h of hits) byDex.set(h.dex, { dex: h.dex, name: h.en, names: { en: h.en, ...(h.de ? { de: h.de } : {}), ...(h.fr ? { fr: h.fr } : {}) }, image: null, count: 0 });
  for (const c of (data ?? []) as unknown as { name: string; image_small: string | null; details: { dex_id?: number[] | null } }[]) {
    const ids = c.details?.dex_id;
    if (!Array.isArray(ids) || ids.length !== 1) continue; // only cards of exactly one Pokémon
    const cur = byDex.get(ids[0]);
    if (!cur) continue;
    cur.count++;
    if (!cur.image && c.image_small) cur.image = c.image_small;
  }
  return [...byDex.values()].filter((x) => x.count > 0).sort((a, b) => b.count - a.count);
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
