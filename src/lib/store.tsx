import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "./auth";
import { supabase } from "./supabase";

/**
 * Guests: cart and wishlist live in localStorage (kept between visits).
 * Signed in: the cart is saved in the account (cart_items) and follows the customer to every device;
 * on login the guest cart is merged into it (no duplicates, quantities checked against stock).
 * Prices are never stored – they are always re-read from the database at checkout.
 */

/** What changed when carts were merged / checked (shown on the cart page). */
export type CartNotice = { productId: string; kind: "removed" | "reduced"; qty?: number };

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
  cartNotices: CartNotice[];
  dismissCartNotices: () => void;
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

/** Bring the account cart from `before` to `after` (only the lines that changed). */
async function writeCart(userId: string, before: CartLine[], after: CartLine[]) {
  if (!supabase) return;
  const gone = before.filter((b) => !after.some((a) => a.productId === b.productId)).map((b) => b.productId);
  const changed = after.filter((a) => before.find((b) => b.productId === a.productId)?.qty !== a.qty);
  if (gone.length) await supabase.from("cart_items").delete().eq("user_id", userId).in("product_id", gone);
  if (changed.length) {
    await supabase.from("cart_items").upsert(
      changed.map((l) => ({ user_id: userId, product_id: l.productId, qty: Math.min(999, l.qty), updated_at: new Date().toISOString() })),
      { onConflict: "user_id,product_id" },
    );
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartLine[]>(() => load("noctaris-cart", []));
  const [wishlist, setWishlist] = useState<string[]>(() => load("noctaris-wishlist", []));

  useEffect(() => save("noctaris-cart", cart), [cart]);
  useEffect(() => save("noctaris-wishlist", wishlist), [wishlist]);

  // Signed in: the wishlist is also kept in the account (needed for "back in stock" e-mails).
  const { user } = useAuth();

  // ─── Account cart ───────────────────────────────────────────
  const [cartNotices, setCartNotices] = useState<CartNotice[]>([]);
  const synced = useRef<CartLine[] | null>(null); // last state known to be in the account (null = not loaded)
  const lastUser = useRef<string | null>(null);
  useEffect(() => {
    if (!supabase) return;
    // Signed out after being signed in → the cart stays in the account, not on this browser.
    if (!user) {
      if (lastUser.current) setCart([]);
      lastUser.current = null;
      synced.current = null;
      return;
    }
    lastUser.current = user.id;
    let alive = true;
    const loadAndMerge = async () => {
      const { data, error } = await supabase!.from("cart_items").select("product_id,qty");
      if (error || !alive) return;
      const server = (data ?? []).map((r: { product_id: string; qty: number }) => ({ productId: r.product_id, qty: r.qty }));
      const local = load<CartLine[]>("noctaris-cart", []);
      // Merge: one line per product, the larger quantity (the local cart may be a copy of the account cart).
      const merged = new Map<string, number>();
      for (const l of [...server, ...local]) merged.set(l.productId, Math.max(merged.get(l.productId) ?? 0, l.qty));
      // Check against current stock/status.
      const ids = [...merged.keys()];
      const notices: CartNotice[] = [];
      if (ids.length) {
        const { data: prods } = await supabase!.from("products").select("id,stock,status").in("id", ids);
        const byId = new Map((prods ?? []).map((p: { id: string; stock: number; status: string }) => [p.id, p]));
        for (const id of ids) {
          const p = byId.get(id);
          const want = merged.get(id)!;
          if (!p || p.status === "draft" || p.status === "coming_soon" || (p.status === "active" && p.stock <= 0)) {
            merged.delete(id);
            notices.push({ productId: id, kind: "removed" });
          } else if (p.status === "active" && want > p.stock) {
            merged.set(id, p.stock);
            notices.push({ productId: id, kind: "reduced", qty: p.stock });
          }
        }
      }
      const next = [...merged].map(([productId, qty]) => ({ productId, qty }));
      if (!alive) return;
      await writeCart(user.id, server, next);
      synced.current = next;
      setCart(next);
      if (notices.length) setCartNotices(notices);
    };
    loadAndMerge();
    // Another device may have changed the cart: reload when the tab gets focus again.
    const onFocus = () => synced.current && loadAndMerge();
    window.addEventListener("focus", onFocus);
    return () => { alive = false; window.removeEventListener("focus", onFocus); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Every change while signed in is saved to the account.
  useEffect(() => {
    if (!user || !supabase || !synced.current) return;
    const before = synced.current;
    synced.current = cart;
    writeCart(user.id, before, cart).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart]);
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
    cartNotices,
    dismissCartNotices: () => setCartNotices([]),
  };

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreCtx);
  if (!ctx) throw new Error("useStore outside provider");
  return ctx;
}
