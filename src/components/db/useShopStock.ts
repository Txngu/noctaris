import { useMemo } from "react";
import { useQuery } from "../../data/useQuery";
import { fetchStockForCards, type CardStock } from "../../data/shop";

/** Live shop stock for a list of cards (not cached, so stock changes show at once). */
export function useShopStock(cardIds: number[]) {
  const key = useMemo(() => {
    // Short key: count + a cheap checksum of the ids.
    let h = 0;
    for (const id of cardIds) h = (h * 31 + id) | 0;
    return `stock-${cardIds.length}-${h}`;
  }, [cardIds]);
  const q = useQuery(key, (db) => (cardIds.length ? fetchStockForCards(db, cardIds) : Promise.resolve(new Map<number, CardStock>())), { cache: false });
  return { ready: q.status === "ok", stock: q.status === "ok" ? q.data : new Map<number, CardStock>() };
}
