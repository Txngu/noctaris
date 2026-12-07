// The tray: cards picked in "Add cards" but not yet placed in a binder. Kept in this browser.
import { useCallback, useEffect, useState } from "react";
import type { CardInfo, Variant } from "../../data/binder3";

export type TrayItem = { card: CardInfo; variant: Variant; lang: string; qty: number };
const KEY = "noc-binder-tray";
const read = (): TrayItem[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as TrayItem[]; } catch { return []; }
};

export function useTray() {
  const [items, setItems] = useState<TrayItem[]>(read);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* ignore */ }
  }, [items]);
  const same = (a: TrayItem, b: Pick<TrayItem, "card" | "variant" | "lang">) => a.card.id === b.card.id && a.variant === b.variant && a.lang === b.lang;
  const add = useCallback((list: TrayItem[]) => setItems((cur) => {
    const next = [...cur];
    for (const it of list) {
      const i = next.findIndex((x) => same(x, it));
      if (i >= 0) next[i] = { ...next[i], qty: Math.min(99, next[i].qty + it.qty) };
      else next.push(it);
    }
    return next;
  }), []);
  const setQty = useCallback((it: TrayItem, qty: number) => setItems((cur) => (qty <= 0 ? cur.filter((x) => !same(x, it)) : cur.map((x) => (same(x, it) ? { ...x, qty: Math.min(99, qty) } : x)))), []);
  const clear = useCallback(() => setItems([]), []);
  const count = items.reduce((n, x) => n + x.qty, 0);
  return { items, add, setQty, clear, count };
}
export type Tray = ReturnType<typeof useTray>;
