// Pure binder operations on a draft. None of them ever overwrites a card: a move onto a card swaps,
// adds only use free positions, sorting only re-orders cards among the positions they already use.
import { RARITY_RANK, pageOf, subtypeOf, variantsOf, type CardInfo, type Draft, type Limits, type Organize, type Slot, type Variant } from "./binder3";

export type OpError = "lockedCard" | "lockedPage" | "cardLimit" | "pageLimit" | "noSpace" | "replaceLocked";
export type OpResult = { ok: true; draft: Draft; placed?: number[] } | { ok: false; error: OpError };

export const capacity = (d: Draft) => d.pages * d.slots;
export const pageLocked = (d: Draft, page: number) => d.page_meta.some((p) => p.page === page && p.locked);
export const slotAt = (d: Draft, pos: number) => d.items.find((s) => s.pos === pos);
export const lastUsedPage = (d: Draft) => (d.items.length ? pageOf(Math.max(...d.items.map((s) => s.pos)), d.slots) : -1);

/** Free positions on pages that are not locked, in order, optionally starting at one page. */
export function freePositions(d: Draft, startPage = 0, onlyPage: number | null = null): number[] {
  const used = new Set(d.items.map((s) => s.pos));
  const out: number[] = [];
  const first = onlyPage ?? startPage;
  const last = onlyPage ?? d.pages - 1;
  for (let p = first; p <= last; p++) {
    if (pageLocked(d, p)) continue;
    for (let i = p * d.slots; i < (p + 1) * d.slots; i++) if (!used.has(i)) out.push(i);
  }
  return out;
}

export type NewCard = { card: CardInfo; variant: Variant; lang: string; qty: number };

/**
 * Put cards into free positions. With `fromPage` the search starts there (current page first), else at the start.
 * Missing space: new pages at the end if `grow` (within the page limit), otherwise "noSpace".
 */
export function placeCards(d: Draft, cards: NewCard[], limits: Limits, opts: { fromPage?: number; onlyPage?: number; grow?: boolean } = {}): OpResult {
  const copies = cards.flatMap((c) => Array.from({ length: Math.max(0, c.qty) }, () => c));
  if (d.items.length + copies.length > limits.binder_max_cards) return { ok: false, error: "cardLimit" };
  let draft = d;
  let free = opts.onlyPage != null ? freePositions(d, 0, opts.onlyPage) : [...freePositions(d, opts.fromPage ?? 0), ...(opts.fromPage ? freePositions(d, 0).filter((p) => p < (opts.fromPage ?? 0) * d.slots) : [])];
  if (free.length < copies.length) {
    if (!opts.grow || opts.onlyPage != null) return { ok: false, error: "noSpace" };
    const extra = Math.ceil((copies.length - free.length) / d.slots);
    if (d.pages + extra > limits.binder_max_pages) return { ok: false, error: "pageLimit" };
    draft = { ...d, pages: d.pages + extra };
    free = [...free, ...Array.from({ length: extra * d.slots }, (_, i) => d.pages * d.slots + i)];
  }
  const placed = copies.map((_, i) => free[i]);
  const items: Slot[] = [...draft.items, ...copies.map((c, i) => ({ pos: placed[i], card_id: c.card.id, variant: c.variant, lang: c.lang, missing: false, flipped: false, locked: false }))];
  return { ok: true, draft: { ...draft, items: items.sort((a, b) => a.pos - b.pos) }, placed };
}

/** Move a card to another position. Occupied target = swap (never overwrite). Locked cards/pages are respected. */
export function moveCard(d: Draft, from: number, to: number): OpResult {
  if (from === to) return { ok: true, draft: d };
  const a = slotAt(d, from);
  if (!a) return { ok: true, draft: d };
  const b = slotAt(d, to);
  if (a.locked || b?.locked) return { ok: false, error: "lockedCard" };
  if (pageLocked(d, pageOf(from, d.slots)) || pageLocked(d, pageOf(to, d.slots))) return { ok: false, error: "lockedPage" };
  const items = d.items.map((s) => (s === a ? { ...s, pos: to } : s === b ? { ...s, pos: from } : s));
  return { ok: true, draft: { ...d, items: items.sort((x, y) => x.pos - y.pos) } };
}

export function updateSlot(d: Draft, pos: number, patch: Partial<Slot>): Draft {
  return { ...d, items: d.items.map((s) => (s.pos === pos ? { ...s, ...patch } : s)) };
}

export function removeCard(d: Draft, pos: number): OpResult {
  const s = slotAt(d, pos);
  if (!s) return { ok: true, draft: d };
  if (s.locked) return { ok: false, error: "lockedCard" };
  if (pageLocked(d, pageOf(pos, d.slots))) return { ok: false, error: "lockedPage" };
  return { ok: true, draft: { ...d, items: d.items.filter((x) => x !== s) } };
}

/** Remove every card that is not locked and not on a locked page. Positions of the rest stay. */
export function clearBinder(d: Draft): { draft: Draft; kept: number } {
  const keep = d.items.filter((s) => s.locked || pageLocked(d, pageOf(s.pos, d.slots)));
  return { draft: { ...d, items: keep }, kept: keep.length };
}

export function setPageMeta(d: Draft, page: number, patch: Partial<{ label: string; locked: boolean }>): Draft {
  const cur = d.page_meta.find((p) => p.page === page) ?? { page, label: "", locked: false };
  return { ...d, page_meta: [...d.page_meta.filter((p) => p.page !== page), { ...cur, ...patch }].sort((a, b) => a.page - b.page) };
}

export function addPage(d: Draft, limits: Limits): OpResult {
  if (d.pages + 1 > limits.binder_max_pages) return { ok: false, error: "pageLimit" };
  return { ok: true, draft: { ...d, pages: d.pages + 1 } };
}

/** Insert an empty page after `page`: cards and labels behind it move one page back. */
export function insertPageAfter(d: Draft, page: number, limits: Limits): OpResult {
  if (d.pages + 1 > limits.binder_max_pages) return { ok: false, error: "pageLimit" };
  const cut = (page + 1) * d.slots;
  return {
    ok: true,
    draft: {
      ...d,
      pages: d.pages + 1,
      items: d.items.map((s) => (s.pos >= cut ? { ...s, pos: s.pos + d.slots } : s)),
      page_meta: d.page_meta.map((p) => (p.page > page ? { ...p, page: p.page + 1 } : p)),
    },
  };
}

/** Remove a page only if it is empty and not locked; later pages move up. */
export function removeEmptyPage(d: Draft, page: number): Draft | null {
  if (d.pages <= 1 || pageLocked(d, page) || d.items.some((s) => pageOf(s.pos, d.slots) === page)) return null;
  const cut = (page + 1) * d.slots;
  return {
    ...d,
    pages: d.pages - 1,
    items: d.items.map((s) => (s.pos >= cut ? { ...s, pos: s.pos - d.slots } : s)),
    page_meta: d.page_meta.filter((p) => p.page !== page).map((p) => (p.page > page ? { ...p, page: p.page - 1 } : p)),
  };
}

/** New grid: positions keep their order, page count grows if needed. */
export function changeGrid(d: Draft, cols: number, slots: number, limits: Limits): OpResult {
  const maxPos = d.items.length ? Math.max(...d.items.map((s) => s.pos)) : -1;
  const pages = Math.max(1, Math.ceil(Math.max(capacity(d), maxPos + 1) / slots));
  if (pages > limits.binder_max_pages) return { ok: false, error: "pageLimit" };
  return { ok: true, draft: { ...d, cols, slots, pages } };
}

// ─── Sorting (Organize) ─────────────────────────────────────────────────────
const typeOf = (c?: CardInfo) => c?.details?.types?.[0] ?? (c?.category && c.category !== "Pokemon" ? `~${c.category}` : "~");
const dexOf = (c?: CardInfo) => c?.details?.dex_id?.[0] ?? 99999;
const cmpStr = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const bySet = (a?: CardInfo, b?: CardInfo) => cmpStr(a?.release_date ?? "9999", b?.release_date ?? "9999") || (a?.set_id ?? 0) - (b?.set_id ?? 0) || cmpStr(a?.number ?? "", b?.number ?? "");

/**
 * Re-order the cards that may move (not locked, not on a locked page) among the positions they already use.
 * Locked cards and pages stay exactly where they are. Nothing is removed or overwritten.
 */
export function organize(d: Draft, key: Organize, cards: Map<number, CardInfo>, price: (s: Slot) => number | null): Draft {
  if (key === "custom") return d;
  const movable = d.items.filter((s) => !s.locked && !pageLocked(d, pageOf(s.pos, d.slots)));
  const positions = movable.map((s) => s.pos).sort((a, b) => a - b);
  const c = (s: Slot) => cards.get(s.card_id);
  const cmp: Record<Exclude<Organize, "custom">, (a: Slot, b: Slot) => number> = {
    set: (a, b) => bySet(c(a), c(b)),
    rarity: (a, b) => RARITY_RANK(c(a)?.rarity ?? null) - RARITY_RANK(c(b)?.rarity ?? null) || bySet(c(a), c(b)),
    number: (a, b) => cmpStr(c(a)?.number ?? "", c(b)?.number ?? "") || bySet(c(a), c(b)),
    dex: (a, b) => dexOf(c(a)) - dexOf(c(b)) || bySet(c(a), c(b)),
    type: (a, b) => cmpStr(typeOf(c(a)), typeOf(c(b))) || dexOf(c(a)) - dexOf(c(b)),
    subtype: (a, b) => cmpStr(subtypeOf(c(a)?.name ?? "") ?? "~", subtypeOf(c(b)?.name ?? "") ?? "~") || cmpStr(c(a)?.name ?? "", c(b)?.name ?? ""),
    name: (a, b) => cmpStr(c(a)?.name ?? "", c(b)?.name ?? ""),
    artist: (a, b) => cmpStr(c(a)?.details?.illustrator ?? "~", c(b)?.details?.illustrator ?? "~") || bySet(c(a), c(b)),
    price: (a, b) => (price(b) ?? -1) - (price(a) ?? -1) || bySet(c(a), c(b)),
    rarity_type: (a, b) => RARITY_RANK(c(a)?.rarity ?? null) - RARITY_RANK(c(b)?.rarity ?? null) || cmpStr(typeOf(c(a)), typeOf(c(b))),
    type_rarity: (a, b) => cmpStr(typeOf(c(a)), typeOf(c(b))) || RARITY_RANK(c(a)?.rarity ?? null) - RARITY_RANK(c(b)?.rarity ?? null),
  };
  const sorted = [...movable].sort(cmp[key]);
  const moved = new Map(sorted.map((s, i) => [s, positions[i]]));
  return { ...d, items: d.items.map((s) => (moved.has(s) ? { ...s, pos: moved.get(s)! } : s)).sort((a, b) => a.pos - b.pos) };
}

// ─── Whole sets ─────────────────────────────────────────────────────────────
export type Placement = "replace" | "start" | "end";
export type SetPlan = { copies: { card: CardInfo; variant: Variant }[]; noData: number };

/** Every card once per chosen variant – only variants the printing really has (cards without data: normal). */
export function planSet(cards: CardInfo[], variants: Variant[]): SetPlan {
  const copies: SetPlan["copies"] = [];
  let noData = 0;
  for (const c of cards) {
    const has = variantsOf(c);
    if (!c.details?.variants) noData++;
    for (const v of variants) if (has.includes(v)) copies.push({ card: c, variant: v });
  }
  return { copies, noData };
}

export type SetImpact = { cards: number; capacityBefore: number; occupied: number; addPositions: number; pagesAdded: number; pagesAfter: number; capacityAfter: number };

export function setImpact(d: Draft, n: number, placement: Placement, buffer: number): SetImpact {
  const setPages = Math.max(1, Math.ceil(n / d.slots));
  const used = lastUsedPage(d) + 1;
  let pagesAfter: number;
  if (placement === "replace") pagesAfter = Math.max(setPages + buffer, 1);
  else if (placement === "start") pagesAfter = Math.max(d.pages, used) + setPages + buffer;
  else pagesAfter = Math.max(d.pages, used + buffer + setPages);
  return {
    cards: n, capacityBefore: capacity(d), occupied: d.items.length, addPositions: n,
    pagesAdded: Math.max(0, pagesAfter - d.pages), pagesAfter, capacityAfter: pagesAfter * d.slots,
  };
}

export function applySet(d: Draft, plan: SetPlan, placement: Placement, buffer: number, lang: string, limits: Limits): OpResult {
  const n = plan.copies.length;
  const imp = setImpact(d, n, placement, buffer);
  const keepCount = placement === "replace" ? 0 : d.items.length;
  if (keepCount + n > limits.binder_max_cards) return { ok: false, error: "cardLimit" };
  if (imp.pagesAfter > limits.binder_max_pages) return { ok: false, error: "pageLimit" };
  const fresh = (start: number): Slot[] => plan.copies.map((c, i) => ({ pos: start + i, card_id: c.card.id, variant: c.variant, lang, missing: false, flipped: false, locked: false }));
  if (placement === "replace") {
    if (d.items.some((s) => s.locked) || d.page_meta.some((p) => p.locked)) return { ok: false, error: "replaceLocked" };
    return { ok: true, draft: { ...d, pages: imp.pagesAfter, items: fresh(0), page_meta: [] } };
  }
  if (placement === "start") {
    const shiftPages = Math.ceil(n / d.slots) + buffer;
    const shift = shiftPages * d.slots;
    return {
      ok: true,
      draft: {
        ...d,
        pages: imp.pagesAfter,
        items: [...fresh(0), ...d.items.map((s) => ({ ...s, pos: s.pos + shift }))],
        page_meta: d.page_meta.map((p) => ({ ...p, page: p.page + shiftPages })),
      },
    };
  }
  const startPage = lastUsedPage(d) + 1 + buffer;
  return { ok: true, draft: { ...d, pages: imp.pagesAfter, items: [...d.items, ...fresh(startPage * d.slots)] } };
}
