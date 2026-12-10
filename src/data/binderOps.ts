// Pure binder operations on a draft. None of them ever overwrites, duplicates or loses a card: a move onto a card
// swaps, adds only use free positions, sorting and closing gaps only change positions. Every card copy keeps its uid
// (and with it its variant, language, personal price and notes). `checkIntegrity` proves this before anything is saved.
import { RARITY_RANK, maxCapacity, newUid, pageOf, subtypeOf, variantsOf, type CardInfo, type Draft, type Limits, type Organize, type Slot, type Variant } from "./binder3";

export type OpError = "lockedCard" | "lockedPage" | "cardLimit" | "pageLimit" | "noSpace" | "replaceLocked" | "integrity";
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
  if (d.items.length + copies.length > maxCapacity(limits, d.slots)) return { ok: false, error: "cardLimit" };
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
  const items: Slot[] = [...draft.items, ...copies.map((c, i) => ({ pos: placed[i], uid: newUid(), card_id: c.card.id, variant: c.variant, lang: c.lang, missing: false, flipped: false, locked: false }))];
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

/**
 * Safety net for every reorganisation: same copies before and after (by uid, with the same card, variant and
 * language), no two cards on one position, every position inside the binder.
 */
export function checkIntegrity(before: Draft, after: Draft): boolean {
  if (before.items.length !== after.items.length) return false;
  const cap = capacity(after);
  const pos = new Set<number>();
  for (const s of after.items) {
    if (s.pos < 0 || s.pos >= cap || pos.has(s.pos)) return false;
    pos.add(s.pos);
  }
  const was = new Map(before.items.map((s) => [s.uid, s]));
  if (was.size !== before.items.length) return false;
  for (const s of after.items) {
    const o = was.get(s.uid);
    if (!o || o.card_id !== s.card_id || o.variant !== s.variant || o.lang !== s.lang || (o.manual_price_cents ?? null) !== (s.manual_price_cents ?? null)) return false;
    was.delete(s.uid);
  }
  return was.size === 0;
}

const settle = (before: Draft, after: Draft): OpResult => (checkIntegrity(before, after) ? { ok: true, draft: after } : { ok: false, error: "integrity" });

/** Positions a reorganisation may use, in order: not on a locked page and not held by a locked card. */
function openPositions(d: Draft, first: number, last: number, pinned: Set<number>) {
  const out: number[] = [];
  for (let i = first; i <= last; i++) if (!pinned.has(i) && !pageLocked(d, pageOf(i, d.slots))) out.push(i);
  return out;
}
const isPinned = (d: Draft, s: Slot) => s.locked || pageLocked(d, pageOf(s.pos, d.slots));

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

export type SortScope = "binder" | "page";
export type SortOutcome = { ok: true; draft: Draft; pinned: number } | { ok: false; error: OpError };

/**
 * Sort ("Organize"): all cards that may move (not locked, not on a locked page) – of the whole binder or of one
 * page – are sorted and placed one after the other from the first free position, left to right, top to bottom,
 * page after page. Gaps between them disappear; free positions end up at the end. Locked cards and locked pages
 * stay exactly where they are (`pinned` = how many cards stayed for that reason). Identical values keep a stable
 * order (set, number, variant, language, then the card copy id) so sorting twice gives the same result.
 */
export function organize(d: Draft, key: Organize, cards: Map<number, CardInfo>, price: (s: Slot) => number | null, scope: SortScope = "binder", page = 0): SortOutcome {
  if (key === "custom") return { ok: true, draft: d, pinned: 0 };
  const first = scope === "page" ? page * d.slots : 0;
  const last = scope === "page" ? (page + 1) * d.slots - 1 : capacity(d) - 1;
  if (scope === "page" && pageLocked(d, page)) return { ok: false, error: "lockedPage" };
  const inScope = d.items.filter((s) => s.pos >= first && s.pos <= last);
  const pinnedSlots = inScope.filter((s) => isPinned(d, s));
  const movable = inScope.filter((s) => !isPinned(d, s));
  const c = (s: Slot) => cards.get(s.card_id);
  const name = (s: Slot) => c(s)?.name ?? "";
  const tie = (a: Slot, b: Slot) =>
    bySet(c(a), c(b)) || cmpStr(a.variant, b.variant) || cmpStr(a.lang, b.lang) || a.card_id - b.card_id || cmpStr(a.uid, b.uid);
  const cmp: Record<Exclude<Organize, "custom">, (a: Slot, b: Slot) => number> = {
    name: (a, b) => cmpStr(name(a), name(b)) || tie(a, b),
    name_desc: (a, b) => cmpStr(name(b), name(a)) || tie(a, b),
    set: (a, b) => tie(a, b),
    release: (a, b) => cmpStr(c(b)?.release_date ?? "0000", c(a)?.release_date ?? "0000") || tie(a, b),
    rarity: (a, b) => RARITY_RANK(c(a)?.rarity ?? null) - RARITY_RANK(c(b)?.rarity ?? null) || tie(a, b),
    lang: (a, b) => cmpStr(a.lang || c(a)?.lang || "", b.lang || c(b)?.lang || "") || tie(a, b),
    number: (a, b) => cmpStr(c(a)?.number ?? "", c(b)?.number ?? "") || tie(a, b),
    dex: (a, b) => dexOf(c(a)) - dexOf(c(b)) || tie(a, b),
    type: (a, b) => cmpStr(typeOf(c(a)), typeOf(c(b))) || dexOf(c(a)) - dexOf(c(b)) || tie(a, b),
    subtype: (a, b) => cmpStr(subtypeOf(name(a)) ?? "~", subtypeOf(name(b)) ?? "~") || cmpStr(name(a), name(b)) || tie(a, b),
    artist: (a, b) => cmpStr(c(a)?.details?.illustrator ?? "~", c(b)?.details?.illustrator ?? "~") || tie(a, b),
    // Our (Noctaris) price, highest first; cards we do not sell at the end.
    price: (a, b) => (price(b) ?? -1) - (price(a) ?? -1) || tie(a, b),
    // The user's own (manual) price, highest first; cards without one at the end.
    price_manual: (a, b) => (b.manual_price_cents ?? -1) - (a.manual_price_cents ?? -1) || tie(a, b),
    rarity_type: (a, b) => RARITY_RANK(c(a)?.rarity ?? null) - RARITY_RANK(c(b)?.rarity ?? null) || cmpStr(typeOf(c(a)), typeOf(c(b))) || tie(a, b),
    type_rarity: (a, b) => cmpStr(typeOf(c(a)), typeOf(c(b))) || RARITY_RANK(c(a)?.rarity ?? null) - RARITY_RANK(c(b)?.rarity ?? null) || tie(a, b),
  };
  const sorted = [...movable].sort(cmp[key]);
  const open = openPositions(d, first, last, new Set(pinnedSlots.map((s) => s.pos)));
  if (open.length < sorted.length) return { ok: false, error: "noSpace" };
  const to = new Map(sorted.map((s, i) => [s.uid, open[i]]));
  const next = { ...d, items: d.items.map((s) => (to.has(s.uid) ? { ...s, pos: to.get(s.uid)! } : s)).sort((x, y) => x.pos - y.pos) };
  const r = settle(d, next);
  return r.ok ? { ok: true, draft: r.draft, pinned: pinnedSlots.length } : r;
}

/**
 * Close the gaps from position `from` on: the cards behind move left / up / to earlier pages, keeping their order.
 * Locked cards and locked pages stay. Used after removing cards (the default) – never after a manual placement.
 */
export function compactFrom(d: Draft, from: number): Draft {
  const pinned = new Set(d.items.filter((s) => isPinned(d, s)).map((s) => s.pos));
  const movable = d.items.filter((s) => s.pos >= from && !isPinned(d, s)).sort((a, b) => a.pos - b.pos);
  const open = openPositions(d, from, capacity(d) - 1, pinned);
  const to = new Map(movable.map((s, i) => [s.uid, open[i]]));
  const next = { ...d, items: d.items.map((s) => (to.has(s.uid) ? { ...s, pos: to.get(s.uid)! } : s)).sort((x, y) => x.pos - y.pos) };
  return checkIntegrity(d, next) ? next : d;
}

/** Remove card copies (by uid); with `compact` the remaining cards close the gaps. Locked ones are never removed. */
export function removeCards(d: Draft, uids: Set<string>, compact: boolean): OpResult & { removed?: number } {
  const gone = d.items.filter((s) => uids.has(s.uid) && !isPinned(d, s));
  if (!gone.length) return { ok: false, error: d.items.some((s) => uids.has(s.uid) && s.locked) ? "lockedCard" : "lockedPage" };
  const goneIds = new Set(gone.map((s) => s.uid));
  let next: Draft = { ...d, items: d.items.filter((s) => !goneIds.has(s.uid)) };
  if (d.options.cover_pos != null && gone.some((s) => s.pos === d.options.cover_pos)) next = { ...next, options: { ...next.options, cover_pos: null } };
  if (compact) {
    const cover = next.options.cover_pos != null ? next.items.find((s) => s.pos === next.options.cover_pos)?.uid : null;
    next = compactFrom(next, Math.min(...gone.map((s) => s.pos)));
    if (cover) next = { ...next, options: { ...next.options, cover_pos: next.items.find((s) => s.uid === cover)?.pos ?? null } };
  }
  return { ok: true, draft: next, removed: gone.length };
}

export type GroupMode = "insert" | "fill";
export type GroupPlan = { ok: true; draft: Draft; count: number; moved: number; shifted: number; pagesAdded: number; target: number } | { ok: false; error: OpError };

/**
 * Move several cards together (their order kept) to `target`.
 *  - "insert": they go to target, target+1 … ; cards already there move back just far enough to make room
 *    (only as far as the next gap), so nothing is overwritten and nobody else changes order.
 *  - "fill": they go into the free positions from target on; no other card moves.
 * Locked cards / pages are skipped. Missing room → new pages at the end (within the page limit) or "noSpace".
 */
export function moveGroup(d: Draft, uids: string[], target: number, mode: GroupMode, limits: Limits): GroupPlan {
  const sel = d.items.filter((s) => uids.includes(s.uid)).sort((a, b) => a.pos - b.pos);
  if (!sel.length) return { ok: false, error: "noSpace" };
  if (sel.some((s) => s.locked)) return { ok: false, error: "lockedCard" };
  if (sel.some((s) => pageLocked(d, pageOf(s.pos, d.slots)))) return { ok: false, error: "lockedPage" };
  const selIds = new Set(sel.map((s) => s.uid));
  const r = placeSlots({ ...d, items: d.items.filter((s) => !selIds.has(s.uid)) }, sel, target, mode, limits);
  if (!r.ok) return r;
  const v = settle(d.pages === r.draft.pages ? d : { ...d, pages: r.draft.pages }, r.draft);
  if (!v.ok) return v;
  const moved = sel.filter((s) => r.placed.get(s.uid) !== s.pos).length;
  return { ok: true, draft: v.draft, count: sel.length, moved, shifted: r.shifted, pagesAdded: r.pagesAdded, target };
}

/**
 * Put `slots` (in their order) into `base` from position `target`:
 *  "insert" – cards already there move back just far enough (up to the next gap); "fill" – only empty positions.
 * Locked cards/pages are skipped; pages are added at the end when needed (within the page limit).
 */
export function placeSlots(base: Draft, slots: Slot[], target: number, mode: GroupMode, limits: Limits):
  { ok: true; draft: Draft; placed: Map<string, number>; shifted: number; pagesAdded: number } | { ok: false; error: OpError } {
  if (base.items.length + slots.length > maxCapacity(limits, base.slots)) return { ok: false, error: "cardLimit" };
  let cur = base;
  let pagesAdded = 0;
  for (let attempt = 0; attempt <= limits.binder_max_pages; attempt++) {
    const pinned = new Set(cur.items.filter((s) => isPinned(cur, s)).map((s) => s.pos));
    const open = openPositions(cur, Math.max(0, target), capacity(cur) - 1, pinned);
    const at = new Map(cur.items.map((s) => [s.pos, s]));
    const placed = new Map<string, number>();
    let shifted = 0;
    let fits = true;
    if (mode === "fill") {
      const free = open.filter((p) => !at.has(p));
      if (free.length < slots.length) fits = false;
      else slots.forEach((s, i) => placed.set(s.uid, free[i]));
    } else {
      const queue: Slot[] = [...slots];
      for (const p of open) {
        if (!queue.length) break;
        const here = at.get(p);
        if (here) { queue.push(here); shifted++; }
        placed.set(queue.shift()!.uid, p);
      }
      if (queue.length) fits = false;
    }
    if (fits) {
      const all = [...cur.items, ...slots];
      const draft = { ...cur, items: all.map((s) => (placed.has(s.uid) ? { ...s, pos: placed.get(s.uid)! } : s)).sort((x, y) => x.pos - y.pos) };
      if (new Set(draft.items.map((s) => s.pos)).size !== draft.items.length || draft.items.some((s) => s.pos >= capacity(draft))) return { ok: false, error: "integrity" };
      return { ok: true, draft, placed, shifted, pagesAdded };
    }
    if (cur.pages + 1 > limits.binder_max_pages) return { ok: false, error: "pageLimit" };
    cur = { ...cur, pages: cur.pages + 1 };
    pagesAdded++;
  }
  return { ok: false, error: "noSpace" };
}

/** Where imported cards go: after the last card, at the very start, or from a chosen page. Existing cards are never overwritten. */
export function placeImport(d: Draft, slots: Slot[], where: "end" | "start" | "page", page: number, limits: Limits) {
  const last = d.items.length ? Math.max(...d.items.map((s) => s.pos)) : -1;
  if (where === "end") return placeSlots(d, slots, last + 1, "fill", limits);
  return placeSlots(d, slots, where === "start" ? 0 : page * d.slots, "insert", limits);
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
  if (keepCount + n > maxCapacity(limits, d.slots)) return { ok: false, error: "cardLimit" };
  if (imp.pagesAfter > limits.binder_max_pages) return { ok: false, error: "pageLimit" };
  const fresh = (start: number): Slot[] => plan.copies.map((c, i) => ({ pos: start + i, uid: newUid(), card_id: c.card.id, variant: c.variant, lang, missing: false, flipped: false, locked: false }));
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
