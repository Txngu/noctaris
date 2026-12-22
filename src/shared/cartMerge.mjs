// Cart merge rule shared by the store (src/lib/store.tsx) and tests/cartMerge.test.mjs.
// Lines are { productId, qty }.

/** `target` plus exactly the changes that turned `from` into `to` (quantity changed, added or removed). */
export function applyDiff(target, from, to) {
  const m = new Map(target.map((l) => [l.productId, l.qty]));
  const f = new Map(from.map((l) => [l.productId, l.qty]));
  const t = new Map(to.map((l) => [l.productId, l.qty]));
  for (const id of new Set([...f.keys(), ...t.keys()])) {
    const before = f.get(id) ?? 0, after = t.get(id) ?? 0;
    if (before === after) continue;
    if (after > 0) m.set(id, after); else m.delete(id);
  }
  return [...m].map(([productId, qty]) => ({ productId, qty }));
}
