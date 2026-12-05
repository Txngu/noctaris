import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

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
    toggleWish: (productId) =>
      setWishlist((w) => (w.includes(productId) ? w.filter((id) => id !== productId) : [...w, productId])),
    isWished: (productId) => wishlist.includes(productId),
  };

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreCtx);
  if (!ctx) throw new Error("useStore outside provider");
  return ctx;
}
