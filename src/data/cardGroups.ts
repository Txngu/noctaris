// Single cards page: one tile per card (owner, 30 Dec 2026 – "keep it once, else we would explode the website").
// Every physical copy is its own product (own photo, centering, price); the card page lists them all.
import type { Product } from "./types";

export type CardGroup = {
  /** The copy the tile shows and the cart button adds: the cheapest one that can be bought. */
  p: Product;
  copies: number;
  units: number;
  langs: string[];
  minCents: number;
};

const ASIA = new Set(["JP", "JA", "KO", "KR", "ZH", "ZH-TW", "ZH-CN", "TH", "ID", "CN", "TW"]);
/** "eu" for European prints (EN, DE, FR, IT, ES, PT, NL …), "asia" for Asian prints (JP, KO, ZH, TH, ID). */
export const langRegion = (code: string | null | undefined): "eu" | "asia" | null =>
  !code ? null : ASIA.has(code.toUpperCase()) ? "asia" : "eu";

const keyOf = (p: Product) =>
  p.card_id != null ? `c${p.card_id}` : `${p.game}|${(p.set_code ?? p.set_name ?? "").toLowerCase()}|${(p.card_number ?? "").toLowerCase()}|${(p.name_en ?? p.name_de ?? "").toLowerCase()}`;

/** Groups an already filtered and sorted list; the groups keep the order of their first copy. Only single cards are grouped (slabs, sealed … stay single). */
export function groupCopies(list: Product[]): CardGroup[] {
  const map = new Map<string, Product[]>();
  const order: string[] = [];
  for (const p of list) {
    const k = p.kind !== "single" ? `g${p.id}` : keyOf(p);
    const g = map.get(k);
    if (g) g.push(p); else { map.set(k, [p]); order.push(k); }
  }
  return order.map((k) => {
    const copies = map.get(k)!;
    const buyable = copies.filter((c) => c.stock > 0 || c.status === "preorder");
    const pool = buyable.length ? buyable : copies;
    const p = pool.reduce((a, b) => (b.price_cents < a.price_cents ? b : a));
    return {
      p,
      copies: copies.length,
      units: copies.reduce((n, c) => n + Math.max(0, c.stock), 0),
      langs: [...new Set(copies.map((c) => (c.card_language ?? "").toUpperCase()).filter(Boolean))],
      minCents: p.price_cents,
    };
  });
}
