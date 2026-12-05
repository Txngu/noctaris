export type Game = "pokemon" | "onepiece" | "magic" | "yugioh" | "accessories";
export const GAMES: Game[] = ["pokemon", "onepiece", "magic", "yugioh"];

export type ProductStatus = "active" | "preorder" | "coming_soon" | "draft";

/** Row from the `product_cards` view (products + review stats). */
export type Product = {
  id: string;
  slug: string;
  game: Game;
  kind: string; // booster_display, elite_trainer_box, single, graded, sleeves, …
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
};

export type ShopSettings = {
  free_shipping_from_cents: number;
  return_days: number;
  free_shipping_label: string; // e.g. "LU/DE" or "EU"
};
