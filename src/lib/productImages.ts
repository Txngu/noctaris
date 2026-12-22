/**
 * Product photos: every uploaded photo gets a main picture (product page, zoom) and a small thumbnail
 * (lists, search, cart, hover previews). Both are stored in the public "product-images" bucket as WebP.
 *
 * The product keeps one URL per photo in `images`. The thumbnail travels with it in the URL fragment:
 *   https://…/product-images/p/2026-12-14/abc.webp#thumb=p/2026-12-14/abc.thumb.webp
 * Browsers ignore the fragment when loading the main picture, so old pages and other code keep working,
 * and no database change is needed. Photos without "#thumb=" simply use the main picture everywhere.
 *
 * Chosen product thumbnail (owner, 22 Dec 2026): the FIRST photo may carry "&show=…" – the picture the shop uses
 * as the product's thumbnail (lists, search, cart, hover preview) instead of the main photo's own thumbnail,
 * e.g. the thumbnail of photo 2 or a separately uploaded picture. The photo's own "#thumb=" stays untouched,
 * so "back to the main picture's thumbnail" is always possible.
 */
import { supabase } from "./supabase";

const BUCKET = "product-images";
const MAIN_MAX = 1600; // px, longest side – sharp on the product page, ~150–400 KB
const THUMB_MAX = 480; // px – lists and previews, ~15–40 KB

/** URL of the main picture (without the thumbnail note). */
export const mainOf = (url: string | null | undefined) => (url ? url.split("#")[0] : null);

// The fragment after "#" holds notes about a photo, all optional, in this order:
//   thumb=<path>  the photo's own small picture
//   show=<ref>    (first photo only) the picture used as the product thumbnail instead
//   side=f|b      single cards: this photo is the Front / Back of the copy (owner, 22 Dec 2026)
type Frag = { thumb?: string; show?: string; side?: string }; // raw (URL-encoded) values
function fragOf(url: string): Frag {
  const i = url.indexOf("#");
  const out: Frag = {};
  if (i < 0) return out;
  for (const part of url.slice(i + 1).split("&")) {
    const [k, v] = part.split("=");
    if ((k === "thumb" || k === "show" || k === "side") && v) out[k] = v;
  }
  return out;
}
function withFrag(url: string, patch: Partial<Record<keyof Frag, string | null>>): string {
  const f: Frag = { ...fragOf(url) };
  for (const [k, v] of Object.entries(patch) as [keyof Frag, string | null][]) {
    if (v) f[k] = v; else delete f[k];
  }
  const parts = (["thumb", "show", "side"] as const).filter((k) => f[k]).map((k) => `${k}=${f[k]}`);
  return parts.length ? `${mainOf(url)}#${parts.join("&")}` : mainOf(url)!;
}
const dec = (v: string | undefined) => (v ? decodeURIComponent(v) : null);

/** URL of the small picture; the chosen product thumbnail on the first photo, else the photo's own. */
export function thumbOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const show = dec(fragOf(url).show);
  return show ? refUrl(show) : ownThumbOf(url);
}
/** The photo's own small picture (ignores a chosen product thumbnail) – gallery strip, photo previews. */
export function ownThumbOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const t = dec(fragOf(url).thumb);
  return t ? refUrl(t) : mainOf(url);
}
const refUrl = (ref: string) => (/^https?:\/\//.test(ref) ? ref : publicUrl(ref));

/** Reference (storage path or URL) of a photo's own small picture – what "show=" points to. */
export function ownThumbRef(url: string): string {
  return dec(fragOf(url).thumb) ?? mainOf(url)!;
}
/** The chosen product thumbnail of the first photo, or null when it uses its own. */
export function shownRef(url: string | null | undefined): string | null {
  return url ? dec(fragOf(url).show) : null;
}
/** Set (ref) or remove (null) the chosen product thumbnail on a photo URL; its own thumbnail is kept. */
export const withShown = (url: string, ref: string | null) => withFrag(url, { show: ref ? encodeURIComponent(ref) : null });
export const hasThumb = (url: string | null | undefined) => !!url && !!fragOf(url).thumb;

/** Single cards: "f" = front, "b" = back of the copy, null = not marked. */
export const sideOf = (url: string | null | undefined): "f" | "b" | null => {
  const s = url ? fragOf(url).side : undefined;
  return s === "f" || s === "b" ? s : null;
};
/** Mark photo i as front / back (only one photo can be each) or clear the mark. */
export const setSide = (list: string[], i: number, side: "f" | "b" | null) =>
  list.map((u, k) => (k === i ? withFrag(u, { side }) : side && sideOf(u) === side ? withFrag(u, { side: null }) : u));
/** Front and back photo of a single card copy. Without marks: the first photo is the front. */
export function frontBack(list: string[] | null | undefined): { front: string | null; back: string | null } {
  const l = (list ?? []).filter(Boolean);
  const back = l.find((u) => sideOf(u) === "b") ?? null;
  const front = l.find((u) => sideOf(u) === "f") ?? l.find((u) => u !== back) ?? null;
  return { front, back };
}

function publicUrl(path: string) {
  return supabase!.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Scale an image down (never up) and encode as WebP. */
export async function resizeToWebp(src: Blob, max: number, quality: number): Promise<Blob> {
  const bmp = await createImageBitmap(src);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/webp", quality));
  if (!out) throw new Error("This browser cannot create WebP pictures – please use Chrome, Edge or Firefox.");
  return out;
}

async function put(path: string, blob: Blob) {
  const { error } = await supabase!.storage.from(BUCKET).upload(path, blob, { cacheControl: "31536000", contentType: "image/webp", upsert: false });
  if (error) throw new Error(/row-level security|not allowed|403/i.test(error.message) ? "Only admins can upload pictures – please sign in again." : error.message);
}

const newBase = () => `p/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}`;
const check = (f: Blob) => {
  if (!f.type.startsWith("image/")) throw new Error("Please choose a picture (JPG, PNG or WebP).");
  if (f.size > 25 * 1024 * 1024) throw new Error("Picture is larger than 25 MB.");
};

/**
 * Upload one photo: main picture + thumbnail made from it.
 * `thumbFile` = an own thumbnail (e.g. a close-up crop); otherwise the thumbnail is made from the photo.
 */
export async function uploadProductPhoto(file: Blob, thumbFile?: Blob | null): Promise<string> {
  check(file);
  if (thumbFile) check(thumbFile);
  const base = newBase();
  const [main, thumb] = await Promise.all([resizeToWebp(file, MAIN_MAX, 0.86), resizeToWebp(thumbFile ?? file, THUMB_MAX, 0.8)]);
  await put(`${base}.webp`, main);
  await put(`${base}.thumb.webp`, thumb);
  return `${publicUrl(`${base}.webp`)}#thumb=${encodeURIComponent(`${base}.thumb.webp`)}`;
}

// ─── Choosing what each photo is for (admin) ─────────────────────────────
/** Which picture is the product thumbnail: index of a photo (0 = the main picture's own) or "own" (separate upload). */
export function thumbSource(list: string[]): number | "own" {
  const shown = shownRef(list[0]);
  if (!shown) return 0;
  const j = list.findIndex((u, k) => k > 0 && ownThumbRef(u) === shown);
  return j > 0 ? j : "own";
}
/** New photo order; the chosen thumbnail stays chosen, whichever photo is first now. */
export function reorderPhotos(prev: string[], next: string[]): string[] {
  const keep = shownRef(prev[0]);
  const clean = next.map((u) => withShown(u, null));
  if (clean.length && keep && keep !== ownThumbRef(clean[0])) clean[0] = withShown(clean[0], keep);
  return clean;
}
export const makeMainPhoto = (list: string[], i: number) => reorderPhotos(list, [list[i], ...list.filter((_, j) => j !== i)]);
/** Remove a photo; if it was the thumbnail, the main picture's own thumbnail is used again. */
export function removePhoto(list: string[], i: number): string[] {
  const wasThumb = i > 0 && thumbSource(list) === i;
  const out = reorderPhotos(list, list.filter((_, j) => j !== i));
  return wasThumb && out.length ? [withShown(out[0], null), ...out.slice(1)] : out;
}
/** Use photo i's small picture as the product thumbnail (i = 0: the main picture's own). */
export const thumbnailFromPhoto = (list: string[], i: number) => list.map((u, k) => (k === 0 ? withShown(u, i === 0 ? null : ownThumbRef(list[i])) : u));
/** Use a separately uploaded picture (storage path from uploadThumbOnly) as the product thumbnail. */
export const thumbnailFromUpload = (list: string[], ref: string) => list.map((u, k) => (k === 0 ? withShown(u, ref) : u));

/** Upload a picture that is only used as the product thumbnail; returns its storage path (for withShown). */
export async function uploadThumbOnly(file: Blob): Promise<string> {
  check(file);
  const path = `${newBase()}.thumb.webp`;
  await put(path, await resizeToWebp(file, THUMB_MAX, 0.8));
  return path;
}

/** Give an existing photo its own thumbnail (new file name, so no cache shows the old one). */
export async function replaceThumb(photoUrl: string, thumbFile: Blob): Promise<string> {
  check(thumbFile);
  const path = `${newBase()}.thumb.webp`;
  await put(path, await resizeToWebp(thumbFile, THUMB_MAX, 0.8));
  return withFrag(photoUrl, { thumb: encodeURIComponent(path) }); // chosen product thumbnail and front/back mark stay
}

/** Thumbnail for a photo uploaded before thumbnails existed (the main picture stays untouched). */
export async function addThumbFromMain(photoUrl: string): Promise<string> {
  const res = await fetch(mainOf(photoUrl)!, { mode: "cors" });
  if (!res.ok) throw new Error(`Picture not reachable (${res.status})`);
  return replaceThumb(photoUrl, await res.blob());
}

/** Picture files from a drop or paste event. */
export function imageFiles(list: FileList | DataTransferItemList | null | undefined): File[] {
  if (!list) return [];
  const out: File[] = [];
  for (const it of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    const f = it instanceof File ? it : it.kind === "file" ? it.getAsFile() : null;
    if (f && f.type.startsWith("image/")) out.push(f);
  }
  return out;
}

/** Bulk: thumbnails for every product photo that has none yet (own uploads only). */
export async function addMissingThumbs(onProgress?: (done: number, total: number, failed: number) => void) {
  const rows: { id: string; images: string[] }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase!.from("products").select("id,images").not("images", "eq", "{}").range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as { id: string; images: string[] }[]));
    if ((data ?? []).length < 1000) break;
  }
  const todo = rows.filter((r) => (r.images ?? []).some((u) => u && !hasThumb(u) && u.includes(`/${BUCKET}/`)));
  let done = 0, failed = 0;
  for (const r of todo) {
    const next: string[] = [];
    for (const u of r.images) {
      if (!u || hasThumb(u) || !u.includes(`/${BUCKET}/`)) { next.push(u); continue; }
      try { next.push(await addThumbFromMain(u)); } catch { next.push(u); failed++; }
    }
    // Only the picture list changes – stock, prices and everything else stay as they are.
    const { error } = await supabase!.from("products").update({ images: next }).eq("id", r.id);
    if (error) failed++;
    onProgress?.(++done, todo.length, failed);
  }
  return { products: todo.length, failed };
}
