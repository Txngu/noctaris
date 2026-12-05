import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchSetCards, type TcgCard, type TcgSet } from "./catalog";
import type { Product } from "./types";

export type Binder = {
  id: string;
  name: string;
  kind: "custom" | "set";
  set_id: number | null;
  category: string | null;
  slots: 4 | 9 | 12;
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

export async function createBinder(db: SupabaseClient, b: { name: string; kind: Binder["kind"]; set_id: number | null; slots: number; category: string | null }) {
  const { data, error } = await db.from("binders").insert(b).select("id").single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export async function updateBinder(db: SupabaseClient, id: string, patch: Partial<Pick<Binder, "name" | "category" | "slots">>) {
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
