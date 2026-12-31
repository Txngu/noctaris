import { shownRef, thumbOf } from "../lib/productImages";
export type Game = "pokemon" | "onepiece" | "magic" | "yugioh" | "lorcana" | "digimon" | "riftbound" | "accessories";
// Games the shop sells (Lorcana and Digimon were removed in Dec 2026 – their names stay in the types for old data).
export const GAMES: Game[] = ["pokemon", "onepiece", "magic", "yugioh", "riftbound"];

export type ProductStatus = "active" | "preorder" | "coming_soon" | "draft";

export const KINDS = [
  "booster_display", "elite_trainer_box", "booster_bundle", "booster_pack", "collection", "premium_collection",
  "special_collection", "tin", "mini_tin", "blister", "starter_deck", "theme_deck", "case", "single", "graded",
  "sleeves", "toploader", "binder", "binder_pages", "deckbox", "playmat", "storage_box", "card_protection", "graded_guard", "other",
] as const;
export type Kind = (typeof KINDS)[number];
export const ACCESSORY_KINDS: Kind[] = ["sleeves", "toploader", "binder", "deckbox", "playmat", "storage_box", "card_protection", "graded_guard"];
/** Everything that is neither a single card nor an accessory. */
export const NOT_SEALED: string[] = ["single", "graded", ...ACCESSORY_KINDS];
/** Noctaris' own condition scale, best first (see the condition guide). */
export const CONDITIONS = ["MT", "NM", "EX", "GD", "LP", "PL", "PO"] as const;

/** Row from the `product_cards` view (products + real review/sales numbers). */
export type Product = {
  id: string;
  slug: string;
  game: Game;
  kind: string;
  name_de: string;
  name_fr: string | null;
  name_en: string | null;
  subtitle_de: string | null;
  subtitle_fr: string | null;
  subtitle_en: string | null;
  price_cents: number;
  compare_at_cents: number | null;
  stock: number;
  status: ProductStatus;
  is_new: boolean;
  images: string[];
  rating_avg: number | null;
  rating_count: number;
  sold_count: number;
  set_name?: string | null;
  product_language?: string | null;
  release_date?: string | null;
  created_at?: string;
  // single cards
  card_id?: number | null;
  card_number?: string | null;
  rarity?: string | null;
  condition?: string | null;
  card_language?: string | null;
  grader?: string | null;
  grade?: string | null;
  sku?: string | null;
  set_code?: string | null;
  variant?: string | null;
  brand?: string | null;
  grade_label?: string | null;
  cert_number?: string | null;
  /** Image of the linked card in the card database (singles without own photos). */
  card_image?: string | null;
  /** Large picture of the card (localized when we have the card's own language). */
  card_image_large?: string | null;
  /** Language of the card picture shown ("en", "de", "ja"…) – may differ from the card we sell. */
  card_image_lang?: string | null;
};

/**
 * Small product picture for lists, search, cart and previews.
 * Single cards linked to the card database: the card's picture, unless the admin chose an own thumbnail
 * (owner, 22 Dec 2026 – the photos of the copy are behind the camera icon). Everything else: own photo first,
 * else the card picture.
 */
export const productImage = (p: { images?: string[] | null; card_image?: string | null; kind?: string | null }) => {
  const first = p.images?.[0];
  if (p.kind === "single" && p.card_image) return shownRef(first) ? thumbOf(first) : p.card_image;
  return thumbOf(first) ?? p.card_image ?? null;
};

/** Full product for the product page. */
export type ProductFull = Product & {
  description_de: string | null;
  description_fr: string | null;
  description_en: string | null;
  highlights_de: string[] | null;
  highlights_fr: string[] | null;
  highlights_en: string[] | null;
};

export type ShopSettings = {
  free_shipping_from_cents: number;
  return_days: number;
  free_shipping_label: string;
  /** Single cards cheaper than this are left out of the normal Single Cards list (bulk). */
  singles_min_cents: number;
};

export type ShippingRate = {
  id: string;
  code: string;
  name_de: string;
  name_fr: string | null;
  name_en: string | null;
  countries: string[];
  price_cents: number;
  days: string;
  sort: number;
};

export type Review = {
  id: string;
  author_name: string;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
};

/** Is the product buyable right now? */
export function availability(p: Pick<Product, "status" | "stock">): "in_stock" | "low" | "sold_out" | "preorder" | "coming_soon" {
  if (p.status === "preorder") return "preorder";
  if (p.status === "coming_soon") return "coming_soon";
  if (p.stock <= 0) return "sold_out";
  if (p.stock <= 3) return "low";
  return "in_stock";
}
export const canBuy = (p: Pick<Product, "status" | "stock">) => {
  const a = availability(p);
  return a === "in_stock" || a === "low" || (a === "preorder" && p.stock > 0);
};

/** Grading company as customers see it ("psa " → "PSA"; other names keep their spelling). */
export const graderOf = (p: Pick<Product, "grader">) => {
  const g = (p.grader ?? "").trim().replace(/\s+/g, " ");
  if (!g) return null;
  return g.length <= 4 ? g.toUpperCase() : g;
};
/** Numerical grade: "10.0" → "10", "9,5" → "9.5". */
export const gradeOf = (p: Pick<Product, "grade">) => {
  const v = String(p.grade ?? "").trim().replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : v;
};
