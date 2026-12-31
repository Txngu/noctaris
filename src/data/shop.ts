import { type DexEntry, loadPokedex, makeMatcher, serverTerms } from "./pokedex";
import type { SupabaseClient } from "@supabase/supabase-js";
import { foldSearch, ilikeOr } from "../shared/searchText.mjs";
import type { Game, Product, ProductFull, Review, ShippingRate } from "./types";

export const BASE_FIELDS =
  "id,slug,game,kind,name_de,name_fr,name_en,subtitle_de,subtitle_fr,subtitle_en,price_cents,compare_at_cents,stock,status,is_new,images,rating_avg,rating_count,sold_count,set_name,product_language,release_date,created_at,card_id,card_number,rarity,condition,card_language,grader,grade,sku,set_code,variant,brand,grade_label,cert_number,card_image";
/** Product columns for lists. The two picture columns come with shop13.sql; until it ran, the old list is used. */
let pictureCols = true;
export let CARD_FIELDS = `${BASE_FIELDS},card_image_large,card_image_lang`;
/** Runs a product_cards query; if the database does not know the new picture columns yet, once again without them. */
export async function withPictureFallback<T>(run: (fields: string) => PromiseLike<{ data: T | null; error: { message: string } | null }>) {
  const r = await run(CARD_FIELDS);
  if (r.error && pictureCols && /card_image_(large|lang)/.test(r.error.message)) {
    pictureCols = false;
    CARD_FIELDS = BASE_FIELDS;
    return run(CARD_FIELDS);
  }
  return r;
}

/**
 * Search filter for product_cards. With shop35.sql the folded column search_text is used ("&" = "and", accents, apostrophes);
 * before that, the plain name columns with "&"/"and" variants.
 */
let foldCol = true;
export function productSearchOr(raw: string, aliases: string[] = []) {
  if (foldCol) {
    return [...new Set([raw, ...aliases].map(foldSearch).filter(Boolean))].map((t) => `search_text.ilike.%${t}%`).join(",");
  }
  return [ilikeOr(["name_de", "name_en", "name_fr", "set_name"], raw), ...aliases.map((a) => ilikeOr(["name_en", "name_de", "name_fr"], a))]
    .filter(Boolean).join(",");
}
/** Runs a search query; if the database has no search_text yet, once more with the old columns. */
export async function withSearchFallback<T>(run: () => PromiseLike<{ data: T | null; error: { message: string } | null }>) {
  const r = await run();
  if (r.error && foldCol && /search_text/.test(r.error.message)) { foldCol = false; return run(); }
  return r;
}

/** What a listing page shows. Filtering inside the scope happens in the browser. */
export type Scope = {
  game?: Game;
  kinds?: string[];
  excludeKinds?: string[];
  isNew?: boolean;
  deals?: boolean;
  preorder?: boolean;
  search?: string;
  /** Website language of the search (decides which Pokémon names are recognised). */
  lang?: string;
  /** Leave out single cards cheaper than this (bulk) – they are only downloaded when asked for (owner, 30 Dec 2026). */
  minSingleCents?: number;
};

export function scopeKey(s: Scope) {
  return JSON.stringify(s);
}

/** All visible products in a scope (shop inventories are small enough to load at once). */
export async function fetchScope(db: SupabaseClient, s: Scope): Promise<Product[]> {
  // Search: also the English (master) Pokémon names behind a German/French name ("Glurak" → "Charizard").
  const dex = s.search?.trim() ? await loadPokedex().catch(() => null) : null;
  const searchLang = s.lang ?? document.documentElement.lang ?? "en";
  // Every language's name of the Pokémon meant ("Glurak" → Charizard, Glurak, Dracaufeu, リザードン) – never only the search language.
  const aliasTerms = s.search?.trim() ? serverTerms(s.search, dex) : [];
  const out: Product[] = [];
  // Pages of 1,000 – the first three are asked for at the same time (a whole shop arrives in one round trip),
  // more pages only if the shop ever grows past 3,000 products.
  const page = (from: number) => withSearchFallback(() => withPictureFallback<Product[]>((fields) => {
      let q = db.from("product_cards").select(fields).neq("status", "draft");
      if (s.game) q = q.eq("game", s.game);
      if (s.kinds?.length) q = q.in("kind", s.kinds);
      if (s.excludeKinds?.length) q = q.not("kind", "in", `(${s.excludeKinds.join(",")})`);
      if (s.isNew) q = q.eq("is_new", true);
      if (s.deals) q = q.not("compare_at_cents", "is", null);
      if (s.preorder) q = q.eq("status", "preorder");
      if (s.search) q = q.or(productSearchOr(s.search, aliasTerms));
      else if (s.minSingleCents) q = q.or(`kind.neq.single,price_cents.gte.${Math.floor(s.minSingleCents)}`);
      return q.order("created_at", { ascending: false }).order("id").range(from, from + 999) as unknown as PromiseLike<{ data: Product[] | null; error: { message: string } | null }>;
    }));
  const PARALLEL = s.search ? 1 : 3;
  for (let from = 0; ; from += PARALLEL * 1000) {
    const res = await Promise.all(Array.from({ length: PARALLEL }, (_, i) => page(from + i * 1000)));
    let full = true;
    for (const { data, error } of res) {
      if (error) throw error;
      out.push(...(data ?? []));
      if ((data ?? []).length < 1000) { full = false; break; }
    }
    if (!full) break;
  }
  // The database search is a rough pre-selection; keep only real matches (whole Pokémon names, so "Mewtu" ≠ "Mew").
  if (aliasTerms.length && s.search) {
    const match = makeMatcher(s.search, searchLang, dex);
    return out.filter((p) => match(p.name_de, p.name_en, p.name_fr, p.set_name, p.card_number));
  }
  return out;
}

/** The whole Single cards list (one cache key, kept on the device, prefetched while the visitor is elsewhere). */
export const fetchSinglesAll = (db: SupabaseClient) => fetchScope(db, { kinds: ["single", "graded"] });

/** The owner's bulk limit (shop settings, default €1). */
export async function fetchMinCents(db: SupabaseClient): Promise<number> {
  const { data } = await db.from("shop_settings").select("singles_min_cents").eq("id", 1).maybeSingle();
  const v = (data as { singles_min_cents?: number } | null)?.singles_min_cents;
  return typeof v === "number" && v > 0 ? v : 100;
}
/**
 * Single cards without the bulk (≈7,500 of 8,300 products, Dec 2026): about 10× less to download.
 * Bulk is loaded only when "under €1" is switched on or a name is searched (then fetchSinglesAll).
 */
export const fetchSinglesMain = async (db: SupabaseClient) => fetchScope(db, { kinds: ["single", "graded"], minSingleCents: await fetchMinCents(db) });

/** How many bulk single cards are hidden (for the "show cards under €1" switch) – a count only, no rows. */
export async function countBulk(db: SupabaseClient, game?: Game | null): Promise<number> {
  const min = await fetchMinCents(db);
  let q = db.from("product_cards").select("id", { count: "exact", head: true }).eq("kind", "single").neq("status", "draft").lt("price_cents", min).or("stock.gt.0,status.eq.preorder");
  if (game) q = q.eq("game", game);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

export async function fetchProduct(db: SupabaseClient, slug: string) {
  const { data, error } = await db.from("product_cards").select("*").eq("slug", slug).neq("status", "draft").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const p = data as ProductFull;
  const [reviews, related] = await Promise.all([
    db.from("reviews").select("id,author_name,rating,title,body,created_at").eq("product_id", p.id).eq("approved", true).order("created_at", { ascending: false }).limit(20),
    fetchRecommendations(db, p),
  ]);
  return { product: p, reviews: (reviews.data ?? []) as Review[], related };
}

/**
 * "You might also like": same set → same era → similar price; for logged-in buyers also their usual price range
 * and favourite rarities (database function recommend_products, shop32.sql). Before shop32: best sellers of the game.
 */
async function fetchRecommendations(db: SupabaseClient, p: Product): Promise<Product[]> {
  const { data, error } = await db.rpc("recommend_products", { p_product: p.id, p_limit: 10 });
  if (!error && Array.isArray(data)) {
    const ids = (data as { product_id: string }[]).map((r) => r.product_id);
    const list = await fetchProductsByIds(db, ids);
    const pos = new Map(ids.map((id, i) => [id, i]));
    return list.sort((a, b) => (pos.get(a.id) ?? 99) - (pos.get(b.id) ?? 99));
  }
  const old = await withPictureFallback<Product[]>((f) => db.from("product_cards").select(f).eq("game", p.game).eq("kind", p.kind).neq("id", p.id).neq("status", "draft").order("sold_count", { ascending: false }).limit(10) as unknown as PromiseLike<{ data: Product[] | null; error: { message: string } | null }>);
  return (old.data ?? []) as Product[];
}

export type Suggestion = { slug: string; name_de: string; name_en: string | null; name_fr: string | null; set_name: string | null; card_number: string | null; price_cents: number; stock: number; kind: string; images: string[] | null; card_image: string | null };
/**
 * Live search while typing: up to 8 products, in stock first, names starting with the text first.
 * Pokémon names in every language and small typos ("Victni" → Victini, "Glurak" → Charizard) via the Pokédex.
 * `meant` = the corrected name when the typed text itself is not a name.
 */
export async function fetchSuggestions(db: SupabaseClient, term: string, siteLang: string = "en"): Promise<{ items: Suggestion[]; meant: string | null }> {
  const raw = term.replace(/[%,()*]/g, " ").trim();
  if (raw.length < 2) return { items: [], meant: null };
  const dex = await loadPokedex().catch(() => null);
  const aliasTerms = serverTerms(raw, dex);
  const { data, error } = await withSearchFallback(() => db.from("product_cards")
    .select("slug,name_de,name_en,name_fr,set_name,card_number,price_cents,stock,kind,images,card_image")
    .neq("status", "draft").not("sku", "like", "%~dup-%")
    .or(productSearchOr(raw, aliasTerms))
    .order("stock", { ascending: false }).limit(40));
  if (error) throw error;
  const low = raw.toLowerCase();
  const fq = foldSearch(raw);
  const starts = (p: Suggestion) => [p.name_de, p.name_en, p.name_fr].some((n) => foldSearch(n).startsWith(fq)) ? 0 : 1;
  const items = ((data ?? []) as Suggestion[])
    .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || starts(a) - starts(b) || b.price_cents - a.price_cents)
    .slice(0, 8);
  // "Did you mean" (owner, 31 Dec 2026), always in the website's language:
  //  1. a name typed in another language → that Pokémon's name in the site language ("Charizard" on the German site → "Glurak");
  //  2. a typo → the closest name ("MMew" → "Mew", "Pikachuu" → "Pikachu"), also given in the site language.
  // Typing the site-language name itself never shows a suggestion.
  const col = (["en", "de", "fr"].includes(siteLang) ? siteLang : "en") as "en" | "de" | "fr";
  const own = (e: DexEntry) => e[col] ?? e.en;
  let meant: string | null = null;
  if (dex && fq.length >= 3) {
    const exact = dex.find((e) => [e.en, e.de, e.fr, e.it, e.es, e.ja_roma].some((n) => n && foldSearch(n) === fq));
    if (exact) {
      if (foldSearch(own(exact)) !== fq) meant = own(exact);
    } else {
      const hasDirect = items.some((p) => [p.name_de, p.name_en, p.name_fr].some((n) => foldSearch(n).includes(fq)));
      if (!hasDirect) {
        const byName = new Map<string, DexEntry>();
        for (const e of dex) for (const n of [e[col], e.en, e.de, e.fr]) if (n && !byName.has(n)) byName.set(n, e);
        const hit = closestName(fq, [...byName.keys()]);
        if (hit) meant = own(byName.get(hit)!);
      }
    }
    if (meant && !items.length) {
      const again = await fetchSuggestions(db, meant, siteLang);
      return { items: again.items, meant };
    }
  }
  void low;
  return { items, meant };
}

/** Closest name for a typo: a name the term contains ("mmew" → "Mew"), else edit distance ≤ 2 (≤ 1 for short words). */
export function closestName(term: string, names: string[]): string | null {
  const t = foldSearch(term);
  let best: string | null = null, bestScore = Infinity;
  for (const n of names) {
    const f = foldSearch(n);
    if (!f || Math.abs(f.length - t.length) > 2) continue;
    const d = f.length >= 3 && t.includes(f) ? t.length - f.length : editDistance(t, f, 2);
    const max = f.length <= 4 ? 1 : 2;
    if (d <= max && (d < bestScore || (d === bestScore && best && n.length < best.length))) { best = n; bestScore = d; }
  }
  return best;
}
function editDistance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}

export async function fetchProductsByIds(db: SupabaseClient, ids: string[]): Promise<Product[]> {
  if (!ids.length) return [];
  const { data, error } = await withPictureFallback<Product[]>((f) => db.from("product_cards").select(f).in("id", ids) as unknown as PromiseLike<{ data: Product[] | null; error: { message: string } | null }>);
  if (error) throw error;
  return data ?? [];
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
  const { data, error } = await withPictureFallback<Product[]>((f) =>
    db.from("product_cards").select(f).eq("card_id", cardId).in("kind", ["single", "graded"]).neq("status", "draft").order("price_cents") as unknown as PromiseLike<{ data: Product[] | null; error: { message: string } | null }>);
  if (error) throw error;
  return data ?? [];
}

/**
 * Offers table, page by page (owner, 30 Dec 2026): every physical copy is its own row (two English copies differ in
 * centering, photo, price). A small list of all copies (language, condition, stock, price) gives the order, the
 * language chips and the "from" price; the first 10 full rows load right away, "Show all" loads the rest at once.
 */
export const OFFER_PAGE = 10;
export type OfferSummary = Pick<Product, "id" | "card_language" | "condition" | "grader" | "grade" | "stock" | "status" | "price_cents">;
export async function fetchCardOfferSummary(db: SupabaseClient, cardId: number): Promise<OfferSummary[]> {
  const { data, error } = await db.from("product_cards").select("id,card_language,condition,grader,grade,stock,status,price_cents")
    .eq("card_id", cardId).in("kind", ["single", "graded"]).neq("status", "draft").order("price_cents").order("id").limit(1000);
  if (error) throw error;
  return (data ?? []) as OfferSummary[];
}
/** Full rows of the given copies (one page of the offers table). */
export async function fetchOffersById(db: SupabaseClient, ids: string[]): Promise<Product[]> {
  if (!ids.length) return [];
  // "Show all" can ask for many copies at once: in parts of 100, loaded together
  const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  const res = await Promise.all(parts.map((part) => withPictureFallback<Product[]>((f) =>
    db.from("product_cards").select(f).in("id", part) as unknown as PromiseLike<{ data: Product[] | null; error: { message: string } | null }>)));
  const bad = res.find((r) => r.error);
  if (bad?.error) throw bad.error;
  return res.flatMap((r) => r.data ?? []);
}

/** What Noctaris has in stock for each card: cheapest sellable copy and total units. Inventory only – never market data. */
/** offers: every copy in stock (language, condition, our price) – for the set page filters. */
export type CardStock = { minCents: number; units: number; finishes: string[]; offers: { lang: string | null; cond: string | null; cents: number }[] };
export async function fetchStockForCards(db: SupabaseClient, cardIds: number[]): Promise<Map<number, CardStock>> {
  const out = new Map<number, CardStock>();
  for (let i = 0; i < cardIds.length; i += 300) {
    const { data, error } = await db
      .from("product_cards")
      .select("card_id,price_cents,stock,status,variant,card_language,condition")
      .in("card_id", cardIds.slice(i, i + 300))
      .in("status", ["active", "preorder"])
      .gt("stock", 0);
    if (error) throw error;
    for (const p of (data ?? []) as { card_id: number; price_cents: number; stock: number; variant: string | null; card_language: string | null; condition: string | null }[]) {
      if (p.stock <= 0) continue; // sold-out copies never count for the "from" price
      const cur = out.get(p.card_id);
      out.set(p.card_id, {
        minCents: cur ? Math.min(cur.minCents, p.price_cents) : p.price_cents,
        units: (cur?.units ?? 0) + p.stock,
        finishes: [...new Set([...(cur?.finishes ?? []), ...(p.variant ? [p.variant] : [])])],
        offers: [...(cur?.offers ?? []), { lang: p.card_language?.toLowerCase() ?? null, cond: p.condition, cents: p.price_cents }],
      });
    }
  }
  return out;
}

/** Sets that contain at least one card we have in stock → number of such cards per set. */
export async function fetchStockedSets(db: SupabaseClient, game: string): Promise<Map<number, number>> {
  const cardIds = new Set<number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("product_cards")
      .select("card_id")
      .eq("game", game)
      .not("card_id", "is", null)
      .in("status", ["active", "preorder"])
      .gt("stock", 0)
      .range(from, from + 999);
    if (error) throw error;
    for (const r of data as { card_id: number }[]) cardIds.add(r.card_id);
    if (data.length < 1000) break;
  }
  const ids = [...cardIds];
  const out = new Map<number, number>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await db.from("tcg_cards").select("set_id").in("id", ids.slice(i, i + 300));
    if (error) throw error;
    for (const r of data as { set_id: number }[]) out.set(r.set_id, (out.get(r.set_id) ?? 0) + 1);
  }
  return out;
}

// ─── Home page showcases (owner, 30 Dec 2026): only our own products, never placeholder or random cards ──────────

/** The most expensive item in stock with a picture, per game, in the order given (one per game). */
export async function fetchTopPerGame(db: SupabaseClient, kind: "single" | "graded", games: Game[], n = 3): Promise<Product[]> {
  const out: Product[] = [];
  for (const game of games) {
    if (out.length >= n) break;
    const { data, error } = await withPictureFallback<Product[]>((f) =>
      db.from("product_cards").select(f).eq("game", game).eq("kind", kind).eq("status", "active").gt("stock", 0).order("price_cents", { ascending: false }).limit(8));
    if (error) throw error;
    const hit = (data ?? []).find((p) => p.images?.length || p.card_image);
    if (hit) out.push(hit);
  }
  return out;
}

/** Graded slabs or accessories with our own photo (most expensive first). */
export async function fetchWithPhotos(db: SupabaseClient, kinds: string[], n = 2): Promise<Product[]> {
  const { data, error } = await withPictureFallback<Product[]>((f) =>
    db.from("product_cards").select(f).in("kind", kinds).eq("status", "active").gt("stock", 0).neq("images", "{}").order("price_cents", { ascending: false }).limit(n));
  if (error) throw error;
  return data ?? [];
}

/**
 * "New releases": per game, our most expensive single card in stock from the NEWEST set we have cards of
 * (e.g. Mega Lucario from the newest Pokémon set), one card per game, 3 games.
 */
export async function fetchNewestSetCards(db: SupabaseClient, games: Game[] = ["pokemon", "onepiece", "yugioh", "riftbound", "magic"], n = 3): Promise<Product[]> {
  const out: Product[] = [];
  for (const game of games) {
    if (out.length >= n) break;
    const { data, error } = await withPictureFallback<Product[]>((f) =>
      db.from("product_cards").select(f).eq("game", game).eq("kind", "single").eq("status", "active").gt("stock", 0).gte("price_cents", 100).not("card_id", "is", null).limit(1000));
    if (error) throw error;
    const list = (data ?? []).filter((p) => p.card_image || p.images?.length);
    if (!list.length) continue;
    const ids = [...new Set(list.map((p) => p.card_id!))].slice(0, 900);
    const { data: cards } = await db.from("tcg_cards").select("id,set_id").in("id", ids);
    const setOf = new Map(((cards ?? []) as { id: number; set_id: number }[]).map((c) => [c.id, c.set_id]));
    const setIds = [...new Set(setOf.values())];
    const { data: sets } = await db.from("tcg_sets").select("id,release_date,code").in("id", setIds);
    const all = (sets ?? []) as { id: number; release_date: string | null; code: string | null }[];
    const dated = all.filter((x) => x.release_date).sort((a, b) => b.release_date!.localeCompare(a.release_date!));
    // One Piece sets have no dates in the card database: the main set with the highest number (OP-14 > OP-13).
    const numbered = all.map((x) => ({ x, m: /^OP-?(\d+)$/i.exec(x.code ?? "") })).filter((y) => y.m).sort((a, b) => Number(b.m![1]) - Number(a.m![1]));
    const newest = dated[0] ?? numbered[0]?.x;
    const pool = newest ? list.filter((p) => setOf.get(p.card_id!) === newest.id) : list;
    const best = [...pool].sort((a, b) => b.price_cents - a.price_cents)[0];
    if (best) out.push(best);
  }
  return out;
}
