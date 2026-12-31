import type { SupabaseClient } from "@supabase/supabase-js";
import type { Game, Product, ShopSettings } from "./types";

const CARD_FIELDS =
  "id,slug,game,kind,name_de,name_fr,name_en,subtitle_de,subtitle_fr,subtitle_en,price_cents,compare_at_cents,stock,status,is_new,images,rating_avg,rating_count,sold_count";

/** Bestsellers = most units sold (paid orders), visible products only. Slabs are left out: each one is unique, so
 *  "bestseller" would be misleading (owner, 30 Dec 2026). Bulk singles under €1 are left out too. */
export async function fetchBestsellers(db: SupabaseClient, game: Game | "all", limit = 12): Promise<Product[]> {
  let q = db
    .from("product_cards")
    .select(CARD_FIELDS)
    .in("status", ["active", "preorder"])
    .neq("kind", "graded")
    .or("kind.neq.single,price_cents.gte.100")
    .order("sold_count", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (game !== "all") q = q.eq("game", game);
  const { data, error } = await q;
  if (error) throw error;
  return data as Product[];
}

export const DEFAULT_SETTINGS: ShopSettings = {
  free_shipping_from_cents: 10000,
  return_days: 30,
  free_shipping_label: "LU/DE",
  singles_min_cents: 100,
};

export async function fetchSettings(db: SupabaseClient): Promise<ShopSettings> {
  const { data, error } = await db.from("shop_settings").select("free_shipping_from_cents,return_days,free_shipping_label,singles_min_cents").eq("id", 1).maybeSingle();
  if (error) {
    // Before shop9.sql the minimum-price column does not exist yet – load the rest.
    const old = await db.from("shop_settings").select("free_shipping_from_cents,return_days,free_shipping_label").eq("id", 1).maybeSingle();
    if (old.error) throw old.error;
    return { ...DEFAULT_SETTINGS, ...(old.data as Partial<ShopSettings>) };
  }
  return { ...DEFAULT_SETTINGS, ...((data as Partial<ShopSettings>) ?? {}) };
}
