import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { fetchMyItemsForCards, setQuantity, setWanted, type CollectionItem } from "../../data/catalog";

/**
 * Signed-in user's collection state for a list of cards, with optimistic
 * updates that roll back if saving fails.
 */
export function useMyCards(cardIds: number[]) {
  const { user } = useAuth();
  const [items, setItems] = useState<CollectionItem[]>([]);
  const [wants, setWants] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const key = cardIds.join(",");

  useEffect(() => {
    if (!user || !supabase || !cardIds.length) {
      setItems([]);
      setWants(new Set());
      return;
    }
    let alive = true;
    fetchMyItemsForCards(supabase, cardIds)
      .then((r) => {
        if (!alive) return;
        setItems(r.items);
        setWants(r.wants);
      })
      .catch((e) => alive && setError(String(e.message ?? e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, key]);

  const ownedQty = useCallback((cardId: number) => items.filter((i) => i.card_id === cardId).reduce((n, i) => n + i.quantity, 0), [items]);

  const save = useCallback(
    async (next: CollectionItem) => {
      if (!user || !supabase) return;
      const prev = items;
      const match = (i: CollectionItem) => i.card_id === next.card_id && i.condition === next.condition && i.foil === next.foil && (i.lang ?? "") === (next.lang ?? "");
      setItems((list) => (next.quantity <= 0 ? list.filter((i) => !match(i)) : list.some(match) ? list.map((i) => (match(i) ? next : i)) : [...list, next]));
      try {
        await setQuantity(supabase, user.id, next);
        setError(null);
      } catch (e) {
        setItems(prev);
        setError(String((e as Error).message ?? e));
      }
    },
    [user, items],
  );

  /** Quick "+": one more near-mint, non-foil copy in the given card language. */
  const addOne = useCallback(
    (cardId: number, lang = "") => {
      const cur = items.find((i) => i.card_id === cardId && i.condition === "NM" && !i.foil && (i.lang ?? "") === lang);
      return save({ card_id: cardId, condition: "NM", foil: false, lang, quantity: (cur?.quantity ?? 0) + 1 });
    },
    [items, save],
  );

  /** Copies owned of this card in exactly this card language. */
  const ownedIn = useCallback((cardId: number, lang: string) => items.filter((i) => i.card_id === cardId && (i.lang ?? "") === lang).reduce((n, i) => n + i.quantity, 0), [items]);

  const toggleWant = useCallback(
    async (cardId: number) => {
      if (!user || !supabase) return;
      const was = wants.has(cardId);
      setWants((w) => {
        const n = new Set(w);
        if (was) n.delete(cardId);
        else n.add(cardId);
        return n;
      });
      try {
        await setWanted(supabase, user.id, cardId, !was);
      } catch (e) {
        setWants((w) => {
          const n = new Set(w);
          if (was) n.add(cardId);
          else n.delete(cardId);
          return n;
        });
        setError(String((e as Error).message ?? e));
      }
    },
    [user, wants],
  );

  return { signedIn: !!user, items, wants, ownedQty, ownedIn, save, addOne, toggleWant, error };
}
