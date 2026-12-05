import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "./auth";
import { supabase } from "./supabase";

/**
 * Cart and wishlist live in localStorage so guests keep them between visits.
 * Prices are never stored here – they are always re-read from the database
 * at checkout, so a stale or edited localStorage cannot change a price.
 */

export type CartLine = { productId: string; qty: number };

type Store = {
  cart: CartLine[];
  cartCount: number;
  addToCart: (productId: string, qty?: number) => void;
  setQty: (productId: string, qty: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  wishlist: string[];
  toggleWish: (productId: string) => void;
  isWished: (productId: string) => boolean;
};

const StoreCtx = createContext<Store | null>(null);

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked – state still works for this visit */
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartLine[]>(() => load("noctaris-cart", []));
  const [wishlist, setWishlist] = useState<string[]>(() => load("noctaris-wishlist", []));

  useEffect(() => save("noctaris-cart", cart), [cart]);
  useEffect(() => save("noctaris-wishlist", wishlist), [wishlist]);

  // Signed in: the wishlist is also kept in the account (needed for "back in stock" e-mails).
  const { user } = useAuth();
  useEffect(() => {
    if (!user || !supabase) return;
    let alive = true;
    (async () => {
      const { data } = await supabase!.from("wishlist").select("product_id");
      const server = (data ?? []).map((r: { product_id: string }) => r.product_id);
      const local = load<string[]>("noctaris-wishlist", []);
      const missing = local.filter((id) => !server.includes(id));
      // One by one: a product that no longer exists must not block the others.
      await Promise.all(missing.map((product_id) => supabase!.from("wishlist").upsert({ user_id: user.id, product_id }, { onConflict: "user_id,product_id", ignoreDuplicates: true })));
      if (alive) setWishlist([...new Set([...server, ...local])]);
    })();
    return () => { alive = false; };
  }, [user]);

  const value: Store = {
    cart,
    cartCount: cart.reduce((n, l) => n + l.qty, 0),
    addToCart: (productId, qty = 1) =>
      setCart((c) => {
        const line = c.find((l) => l.productId === productId);
        return line
          ? c.map((l) => (l.productId === productId ? { ...l, qty: l.qty + qty } : l))
          : [...c, { productId, qty }];
      }),
    setQty: (productId, qty) =>
      setCart((c) => (qty <= 0 ? c.filter((l) => l.productId !== productId) : c.map((l) => (l.productId === productId ? { ...l, qty } : l)))),
    removeFromCart: (productId) => setCart((c) => c.filter((l) => l.productId !== productId)),
    clearCart: () => setCart([]),
    wishlist,
    toggleWish: (productId) => {
      const on = !wishlist.includes(productId);
      setWishlist((w) => (on ? [...w, productId] : w.filter((id) => id !== productId)));
      if (user && supabase) {
        if (on) supabase.from("wishlist").upsert({ user_id: user.id, product_id: productId }, { onConflict: "user_id,product_id", ignoreDuplicates: true }).then(() => undefined);
        else supabase.from("wishlist").delete().match({ user_id: user.id, product_id: productId }).then(() => undefined);
      }
    },
    isWished: (productId) => wishlist.includes(productId),
  };

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreCtx);
  if (!ctx) throw new Error("useStore outside provider");
  return ctx;
}
