import type { SupabaseClient } from "@supabase/supabase-js";
import type { Game, Product, ProductFull, Review, ShippingRate } from "./types";

export const CARD_FIELDS =
  "id,slug,game,kind,name_de,name_fr,name_en,subtitle_de,subtitle_fr,subtitle_en,price_cents,compare_at_cents,stock,status,is_new,images,rating_avg,rating_count,sold_count,set_name,product_language,release_date,created_at,card_id,card_number,rarity,condition,card_language,grader,grade,sku,set_code,variant,brand,grade_label,cert_number,card_image";

/** What a listing page shows. Filtering inside the scope happens in the browser. */
export type Scope = {
  game?: Game;
  kinds?: string[];
  excludeKinds?: string[];
  isNew?: boolean;
  deals?: boolean;
  preorder?: boolean;
  search?: string;
};

export function scopeKey(s: Scope) {
  return JSON.stringify(s);
}

/** All visible products in a scope (shop inventories are small enough to load at once). */
export async function fetchScope(db: SupabaseClient, s: Scope): Promise<Product[]> {
  const out: Product[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from("product_cards").select(CARD_FIELDS).neq("status", "draft");
    if (s.game) q = q.eq("game", s.game);
    if (s.kinds?.length) q = q.in("kind", s.kinds);
    if (s.excludeKinds?.length) q = q.not("kind", "in", `(${s.excludeKinds.join(",")})`);
    if (s.isNew) q = q.eq("is_new", true);
    if (s.deals) q = q.not("compare_at_cents", "is", null);
    if (s.preorder) q = q.eq("status", "preorder");
    if (s.search) {
      const term = s.search.replace(/[%,()]/g, " ").trim();
      q = q.or(`name_de.ilike.%${term}%,name_en.ilike.%${term}%,name_fr.ilike.%${term}%,set_name.ilike.%${term}%`);
    }
    const { data, error } = await q.order("created_at", { ascending: false }).range(from, from + 999);
    if (error) throw error;
    out.push(...(data as Product[]));
    if (data.length < 1000) break;
  }
  return out;
}

export async function fetchProduct(db: SupabaseClient, slug: string) {
  const { data, error } = await db.from("product_cards").select("*").eq("slug", slug).neq("status", "draft").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const p = data as ProductFull;
  const [reviews, related] = await Promise.all([
    db.from("reviews").select("id,author_name,rating,title,body,created_at").eq("product_id", p.id).eq("approved", true).order("created_at", { ascending: false }).limit(20),
    db.from("product_cards").select(CARD_FIELDS).eq("game", p.game).eq("kind", p.kind).neq("id", p.id).neq("status", "draft").order("sold_count", { ascending: false }).limit(10),
  ]);
  return { product: p, reviews: (reviews.data ?? []) as Review[], related: (related.data ?? []) as Product[] };
}

export async function fetchProductsByIds(db: SupabaseClient, ids: string[]): Promise<Product[]> {
  if (!ids.length) return [];
  const { data, error } = await db.from("product_cards").select(CARD_FIELDS).in("id", ids);
  if (error) throw error;
  return data as Product[];
}

export async function fetchShippingRates(db: SupabaseClient): Promise<ShippingRate[]> {
  const { data, error } = await db.from("shipping_rates").select("*").eq("active", true).order("sort");
  if (error) throw error;
  return data as ShippingRate[];
}

export async function checkDiscount(db: SupabaseClient, code: string) {
  const { data, error } = await db.rpc("check_discount", { p_code: code.trim().toUpperCase() });
  if (error) throw error;
  return (data as { code: string; percent: number | null; amount_cents: number | null }[])[0] ?? null;
}

/** Reviews: only buyers (checked by the database policy). */
export async function submitReview(db: SupabaseClient, r: { product_id: string; user_id: string; author_name: string; rating: number; title: string; body: string }) {
  const { error } = await db.from("reviews").insert(r);
  if (error) throw error;
}

export async function canReview(db: SupabaseClient, productId: string) {
  const { data, error } = await db.rpc("has_bought", { p: productId });
  if (error) return false;
  return !!data;
}

/** Every copy of one card we sell (one product per language/condition), sold-out ones included. */
export async function fetchCardOffers(db: SupabaseClient, cardId: number): Promise<Product[]> {
  const { data, error } = await db
    .from("product_cards")
    .select(CARD_FIELDS)
    .eq("card_id", cardId)
    .in("kind", ["single", "graded"])
    .neq("status", "draft")
    .order("price_cents");
  if (error) throw error;
  return data as Product[];
}
