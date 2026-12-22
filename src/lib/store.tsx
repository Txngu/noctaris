import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "./auth";
import { supabase } from "./supabase";
import { applyDiff } from "../shared/cartMerge.mjs";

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
  /** After a confirmed payment: takes the bought quantities out of the cart (items added later stay). */
  removeBought: (lines: CartLine[]) => void;
  /** Shows a notice on the cart page (e.g. quantity lowered to the stock). */
  addCartNotices: (n: CartNotice[]) => void;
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

/** Bring the account cart from `before` to `after` (only the lines that changed). Returns false if the database refused. */
async function writeCart(userId: string, before: CartLine[], after: CartLine[]): Promise<boolean> {
  if (!supabase) return false;
  const gone = before.filter((b) => !after.some((a) => a.productId === b.productId)).map((b) => b.productId);
  const changed = after.filter((a) => before.find((b) => b.productId === a.productId)?.qty !== a.qty);
  if (gone.length) {
    const { error } = await supabase.from("cart_items").delete().eq("user_id", userId).in("product_id", gone);
    if (error) return false;
  }
  if (changed.length) {
    const { error } = await supabase.from("cart_items").upsert(
      changed.map((l) => ({ user_id: userId, product_id: l.productId, qty: Math.min(999, l.qty), updated_at: new Date().toISOString() })),
      { onConflict: "user_id,product_id" },
    );
    if (error) return false;
  }
  return true;
}

/** Only sensible lines: one per product, whole numbers 1–999 (a broken or edited localStorage can't break the cart). */
function cleanLines(v: unknown): CartLine[] {
  if (!Array.isArray(v)) return [];
  const m = new Map<string, number>();
  for (const l of v as Partial<CartLine>[]) {
    const q = Math.floor(Number(l?.qty));
    if (typeof l?.productId === "string" && l.productId && q > 0) m.set(l.productId, Math.min(999, (m.get(l.productId) ?? 0) + q));
  }
  return [...m].map(([productId, qty]) => ({ productId, qty }));
}
const sameCart = (a: CartLine[], b: CartLine[]) => a.length === b.length && a.every((l, i) => b[i]?.productId === l.productId && b[i]?.qty === l.qty);

// Whose cart is in this browser: "guest", or the account id it is a copy of.
// A copy of the account cart must never be merged back (that brought bought items back into the cart).
const OWNER = "noctaris-cart-owner";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartLine[]>(() => cleanLines(load("noctaris-cart", [])));
  const [wishlist, setWishlist] = useState<string[]>(() => load("noctaris-wishlist", []));

  // Signed in: the wishlist is also kept in the account (needed for "back in stock" e-mails).
  const { user, ready } = useAuth();

  // The owner becomes the account only after the merge below; while the login is still being checked nothing is decided.
  useEffect(() => { save("noctaris-cart", cart); if (ready && !user) save(OWNER, "guest"); }, [cart, user, ready]);
  useEffect(() => save("noctaris-wishlist", wishlist), [wishlist]);
  // Same cart in every tab of this browser (guests; signed-in tabs also reload from the account on focus).
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key !== "noctaris-cart" || e.newValue == null) return;
      try { const next = cleanLines(JSON.parse(e.newValue)); setCart((c) => (sameCart(c, next) ? c : next)); } catch { /* ignore */ } // saved again here too (harmless: same target)
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);

  // ─── Account cart ───────────────────────────────────────────
  // Signed in, the account cart (cart_items) is the truth and this browser keeps a copy.
  // Rules that stop removed items from coming back (bug 19 Dec 2026):
  //  • every sync step runs one after the other (queue) – a slow reload can't overwrite a newer change;
  //  • a change made in this browser that is not yet in the account ("dirty") always wins over the account copy;
  //  • a write only counts as saved when the database confirmed it, otherwise it is tried again.
  const [cartNotices, setCartNotices] = useState<CartNotice[]>([]);
  const synced = useRef<CartLine[] | null>(null); // last state confirmed in the account (null = not loaded)
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const dirty = useRef(false); // local change not yet confirmed by the account
  const ver = useRef(0); // counts the customer's own cart changes
  const initialCart = useRef(cart); // the browser copy at page load (base for changes made before the account loaded)
  const fromServer = useRef(false); // the next cart change came from the account, not from the customer
  const mounted = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = (job: () => Promise<void>) => { queue.current = queue.current.then(job, job); };
  const lastUser = useRef<string | null>(null);
  const userId = user?.id ?? null;

  const push = async (uid: string) => {
    if (!synced.current || !dirty.current) return;
    const target = cartRef.current;
    if (await writeCart(uid, synced.current, target)) {
      synced.current = target;
      if (cartRef.current === target) dirty.current = false;
    }
  };

  useEffect(() => {
    if (!supabase) return;
    // Signed out after being signed in → the cart stays in the account, not on this browser.
    if (!userId) {
      if (lastUser.current) { fromServer.current = true; setCart([]); }
      lastUser.current = null;
      synced.current = null;
      dirty.current = false;
      return;
    }
    lastUser.current = userId;
    let alive = true;
    const loadAndMerge = async () => {
      const startCart = cartRef.current;
      const startVer = ver.current;
      const { data, error } = await supabase!.from("cart_items").select("product_id,qty");
      if (error || !alive) return;
      const server = (data ?? []).map((r: { product_id: string; qty: number }) => ({ productId: r.product_id, qty: r.qty }));
      const owner = load<string | null>(OWNER, null);
      const guest = owner === "guest" || owner == null;
      let merged: CartLine[];
      if (guest) {
        // A GUEST cart (filled before logging in) is added to the account cart once (larger quantity wins).
        const m = new Map<string, number>(server.map((l): [string, number] => [l.productId, l.qty]));
        for (const l of cleanLines(startCart)) m.set(l.productId, Math.max(m.get(l.productId) ?? 0, l.qty));
        merged = [...m].map(([productId, qty]) => ({ productId, qty }));
      } else if (dirty.current) {
        // Changes made here and not yet saved: apply exactly those changes to the fresh account cart
        // (a removed item stays removed, items added on another device stay too).
        merged = applyDiff(server, synced.current ?? initialCart.current, startCart);
      } else {
        merged = server; // the account cart is the truth
      }
      // Check against current stock/status.
      const ids = merged.map((l) => l.productId);
      const notices: CartNotice[] = [];
      if (ids.length) {
        const { data: prods } = await supabase!.from("products").select("id,stock,status").in("id", ids);
        type P = { id: string; stock: number; status: string };
        const byId = new Map<string, P>(((prods ?? []) as P[]).map((p): [string, P] => [p.id, p]));
        merged = merged.flatMap((l): CartLine[] => {
          const p = byId.get(l.productId);
          if (!p || p.status === "draft" || p.status === "coming_soon" || (p.status === "active" && p.stock <= 0)) {
            notices.push({ productId: l.productId, kind: "removed" });
            return [];
          }
          if (p.status === "active" && l.qty > p.stock) {
            notices.push({ productId: l.productId, kind: "reduced", qty: p.stock });
            return [{ ...l, qty: p.stock }];
          }
          return [l];
        });
      }
      if (!alive) return;
      if (!(await writeCart(userId, server, merged)) || !alive) return;
      save(OWNER, userId); // from now on this browser holds a copy of the account cart
      synced.current = merged;
      // The customer changed the cart while this was running: keep those changes on top.
      const final = ver.current !== startVer ? applyDiff(merged, startCart, cartRef.current) : merged;
      dirty.current = !sameCart(final, merged);
      if (!sameCart(cartRef.current, final)) { fromServer.current = true; setCart(final); }
      if (dirty.current) enqueue(() => push(userId));
      if (notices.length) setCartNotices(notices);
    };
    enqueue(loadAndMerge);
    // Another device may have changed the cart: reload when the tab gets focus again (after pending saves).
    const onFocus = () => { if (synced.current) enqueue(loadAndMerge); };
    window.addEventListener("focus", onFocus);
    return () => { alive = false; window.removeEventListener("focus", onFocus); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // Every change made by the customer while signed in is saved to the account (queued, retried until confirmed).
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (fromServer.current) { fromServer.current = false; return; }
    ver.current += 1;
    dirty.current = true;
    if (!userId || !supabase || !synced.current) return; // saved by loadAndMerge as soon as the account cart is loaded
    const uid = userId;
    enqueue(() => push(uid));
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
        const n = Math.max(1, Math.floor(qty));
        const line = c.find((l) => l.productId === productId);
        return line
          ? c.map((l) => (l.productId === productId ? { ...l, qty: Math.min(999, l.qty + n) } : l))
          : [...c, { productId, qty: n }];
      }),
    setQty: (productId, qty) =>
      setCart((c) => (qty <= 0 ? c.filter((l) => l.productId !== productId) : c.map((l) => (l.productId === productId ? { ...l, qty: Math.min(999, Math.floor(qty)) } : l)))),
    removeFromCart: (productId) => setCart((c) => c.filter((l) => l.productId !== productId)),
    clearCart: () => setCart([]),
    removeBought: (bought) =>
      setCart((c) => c.flatMap((l) => {
        const b = bought.find((x) => x.productId === l.productId)?.qty ?? 0;
        return l.qty - b > 0 ? [{ ...l, qty: l.qty - b }] : [];
      })),
    addCartNotices: (n) => setCartNotices((old) => [...old.filter((o) => !n.some((x) => x.productId === o.productId)), ...n]),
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
