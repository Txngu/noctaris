export function tradePayout(marketCents: number, pct: number | null | undefined): number | null;
export function tradeTotals(lines: { qty: number; price_cents: number | null }[], cashPct: number | null | undefined, creditPct: number | null | undefined): {
  items: number; cards: number; market: number; cash: number | null; credit: number | null; missing: number; diff: number | null;
};
export function parsePrice(input: string | number | null | undefined): number | null;
