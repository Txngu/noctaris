// Digital binder 3.0: positions (one card copy each) with variant, missing, flip and lock; pages with labels/locks;
// explicit Save/Revert. The database is the source of truth – every save goes through binder_save (one transaction).
import type { SupabaseClient } from "@supabase/supabase-js";
import { dexIdsFor, loadPokedex, restWordsOf } from "./pokedex";
import { displaySetName } from "../lib/displayName";

export const VARIANTS = ["normal", "reverse", "holo", "firstEdition", "wPromo"] as const;
export type Variant = (typeof VARIANTS)[number];
export const COLORS = {
  theme: "var(--t-night-2)", // follows the active palette (default)
  navy: "#1e2a44", slate: "#334155", charcoal: "#2a2a2f", forest: "#1f3a2e",
  plum: "#3b2a4a", burgundy: "#4a1f2a", brown: "#3d2c20", grey: "#4b5058",
} as const;
export type PresetColor = keyof typeof COLORS;
/** A preset name or any colour as #RRGGBB. */
export type BinderColor = PresetColor | `#${string}`;
export const isHex = (c: string): c is `#${string}` => /^#[0-9a-f]{6}$/i.test(c);
/** CSS colour of a binder (presets or custom). Unknown values fall back to the theme colour. */
export const colorCss = (c: string | null | undefined) => (c && isHex(c) ? c : COLORS[(c ?? "theme") as PresetColor] ?? COLORS.theme);
/** Grid sizes (columns × rows) and the matching number of cards per page. */
export const GRIDS3 = [[2, 2], [3, 3], [4, 3], [4, 4], [4, 5], [5, 4], [5, 5], [6, 6]] as const;
export const ORGANIZE = ["custom", "name", "name_desc", "number", "set", "release", "rarity", "lang", "dex", "type", "subtype", "artist", "price", "price_manual", "rarity_type", "type_rarity"] as const;
export type Organize = (typeof ORGANIZE)[number];

export type BOpts = {
  /** Which personal price the small label on a card shows. */
  price_label?: "mine" | "max";
  dim_missing: boolean; dim_collected: boolean; show_prices: boolean; add_current_page: boolean; cover_pos: number | null; organize: Organize;
  /** Close the gaps after removing cards (default on). */
  compact_on_remove: boolean;
};
export const DEFAULT_OPTS: BOpts = { dim_missing: true, dim_collected: false, show_prices: true, add_current_page: false, cover_pos: null, organize: "custom", compact_on_remove: true };

export type CardInfo = {
  id: number; name: string; names?: Record<string, string> | null; number: string | null; rarity: string | null; category?: string | null;
  image_small: string | null; image_large: string | null;
  details?: { types?: string[] | null; illustrator?: string | null; variants?: Partial<Record<Variant, boolean>> | null; dex_id?: number[] | null; stage?: string | null; suffix?: string | null } | null;
  set_id: number | null; set_name: string; set_code: string | null; series: string | null; release_date: string | null; set_total: number | null; lang: string;
  /** Search results only: we have this card in stock in the chosen language. */
  in_stock?: boolean;
};

/**
 * One card copy in the binder. `uid` identifies the copy for its whole life (moving and sorting never change it);
 * two copies of the same card have different uids. The personal price belongs to that copy only.
 */
export type Slot = {
  pos: number; uid: string; card_id: number; variant: Variant; lang: string; missing: boolean; flipped: boolean; locked: boolean;
  manual_price_cents?: number | null; manual_at?: string | null; manual_note?: string | null; cm_url?: string | null;
  /** Currency of the personal prices as the user gave it (never converted). */
  manual_currency?: Currency | null;
  /** Maximum purchase price ("Max EK") – separate from My price. */
  max_price_cents?: number | null;
  /** Desired quantity (shopping lists). */
  want_qty?: number | null;
  /** Percentage from an imported list – kept as given; its meaning is the user's. */
  percent?: number | null;
};
export const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const newUid = () => crypto.randomUUID();
export type PageMeta = { page: number; label: string; locked: boolean };
export type Draft = {
  name: string; description: string; color: BinderColor; cols: number; slots: number; pages: number;
  options: BOpts; items: Slot[]; page_meta: PageMeta[];
};
export type BinderRow = {
  id: string; name: string; description: string | null; kind: "custom" | "set" | "pokemon"; color: BinderColor; cols: number; slots: number; pages: number;
  options: Partial<BOpts> | null; version: number; updated_at: string; created_at: string;
};
export type HistoryRow = { id: number; at: string; action: string; detail: Record<string, unknown> };
export type BinderEvent = { action: string; detail?: Record<string, unknown> };
export type Limits = { binder_max: number; binder_max_cards: number; binder_max_pages: number };

export const pageOf = (pos: number, perPage: number) => Math.floor(pos / perPage);
/**
 * Capacity is never a fixed card count: it follows the page layout. All pages of a binder share one layout,
 * so: current capacity = pages × cards per page; maximum = page limit (100) × cards per page (6×6 → 3,600).
 */
export const maxCapacity = (l: Pick<Limits, "binder_max_pages">, slotsPerPage: number) => l.binder_max_pages * slotsPerPage;
export const variantsOf = (c: Pick<CardInfo, "details">): Variant[] => {
  const v = c.details?.variants;
  if (!v) return ["normal"];
  const list = VARIANTS.filter((k) => v[k]);
  return list.length ? list : ["normal"];
};
export const hasVariantData = (c: Pick<CardInfo, "details">) => !!c.details?.variants;

/** Subtype from the card name (ex, V, VMAX …) – the card data has no separate field for it. */
export function subtypeOf(name: string): string | null {
  if (/VMAX$/.test(name)) return "VMAX";
  if (/VSTAR$/.test(name)) return "VSTAR";
  if (/GX$/.test(name)) return "GX";
  if (/BREAK$/.test(name)) return "BREAK";
  if (/LEGEND/.test(name)) return "LEGEND";
  if (/LV\.? ?X$/i.test(name)) return "LvX";
  if (/(^|[^A-Za-z])EX$/.test(name)) return "EX";
  if (/(^|[^A-Za-z])ex$/.test(name)) return "ex";
  if (/(^|[^A-Za-z])V$/.test(name)) return "V";
  if (/^(M |Mega |メガ)/.test(name)) return "Mega";
  return null;
}
export const SUBTYPES = ["ex", "EX", "GX", "V", "VMAX", "VSTAR", "Mega", "LEGEND", "BREAK", "LvX"] as const;

export const RARITY_RANK = (r: string | null): number => {
  if (!r) return 99;
  const tests: [RegExp, number][] = [
    [/^common$|^コモン$/i, 1], [/^uncommon$|アンコモン/i, 2], [/^rare$|^レア$/i, 3], [/holo/i, 4], [/^double rare$|ダブルレア/i, 5], [/ace spec/i, 6],
    [/^ultra rare$|ウルトラレア/i, 7], [/^illustration rare$|^アートレア$/i, 8], [/shiny|色違い/i, 9], [/special illustration|スペシャルアートレア/i, 10], [/hyper|gold|ハイパーレア/i, 11],
  ];
  return tests.find(([re]) => re.test(r))?.[1] ?? 50;
};

const CARD_SELECT = "id,name,names,number,number_sort,rarity,category,image_small,image_large,details,set_id,set:tcg_sets(name,name_noctaris,code,series,release_date,card_count_official,card_count_total,lang)";
type RawCard = {
  id: number; name: string; names: Record<string, string> | null; number: string | null; rarity: string | null; category: string | null;
  image_small: string | null; image_large: string | null; details: CardInfo["details"]; set_id: number | null;
  set: { name: string; name_noctaris: string | null; code: string | null; series: string | null; release_date: string | null; card_count_official: number | null; card_count_total: number | null; lang: string } | null;
};
export const toInfo = (c: RawCard): CardInfo => ({
  id: c.id, name: c.name, names: c.names, number: c.number, rarity: c.rarity, category: c.category, image_small: c.image_small, image_large: c.image_large,
  details: c.details, set_id: c.set_id, set_name: c.set ? displaySetName(c.set as { name: string; name_noctaris?: string | null; code?: string | null }) : "", set_code: c.set?.code ?? null, series: c.set?.series ?? null,
  release_date: c.set?.release_date ?? null, set_total: c.set?.card_count_official ?? c.set?.card_count_total ?? null, lang: c.set?.lang ?? "",
});

export async function fetchLimits(db: SupabaseClient): Promise<Limits> {
  const { data } = await db.from("shop_settings").select("binder_max,binder_max_cards,binder_max_pages").eq("id", 1).maybeSingle();
  return { binder_max: 3, binder_max_cards: 3600, binder_max_pages: 100, ...((data as Partial<Limits>) ?? {}) };
}

export type BinderSummary = BinderRow & { occupied: number; missing: number; preview: (string | null)[]; cover: string | null };
/** My binders with counts for the overview (collected / missing / capacity) and a thumbnail. */
export async function fetchMyBinders3(db: SupabaseClient): Promise<BinderSummary[]> {
  const { data, error } = await db.from("binders").select("id,name,description,kind,color,cols,slots,pages,options,version,updated_at,created_at").order("updated_at", { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as BinderRow[];
  if (!rows.length) return [];
  const { data: slots, error: e2 } = await db.from("binder_slots").select("binder_id,position,missing,card:tcg_cards(image_small)").in("binder_id", rows.map((r) => r.id)).order("position").limit(10000);
  if (e2) throw e2;
  const by = new Map<string, { position: number; missing: boolean; card: { image_small: string | null } | null }[]>();
  for (const s of (slots ?? []) as unknown as { binder_id: string; position: number; missing: boolean; card: { image_small: string | null } | null }[]) {
    if (!by.has(s.binder_id)) by.set(s.binder_id, []);
    by.get(s.binder_id)!.push(s);
  }
  return rows.map((r) => {
    const list = by.get(r.id) ?? [];
    const cover = r.options?.cover_pos != null ? list.find((s) => s.position === r.options!.cover_pos)?.card?.image_small ?? null : null;
    return { ...r, occupied: list.length, missing: list.filter((s) => s.missing).length, preview: list.slice(0, 9).map((s) => s.card?.image_small ?? null), cover };
  });
}

export async function fetchBinder3(db: SupabaseClient, id: string) {
  const { data, error } = await db.from("binders").select("id,name,description,kind,color,cols,slots,pages,options,version,updated_at,created_at").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const binder = data as BinderRow;
  const slotQuery = (extra: string) => db.from("binder_slots").select(`position,variant,lang,missing,flipped,locked${extra},card:tcg_cards(${CARD_SELECT})`).eq("binder_id", id).order("position").limit(20000);
  let [slots, pages] = await Promise.all([
    slotQuery(",uid,manual_price_cents,manual_at,manual_note,cm_url,manual_currency,max_price_cents,want_qty,percent"),
    db.from("binder_pages").select("page,label,locked").eq("binder_id", id),
  ]);
  // Older databases: before shop15.sql no list fields, before shop14.sql no copy ids / personal prices.
  if (slots.error && /column/.test(slots.error.message)) slots = await slotQuery(",uid,manual_price_cents,manual_at,manual_note,cm_url");
  if (slots.error && /column/.test(slots.error.message)) slots = await slotQuery("");
  if (slots.error) throw slots.error;
  if (pages.error) throw pages.error;
  const cards = new Map<number, CardInfo>();
  const items: Slot[] = [];
  type Raw = { position: number; uid?: string; variant: Variant; lang: string; missing: boolean; flipped: boolean; locked: boolean; manual_price_cents?: number | null; manual_at?: string | null; manual_note?: string | null; cm_url?: string | null;
    manual_currency?: Currency | null; max_price_cents?: number | null; want_qty?: number | null; percent?: number | string | null; card: RawCard | null };
  for (const s of (slots.data ?? []) as unknown as Raw[]) {
    if (!s.card) continue;
    cards.set(s.card.id, toInfo(s.card));
    items.push({
      pos: s.position, uid: s.uid ?? newUid(), card_id: s.card.id, variant: s.variant, lang: s.lang, missing: s.missing, flipped: s.flipped, locked: s.locked,
      manual_price_cents: s.manual_price_cents ?? null, manual_at: s.manual_at ?? null, manual_note: s.manual_note ?? null, cm_url: s.cm_url ?? null,
      manual_currency: s.manual_currency ?? "EUR", max_price_cents: s.max_price_cents ?? null, want_qty: s.want_qty ?? null, percent: s.percent == null ? null : Number(s.percent),
    });
  }
  const draft: Draft = {
    name: binder.name, description: binder.description ?? "", color: binder.color, cols: binder.cols, slots: binder.slots, pages: binder.pages,
    options: { ...DEFAULT_OPTS, ...(binder.options ?? {}) },
    items,
    page_meta: ((pages.data ?? []) as { page: number; label: string | null; locked: boolean }[]).map((p) => ({ page: p.page, label: p.label ?? "", locked: p.locked })),
  };
  return { binder, draft, cards };
}

export async function fetchHistory(db: SupabaseClient, id: string): Promise<HistoryRow[]> {
  const { data, error } = await db.from("binder_history").select("id,at,action,detail").eq("binder_id", id).order("id", { ascending: false }).limit(100);
  if (error) throw error;
  return data as HistoryRow[];
}

/** Save the whole draft in one transaction. Throws "conflict" when another device saved in between. */
export async function saveBinder(db: SupabaseClient, id: string, version: number, saveId: string, draft: Draft, events: BinderEvent[]) {
  const state = {
    ...draft,
    items: draft.items.map((s) => ({
      pos: s.pos, uid: s.uid, card_id: s.card_id, variant: s.variant, lang: s.lang, missing: s.missing, flipped: s.flipped, locked: s.locked,
      manual_price_cents: s.manual_price_cents ?? null, manual_at: s.manual_at ?? null, manual_note: s.manual_note ?? null, cm_url: s.cm_url ?? null,
      // List fields only when set, so older databases (before shop15.sql) are not sent unknown values.
      ...(s.max_price_cents != null ? { max_price_cents: s.max_price_cents } : {}),
      ...(s.want_qty != null ? { want_qty: s.want_qty } : {}),
      ...(s.percent != null ? { percent: s.percent } : {}),
      ...(s.manual_currency && s.manual_currency !== "EUR" ? { manual_currency: s.manual_currency } : {}),
    })),
    events: events.slice(-200),
  };
  const { data, error } = await db.rpc("binder_save", { p_binder: id, p_version: version, p_save_id: saveId, p_state: state });
  if (error) throw new Error(error.message);
  return Number(data);
}

export async function createBinder3(db: SupabaseClient, b: { name: string; description: string; kind: BinderRow["kind"]; cols?: number; slots?: number }) {
  const { data, error } = await db.from("binders").insert({ name: b.name, description: b.description || null, kind: b.kind, cols: b.cols ?? 3, slots: b.slots ?? 9 }).select("id,version").single();
  if (error) throw new Error(error.message);
  return data as { id: string; version: number };
}

export async function deleteBinder3(db: SupabaseClient, id: string) {
  const { error } = await db.from("binders").delete().eq("id", id);
  if (error) throw error;
}

/** Our selling price per card/language/variant: Near Mint first, else the cheapest copy in stock. */
export type PriceRow = { card_id: number; lang: string; variant: string; price_cents: number; condition: string | null; updated_at: string };
export const priceKey = (card: number, lang: string, variant: string) => `${card}|${lang}|${variant}`;
export async function fetchPrices(db: SupabaseClient, items: { card_id: number; lang: string; variant: string }[]) {
  const map = new Map<string, PriceRow>();
  const uniq = [...new Map(items.map((i) => [priceKey(i.card_id, i.lang, i.variant), i])).values()];
  for (let i = 0; i < uniq.length; i += 1500) {
    const { data, error } = await db.rpc("binder_prices", { p_items: uniq.slice(i, i + 1500) });
    if (error) throw error;
    for (const r of (data ?? []) as PriceRow[]) map.set(priceKey(r.card_id, r.lang, r.variant), r);
  }
  return map;
}

export type SearchParams = { lang: "en" | "ja"; q: string; set_id: number | null; rarity: string; artist: string; category: string; subtype: string; sort: string; page: number; stock: boolean };
export async function searchCards3(db: SupabaseClient, p: SearchParams): Promise<{ rows: CardInfo[]; total: number }> {
  // The website recognises the Pokémon in any language (and small typos) – the database gets the Pokédex numbers.
  const dex = p.q.trim() ? await loadPokedex().catch(() => null) : null;
  const ids = dex ? dexIdsFor(p.q, dex) : [];
  const extra = ids.length ? { dex: ids, rest: restWordsOf(p.q, dex) } : {};
  const { data, error } = await db.rpc("binder_card_search", { p: { ...p, ...extra, set_id: p.set_id ?? "", stock: p.stock ? "1" : "", per: 24 } });
  if (error) throw error;
  const rows = (data ?? []) as (Omit<CardInfo, "names"> & { total: number })[];
  return { rows: rows.map((r) => ({ ...r, names: null })), total: Number(rows[0]?.total ?? 0) };
}

export async function fetchCardsById(db: SupabaseClient, ids: number[]): Promise<CardInfo[]> {
  if (!ids.length) return [];
  const { data, error } = await db.from("tcg_cards").select(CARD_SELECT).in("id", ids);
  if (error) throw error;
  return ((data ?? []) as unknown as RawCard[]).map(toInfo);
}

export async function suggestCards(db: SupabaseClient, lang: "en" | "ja") {
  const { data, error } = await db.rpc("binder_card_suggest", { p_lang: lang });
  if (error) throw error;
  return fetchCardsById(db, ((data ?? []) as { id: number }[]).map((r) => r.id));
}

export type SetRow3 = { id: number; name: string; name_noctaris: string | null; code: string | null; series: string | null; release_date: string | null; card_count_official: number | null; card_count_total: number | null; cards_available: number; logo_url: string | null; symbol_url: string | null; names?: Record<string, string> | null; external_id?: string | null; lang?: string | null };
export async function fetchSets3(db: SupabaseClient, lang: "en" | "ja"): Promise<SetRow3[]> {
  let q = db.from("tcg_sets").select("id,name,name_noctaris,names,code,external_id,series,release_date,card_count_official,card_count_total,cards_available,logo_url,symbol_url,lang").eq("game", "pokemon").gt("cards_available", 0);
  q = lang === "ja" ? q.eq("region", "as").eq("lang", "ja") : q.in("region", ["eu", "global"]).eq("lang", "en");
  const { data, error } = await q.order("release_date", { ascending: false, nullsFirst: false }).limit(2000);
  if (error) throw error;
  return data as SetRow3[];
}

export async function fetchSetCards3(db: SupabaseClient, setId: number): Promise<CardInfo[]> {
  const out: CardInfo[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("tcg_cards").select(CARD_SELECT).eq("set_id", setId).order("number_sort", { nullsFirst: false }).order("number").range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as unknown as RawCard[]).map(toInfo));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

export async function fetchPokemonCards3(db: SupabaseClient, dex: number, lang: "en" | "ja"): Promise<CardInfo[]> {
  const out: CardInfo[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from("tcg_cards").select(CARD_SELECT.replace("set:tcg_sets(", "set:tcg_sets!inner(")).eq("game", "pokemon").filter("details->dex_id", "cs", JSON.stringify([dex]));
    q = lang === "ja" ? q.eq("set.region", "as").eq("set.lang", "ja") : q.in("set.region", ["eu", "global"]).eq("set.lang", "en");
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as unknown as RawCard[]).map(toInfo));
    if ((data ?? []).length < 1000) break;
  }
  return out.sort((a, b) => String(a.release_date ?? "").localeCompare(String(b.release_date ?? "")) || (a.set_id ?? 0) - (b.set_id ?? 0) || String(a.number ?? "").localeCompare(String(b.number ?? ""), undefined, { numeric: true }));
}

/** Friendly message for errors from the database functions. */
/** Personal price of one saved copy, stored at once. false = the copy is not saved yet (goes in with the next save). */
export type SlotDetails = Pick<Slot, "manual_price_cents" | "max_price_cents" | "want_qty" | "percent" | "manual_currency" | "manual_note" | "cm_url">;
/** Personal fields of one saved copy, stored at once. false = the copy is not saved yet (goes in with the next save). */
export async function saveSlotDetails(db: SupabaseClient, binderId: string, uid: string, v: SlotDetails) {
  const { data, error } = await db.rpc("binder_slot_details", { p_binder: binderId, p_uid: uid, p: v });
  if (error && /binder_slot_details|schema cache/.test(error.message)) {
    // Database before shop15.sql: only My price, note and link can be stored.
    if (v.max_price_cents != null || v.want_qty != null || v.percent != null || (v.manual_currency ?? "EUR") !== "EUR") throw new Error("needs update");
    return saveSlotPrice(db, binderId, uid, v.manual_price_cents ?? null, v.manual_note ?? "", v.cm_url ?? "");
  }
  if (error) throw new Error(error.message);
  return data === true;
}
export async function saveSlotPrice(db: SupabaseClient, binderId: string, uid: string, cents: number | null, note: string, cmUrl: string) {
  const { data, error } = await db.rpc("binder_slot_price", { p_binder: binderId, p_uid: uid, p_cents: cents, p_note: note || null, p_cm_url: cmUrl || null });
  if (error) throw new Error(error.message);
  return data === true;
}

/** Admin-verified Cardmarket product link for a printing ("" variant = any). */
export async function fetchMarketLink(db: SupabaseClient, cardId: number, variant: string): Promise<string | null> {
  const { data, error } = await db.from("card_market_links").select("url,variant").eq("card_id", cardId).in("variant", [variant, ""]);
  if (error) return null;
  const rows = (data ?? []) as { url: string; variant: string }[];
  return (rows.find((r) => r.variant === variant) ?? rows[0])?.url ?? null;
}
export async function saveMarketLink(db: SupabaseClient, cardId: number, variant: string, url: string) {
  const { error } = await db.from("card_market_links").upsert({ card_id: cardId, variant, url, verified_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

// ─── Sharing ────────────────────────────────────────────────────
export type ShareSettings = { value?: boolean; prices?: boolean; manual?: boolean; missing?: boolean; description?: boolean; progress?: boolean };
export const SHARE_DEFAULTS: Required<ShareSettings> = { value: false, prices: false, manual: false, missing: true, description: true, progress: true };
export type ShareState = { enabled: boolean; token: string | null; settings: ShareSettings; updated_at: string | null };
export const shareUrl = (token: string) => `${location.origin}${location.pathname}#/binder/shared/${token}`;

export async function fetchShare(db: SupabaseClient, binderId: string): Promise<ShareState> {
  const { data, error } = await db.from("binder_shares").select("enabled,token,settings,updated_at").eq("binder_id", binderId).maybeSingle();
  if (error) throw new Error(error.message);
  const r = data as { enabled: boolean; token: string | null; settings: ShareSettings; updated_at: string } | null;
  return { enabled: !!r?.enabled, token: r?.enabled ? r.token : null, settings: r?.settings ?? {}, updated_at: r?.updated_at ?? null };
}
export async function setShare(db: SupabaseClient, binderId: string, enabled: boolean, settings: ShareSettings | null, newLink = false): Promise<ShareState> {
  const { data, error } = await db.rpc("binder_share_set", { p_binder: binderId, p_enabled: enabled, p_settings: settings, p_new_link: newLink });
  if (error) throw new Error(error.message);
  const r = data as { enabled: boolean; token: string | null; settings: ShareSettings; updated_at: string };
  return { enabled: r.enabled, token: r.token, settings: r.settings ?? {}, updated_at: r.updated_at };
}

export type SharedBinder = {
  name: string; description: string | null; color: string; cols: number; slots: number; pages: number; updated_at: string;
  page_meta: { page: number; label: string }[]; settings: ShareSettings;
  items: (Pick<Slot, "pos" | "uid" | "card_id" | "variant" | "lang" | "missing" | "flipped"> & { manual_price_cents: number | null; manual_at: string | null })[];
  cards: CardInfo[]; prices: PriceRow[]; progress: { total: number; missing: number } | null;
};
/** Shared binder by link token (null = link invalid, switched off or renewed). Always the current saved binder. */
export async function fetchShared(db: SupabaseClient, token: string): Promise<SharedBinder | null> {
  const { data, error } = await db.rpc("binder_shared", { p_token: token });
  if (error) throw new Error(error.message);
  return (data as SharedBinder | null) ?? null;
}

export function saveErrorKey(msg: string) {
  if (/conflict/.test(msg)) return "bnd.errConflict";
  if (/card limit/.test(msg)) return "bnd.errCardLimit";
  if (/page limit/.test(msg)) return "bnd.errPageLimit";
  if (/binder limit/.test(msg)) return "bnd.errBinderLimit";
  if (/not allowed/.test(msg)) return "bnd.errNotAllowed";
  if (/bad price/.test(msg)) return "bnd.errPrice";
  return "bnd.errGeneric";
}
