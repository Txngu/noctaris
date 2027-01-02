import type { SupabaseClient } from "@supabase/supabase-js";
import type { QrEntry } from "../lib/labelJobs";

/** Website QR codes + print queue (owner, 2 Jan 2027; supabase/shop47.sql). Admin only. */
export type QrCode = QrEntry & {
  destination: string;
  category_id: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
  label: { template: "small" | "large" | "custom"; w_mm: number; h_mm: number };
};
export type QrCategory = { id: string; name: string };
export type QueueRow = { id: number; kind: "website_qr"; qr_id: string; copies: number; pos: number; status: "queued" | "printed"; added_at: string };

const FIELDS = "id,name,url,destination,title,description,custom_text,category_id,ecc,branding,label,archived,created_at,updated_at";
const missing = (m: string) => /qr_codes|qr_categories|print_queue|schema cache|does not exist/i.test(m);

/** Public address of the shop used inside QR codes. Set VITE_PUBLIC_SITE_URL once the own domain is live. */
export function siteBase(): string {
  const env = (import.meta.env.VITE_PUBLIC_SITE_URL as string | undefined)?.trim();
  const b = env || `${window.location.origin}${import.meta.env.BASE_URL}`;
  return b.endsWith("/") ? b : `${b}/`;
}
export const pageUrl = (path: string) => `${siteBase()}#${path.startsWith("/") ? path : `/${path}`}`;

/** Same rule as SQL qr_url_ok(): https only, no user:password@, no tokens or keys. */
export function qrUrlProblem(u: string): string | null {
  const s = u.trim();
  if (!s) return "Enter an address.";
  if (s.length > 2000) return "The address is too long.";
  if (!/^https:\/\//i.test(s)) return "Only https:// addresses.";
  if (/[\s<>"]/.test(s)) return "The address contains spaces or quotes.";
  if (/^https:\/\/[^/?#]*@/i.test(s)) return "No user name or password in the address.";
  if (/(access_token|refresh_token|id_token|apikey|api_key|sb_secret|sb_publishable|[?&#](token|key|secret|password|pwd|auth)=)/i.test(s)) return "The address contains a login token or key – never put that in a QR code.";
  try { const h = new URL(s).hostname; if (!h.includes(".")) return "Check the address."; } catch { return "Check the address."; }
  return null;
}

export async function fetchQrCodes(db: SupabaseClient): Promise<QrCode[] | null> {
  const { data, error } = await db.from("qr_codes").select(FIELDS).order("updated_at", { ascending: false }).limit(1000);
  if (error) { if (missing(error.message)) return null; throw error; }
  return data as QrCode[];
}
export async function saveQrCode(db: SupabaseClient, q: Partial<QrCode> & { id?: string }) {
  const row = {
    name: q.name, url: q.url, destination: q.destination, title: q.title ?? "", description: q.description ?? "", custom_text: q.custom_text ?? "",
    category_id: q.category_id ?? null, ecc: q.ecc, branding: q.branding, label: q.label, archived: q.archived ?? false,
  };
  const { data, error } = q.id
    ? await db.from("qr_codes").update(row).eq("id", q.id).select(FIELDS).single()
    : await db.from("qr_codes").insert(row).select(FIELDS).single();
  if (error) throw new Error(error.message);
  return data as QrCode;
}
export async function deleteQrCode(db: SupabaseClient, id: string) {
  const { error } = await db.from("qr_codes").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
export async function fetchCategories(db: SupabaseClient): Promise<QrCategory[]> {
  const { data, error } = await db.from("qr_categories").select("id,name").order("name");
  if (error) return [];
  return data as QrCategory[];
}
export async function addCategory(db: SupabaseClient, name: string) {
  const { data, error } = await db.from("qr_categories").insert({ name: name.trim().slice(0, 60) }).select("id,name").single();
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "This category exists already." : error.message);
  return data as QrCategory;
}
export async function renameCategory(db: SupabaseClient, id: string, name: string) {
  const { error } = await db.from("qr_categories").update({ name: name.trim().slice(0, 60) }).eq("id", id);
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "This category exists already." : error.message);
}
export async function deleteCategory(db: SupabaseClient, id: string) {
  const { error } = await db.from("qr_categories").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function fetchQueue(db: SupabaseClient): Promise<QueueRow[]> {
  const { data, error } = await db.from("print_queue").select("id,kind,qr_id,copies,pos,status,added_at").eq("status", "queued").order("pos").order("id");
  if (error) return [];
  return data as QueueRow[];
}
export async function addToQueue(db: SupabaseClient, items: { qr_id: string; copies: number }[]) {
  const cur = await fetchQueue(db);
  let pos = cur.reduce((m, r) => Math.max(m, r.pos), 0);
  const rows = items.map((i) => ({ kind: "website_qr", qr_id: i.qr_id, copies: Math.max(1, Math.min(500, Math.round(i.copies))), pos: ++pos }));
  const { error } = await db.from("print_queue").insert(rows);
  if (error) throw new Error(error.message);
}
export async function updateQueue(db: SupabaseClient, id: number, p: Partial<Pick<QueueRow, "copies" | "pos">>) {
  const { error } = await db.from("print_queue").update(p).eq("id", id);
  if (error) throw new Error(error.message);
}
export async function removeFromQueue(db: SupabaseClient, ids: number[]) {
  const { error } = await db.from("print_queue").delete().in("id", ids);
  if (error) throw new Error(error.message);
}
export async function confirmPrinted(db: SupabaseClient, ids: number[]) {
  const { data, error } = await db.rpc("print_queue_done", { p_ids: ids });
  if (error) throw new Error(error.message);
  return Number(data);
}

/** Pages a QR code can point to. */
export const DESTINATIONS: { key: string; label: string; path?: string }[] = [
  { key: "home", label: "Homepage", path: "/" },
  { key: "sell-trade", label: "Sell & Trade", path: "/sell-trade" },
  { key: "singles", label: "Single cards", path: "/singles" },
  { key: "graded", label: "Graded cards", path: "/graded" },
  { key: "sealed", label: "Sealed products", path: "/sealed" },
  { key: "accessories", label: "Accessories", path: "/accessories" },
  { key: "binder", label: "Digital binder", path: "/binder" },
  { key: "cards", label: "Card database", path: "/cards" },
  { key: "events", label: "Events", path: "/events" },
  { key: "game-pokemon", label: "Pokémon page", path: "/game/pokemon" },
  { key: "game-onepiece", label: "One Piece page", path: "/game/onepiece" },
  { key: "game-yugioh", label: "Yu-Gi-Oh! page", path: "/game/yugioh" },
  { key: "game-magic", label: "Magic page", path: "/game/magic" },
  { key: "game-riftbound", label: "Riftbound page", path: "/game/riftbound" },
  { key: "product", label: "A product page" },
  { key: "social", label: "Instagram / social media" },
  { key: "external", label: "Other website" },
  { key: "custom", label: "Custom address" },
];

export async function searchProducts(db: SupabaseClient, q: string) {
  const s = q.replace(/[%,()*]/g, " ").trim().slice(0, 60);
  if (s.length < 2) return [];
  const { data, error } = await db.from("products").select("slug,name_de,name_en,set_name,card_number,kind,status").neq("status", "draft")
    .or(`name_de.ilike.%${s}%,name_en.ilike.%${s}%,sku.ilike.%${s}%`).order("updated_at", { ascending: false }).limit(12);
  if (error) return [];
  return data as { slug: string; name_de: string; name_en: string | null; set_name: string | null; card_number: string | null; kind: string; status: string }[];
}
