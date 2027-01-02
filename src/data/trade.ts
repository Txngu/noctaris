import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPokedex, type DexEntry } from "./pokedex";
import { foldSearch, ilikeOr } from "../shared/searchText.mjs";

/**
 * Sell & Trade (owner, 2 Jan 2027; supabase/shop46.sql).
 * Everything that changes data goes through database functions that check owner, status and settings.
 * The browser only shows estimates (src/shared/tradeMath.mjs); the database recalculates when sending.
 */
export type TradeGame = "pokemon" | "onepiece" | "yugioh" | "magic" | "riftbound";
export const TRADE_GAMES: TradeGame[] = ["pokemon", "onepiece", "yugioh", "magic", "riftbound"];
export type Method = "cash" | "credit";

export type TradeSettings = {
  enabled: boolean; paused: boolean; cash_enabled: boolean; credit_enabled: boolean;
  cash_pct: number | null; credit_pct: number | null;
  unavailable_msg: string; intro_md: string; instructions_title: string; instructions_md: string;
  faq: { q: string; a: string }[]; confirm_md: string; contact_md: string;
  games: string[]; conditions: string[];
  min_card_cents: number | null; min_total_cents: number | null; max_total_cents: number | null; max_items: number | null; offer_valid_days: number | null;
  updated_at: string;
};

/** One line of the customer's list (kept in the browser and in saved lists). */
export type TradeLine = {
  uid: string;
  card_id: number | null;
  game: TradeGame;
  name: string;
  set_name: string | null;
  set_code: string | null;
  number: string | null;
  image: string | null;
  set_lang: string | null;
  region: string | null;
  lang: string;
  condition: string;
  variant: string;
  qty: number;
  price_cents: number | null;
  cm_url: string;
  note: string;
  photos: string[]; // storage paths in trade-photos (uploaded once signed in)
};

export type CardHit = {
  id: number; name: string; number: string | null; rarity: string | null; image_small: string | null;
  set_id: number; set_name: string; set_code: string | null; set_lang: string | null; region: string | null; release_date: string | null; total: number;
};

export type TradeStatus = "submitted" | "reviewing" | "offer_sent" | "accepted" | "declined" | "received" | "completed" | "rejected" | "cancelled";
export const OPEN_STATUSES: TradeStatus[] = ["submitted", "reviewing", "offer_sent", "accepted", "received"];

export type TradeRequest = {
  id: string; ref: string; user_id: string | null; status: TradeStatus; payout_method: Method;
  cash_pct: number | null; credit_pct: number | null;
  est_market_cents: number; est_cash_cents: number | null; est_credit_cents: number | null;
  item_count: number; card_count: number; contact: { name?: string | null; full_name?: string | null; email?: string | null; phone?: string | null };
  customer_note: string | null; offer_version: number; locked_cents: number;
  paid_at: string | null; completed_at: string | null; closed_at: string | null; created_at: string; updated_at: string;
  // admin only (trade_admin_get / list)
  admin_note?: string | null; paid_ref?: string | null; paid_note?: string | null;
};
export type TradeItem = {
  id: number; request_id: string; pos: number; card_id: number | null; game: string; name: string; set_name: string | null; set_code: string | null;
  number: string | null; image: string | null; lang: string; condition: string; variant: string; qty: number; price_cents: number;
  cm_url: string | null; note: string | null; photos: string[];
  a_lang: string | null; a_condition: string | null; a_variant: string | null; a_qty: number | null; a_price_cents: number | null;
  accepted: boolean | null; reason: string | null; a_note?: string | null;
};
export type OfferItem = {
  pos: number; name: string; set_name: string | null; number: string | null; accepted: boolean; lang: string; condition: string; variant: string;
  qty: number; price_cents: number; reason: string | null;
  orig: { lang: string; condition: string; variant: string; qty: number; price_cents: number };
};
export type TradeOffer = {
  id: number; request_id: string; version: number; method: Method; market_cents: number; pct: number; amount_cents: number;
  items: OfferItem[]; comment: string | null; valid_until: string | null; created_at: string; decision: "accepted" | "declined" | null; decided_at: string | null;
};
export type TradeEvent = { id: number; request_id: string; at: string; role: string; action: string; visible: boolean; detail: Record<string, unknown> };
export type Balance = { available_cents: number; locked_cents: number };

/** Database messages → i18n keys (trade.err_*). */
export function tradeErrorKey(message: string): string {
  const m = message.match(/trade_[a-z_]+|credit_[a-z_]+|forbidden/);
  if (m) return m[0];
  if (/trade_settings|trade_submit|schema cache|does not exist/i.test(message)) return "setup";
  if (/fetch|network/i.test(message)) return "network";
  return "unknown";
}

// ─── Settings ────────────────────────────────────────────────────
export async function fetchTradeSettings(db: SupabaseClient): Promise<TradeSettings | null> {
  const { data, error } = await db.from("trade_settings").select("*").eq("id", 1).maybeSingle();
  if (error) {
    if (/trade_settings|schema cache|does not exist/i.test(error.message)) return null; // shop46.sql not run yet
    throw error;
  }
  if (!data) return null;
  const s = data as TradeSettings;
  return { ...s, cash_pct: s.cash_pct == null ? null : Number(s.cash_pct), credit_pct: s.credit_pct == null ? null : Number(s.credit_pct), faq: Array.isArray(s.faq) ? s.faq : [] };
}

/** What the customer may do right now. */
export function tradeOpen(s: TradeSettings | null) {
  const cash = !!s && s.cash_enabled && s.cash_pct != null;
  const credit = !!s && s.credit_enabled && s.credit_pct != null;
  return { on: !!s && s.enabled && (cash || credit), accepting: !!s && s.enabled && !s.paused && (cash || credit), cash, credit };
}

// ─── Card search (any game, no stock needed) ─────────────────────
/** Pokémon names in any language → the English card name too ("Glurak" → "Charizard"). */
function extraNames(q: string, dex: DexEntry[] | null): string[] {
  if (!dex) return [];
  const words = foldSearch(q).split(" ").filter(Boolean);
  const out = new Set<string>();
  for (const e of dex) {
    for (const n of [e.de, e.fr, e.it, e.es, e.ja_roma]) {
      if (!n) continue;
      const f = foldSearch(n);
      const i = words.indexOf(f);
      if (i >= 0 && e.en && foldSearch(e.en) !== f) out.add([...words.slice(0, i), e.en, ...words.slice(i + 1)].join(" "));
    }
    if (out.size >= 3) break;
  }
  return [...out];
}

export async function searchTradeCards(db: SupabaseClient, p: { game: TradeGame; q: string; set_id: number | null; number: string; page: number }): Promise<{ rows: CardHit[]; total: number }> {
  const q = p.q.replace(/[%,()*]/g, " ").trim().slice(0, 80);
  const dex = p.game === "pokemon" && q ? await loadPokedex().catch(() => null) : null;
  const { data, error } = await db.rpc("trade_card_search", {
    p: { game: p.game, q, names: extraNames(q, dex), set_id: p.set_id ?? "", number: p.number.trim().slice(0, 20), page: p.page },
  });
  if (error) throw error;
  const rows = (data ?? []) as CardHit[];
  return { rows, total: Number(rows[0]?.total ?? 0) };
}

export type SetHit = { id: number; name: string; name_noctaris: string | null; code: string | null; lang: string | null; region: string | null; release_date: string | null };
/** Expansion by name or code (small table). */
export async function searchTradeSets(db: SupabaseClient, game: TradeGame, q: string): Promise<SetHit[]> {
  const s = q.replace(/[%,()*]/g, " ").trim().slice(0, 60);
  if (s.length < 1) return [];
  const { data, error } = await db.from("tcg_sets").select("id,name,name_noctaris,code,lang,region,release_date").eq("game", game)
    .or(ilikeOr(["name", "name_noctaris", "code"], s)).order("release_date", { ascending: false, nullsFirst: false }).limit(12);
  if (error) throw error;
  return data as SetHit[];
}

// ─── Sending and the customer's own requests ─────────────────────
export async function submitTrade(db: SupabaseClient, submitKey: string, method: Method, note: string, lines: TradeLine[]) {
  const items = lines.map((l) => ({
    card_id: l.card_id, game: l.game, name: l.name, set_name: l.set_name, set_code: l.set_code, number: l.number, image: l.image,
    lang: l.lang, condition: l.condition, variant: l.variant, qty: l.qty, price_cents: l.price_cents, cm_url: l.cm_url.trim() || null,
    note: l.note.trim() || null, photos: l.photos,
  }));
  const { data, error } = await db.rpc("trade_submit", { p: { submit_key: submitKey, method, note, items } });
  if (error) throw new Error(error.message);
  return data as { id: string; ref: string; again: boolean };
}

export async function fetchMyTrades(db: SupabaseClient): Promise<TradeRequest[]> {
  const { data, error } = await db.from("trade_requests")
    .select("id,ref,user_id,status,payout_method,cash_pct,credit_pct,est_market_cents,est_cash_cents,est_credit_cents,item_count,card_count,contact,customer_note,offer_version,locked_cents,paid_at,completed_at,closed_at,created_at,updated_at")
    .order("created_at", { ascending: false }).limit(200);
  if (error) {
    if (/trade_requests|schema cache|does not exist/i.test(error.message)) return [];
    throw error;
  }
  return data as TradeRequest[];
}

export async function fetchMyTrade(db: SupabaseClient, id: string) {
  const [items, offers, events] = await Promise.all([
    db.from("trade_items").select("id,request_id,pos,card_id,game,name,set_name,set_code,number,image,lang,condition,variant,qty,price_cents,cm_url,note,photos,a_lang,a_condition,a_variant,a_qty,a_price_cents,accepted,reason").eq("request_id", id).order("pos"),
    db.from("trade_offers").select("id,request_id,version,method,market_cents,pct,amount_cents,items,comment,valid_until,created_at,decision,decided_at").eq("request_id", id).order("version"),
    db.from("trade_events").select("id,request_id,at,role,action,visible,detail").eq("request_id", id).order("id"),
  ]);
  if (items.error) throw items.error;
  if (offers.error) throw offers.error;
  if (events.error) throw events.error;
  return { items: items.data as TradeItem[], offers: offers.data as TradeOffer[], events: events.data as TradeEvent[] };
}

export async function decideOffer(db: SupabaseClient, id: string, version: number, accept: boolean) {
  const { error } = await db.rpc("trade_decide", { p_id: id, p_version: version, p_accept: accept });
  if (error) throw new Error(error.message);
}
export async function cancelTrade(db: SupabaseClient, id: string) {
  const { error } = await db.rpc("trade_cancel", { p_id: id });
  if (error) throw new Error(error.message);
}
export async function fetchBalance(db: SupabaseClient, user?: string): Promise<Balance | null> {
  const { data, error } = await db.rpc("store_credit_balance", user ? { p_user: user } : {});
  if (error) return null;
  return { available_cents: Number((data as Balance).available_cents ?? 0), locked_cents: Number((data as Balance).locked_cents ?? 0) };
}
export async function fetchLedger(db: SupabaseClient) {
  const { data, error } = await db.from("store_credit_ledger").select("id,at,locked_delta,available_delta,kind,request_id,note").order("id", { ascending: false }).limit(100);
  if (error) return [];
  return data as { id: number; at: string; locked_delta: number; available_delta: number; kind: string; request_id: string | null; note: string | null }[];
}

// ─── Saved lists ─────────────────────────────────────────────────
export type Draft = { id: string; name: string; items: TradeLine[]; updated_at: string };
export async function fetchDrafts(db: SupabaseClient): Promise<Draft[]> {
  const { data, error } = await db.from("trade_drafts").select("id,name,items,updated_at").order("updated_at", { ascending: false });
  if (error) return [];
  return data as Draft[];
}
export async function saveDraft(db: SupabaseClient, userId: string, d: { id?: string; name: string; items: TradeLine[] }) {
  const row = { user_id: userId, name: d.name.slice(0, 80), items: d.items, updated_at: new Date().toISOString() };
  const q = d.id ? db.from("trade_drafts").update(row).eq("id", d.id).select("id").single() : db.from("trade_drafts").insert(row).select("id").single();
  const { data, error } = await q;
  if (error) throw new Error(/trade_draft_limit/.test(error.message) ? "trade_draft_limit" : error.message);
  return (data as { id: string }).id;
}
export async function deleteDraft(db: SupabaseClient, id: string) {
  const { error } = await db.from("trade_drafts").delete().eq("id", id);
  if (error) throw error;
}

// ─── Photos (private bucket; own folder; JPEG/PNG/WebP, max 10 MB) ─
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export async function uploadTradePhoto(db: SupabaseClient, userId: string, submitKey: string, file: File): Promise<string> {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error("trade_photo_type");
  if (file.size > 10 * 1024 * 1024) throw new Error("trade_photo_size");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${userId}/${submitKey}/${crypto.randomUUID().slice(0, 12)}.${ext}`;
  const { error } = await db.storage.from("trade-photos").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}
export async function photoUrl(db: SupabaseClient, path: string): Promise<string | null> {
  const { data } = await db.storage.from("trade-photos").createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}

// ─── Admin ───────────────────────────────────────────────────────
export type AdminRow = TradeRequest & { offer: Omit<TradeOffer, "items"> | null; games: string[] };
export async function adminList(db: SupabaseClient, status: string, q: string): Promise<AdminRow[]> {
  const { data, error } = await db.rpc("trade_admin_list", { p_status: status || null, p_q: q.replace(/[%,()*]/g, " ").trim() || null, p_limit: 500 });
  if (error) throw new Error(error.message);
  return data as AdminRow[];
}
export type AdminTrade = TradeRequest & { items: TradeItem[]; offers: TradeOffer[]; events: TradeEvent[]; credit: Balance | null };
export async function adminGet(db: SupabaseClient, id: string): Promise<AdminTrade> {
  const { data, error } = await db.rpc("trade_admin_get", { p_id: id });
  if (error) throw new Error(error.message);
  return data as AdminTrade;
}
export async function adminItem(db: SupabaseClient, itemId: number, p: Partial<Pick<TradeItem, "a_lang" | "a_condition" | "a_variant" | "a_qty" | "a_price_cents" | "accepted" | "reason" | "a_note">>) {
  const { error } = await db.rpc("trade_admin_item", { p_item: itemId, p });
  if (error) throw new Error(error.message);
}
export async function adminNote(db: SupabaseClient, id: string, note: string) {
  const { error } = await db.rpc("trade_admin_note", { p_id: id, p_note: note });
  if (error) throw new Error(error.message);
}
export async function adminOffer(db: SupabaseClient, id: string, comment: string, pct: number | null) {
  const { data, error } = await db.rpc("trade_admin_offer", { p_id: id, p_comment: comment, p_pct: pct });
  if (error) throw new Error(error.hint ? `${error.message}: ${error.hint}` : error.message);
  return data as { version: number; market_cents: number; amount_cents: number };
}
export async function adminStep(db: SupabaseClient, id: string, step: "received" | "reject" | "cancel", reason?: string) {
  const { error } = await db.rpc("trade_admin_step", { p_id: id, p_step: step, p_reason: reason ?? null });
  if (error) throw new Error(error.hint ? `${error.message}: ${error.hint}` : error.message);
}
export async function adminComplete(db: SupabaseClient, id: string, ref: string, note: string) {
  const { error } = await db.rpc("trade_admin_complete", { p_id: id, p_ref: ref || null, p_note: note || null });
  if (error) throw new Error(error.hint ? `${error.message}: ${error.hint}` : error.message);
}
export async function adminSaveSettings(db: SupabaseClient, p: Partial<TradeSettings>) {
  const { error } = await db.rpc("trade_settings_save", { p });
  if (error) throw new Error(error.hint ? error.hint : error.message);
}
export async function adminAdjustCredit(db: SupabaseClient, user: string, cents: number, note: string, key: string) {
  const { data, error } = await db.rpc("store_credit_adjust", { p_user: user, p_cents: cents, p_note: note, p_key: key });
  if (error) throw new Error(error.hint ? error.hint : error.message);
  return data as Balance;
}
export async function adminStats(db: SupabaseClient) {
  const { data, error } = await db.rpc("trade_stats");
  if (error) throw new Error(error.message);
  return data as {
    total: number; open: number; to_review: number; by_status: Record<string, number>; cash_paid_cents: number; credit_issued_cents: number;
    credit_locked_cents: number; cards_acquired: number; avg_completed_cents: number; method: Record<string, number>; games: Record<string, number>; avg_hours: number | null;
  };
}

/** The value that counts for one card: the admin's correction, else the customer's. */
export const eff = (i: TradeItem) => ({
  lang: i.a_lang ?? i.lang, condition: i.a_condition ?? i.condition, variant: i.a_variant ?? i.variant,
  qty: i.a_qty ?? i.qty, price_cents: i.a_price_cents ?? i.price_cents,
});
