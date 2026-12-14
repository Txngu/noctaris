/**
 * Product photos: every uploaded photo gets a main picture (product page, zoom) and a small thumbnail
 * (lists, search, cart, hover previews). Both are stored in the public "product-images" bucket as WebP.
 *
 * The product keeps one URL per photo in `images`. The thumbnail travels with it in the URL fragment:
 *   https://…/product-images/p/2026-12-14/abc.webp#thumb=p/2026-12-14/abc.thumb.webp
 * Browsers ignore the fragment when loading the main picture, so old pages and other code keep working,
 * and no database change is needed. Photos without "#thumb=" simply use the main picture everywhere.
 */
import { supabase } from "./supabase";

const BUCKET = "product-images";
const MAIN_MAX = 1600; // px, longest side – sharp on the product page, ~150–400 KB
const THUMB_MAX = 480; // px – lists and previews, ~15–40 KB

/** URL of the main picture (without the thumbnail note). */
export const mainOf = (url: string | null | undefined) => (url ? url.split("#")[0] : null);

/** URL of the small picture; the main one when the photo has no thumbnail. */
export function thumbOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /#thumb=([^&]+)/.exec(url);
  if (!m) return url;
  const path = decodeURIComponent(m[1]);
  return /^https?:\/\//.test(path) ? path : publicUrl(path);
}
export const hasThumb = (url: string | null | undefined) => !!url && /#thumb=/.test(url);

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

/** Give an existing photo its own thumbnail (new file name, so no cache shows the old one). */
export async function replaceThumb(photoUrl: string, thumbFile: Blob): Promise<string> {
  check(thumbFile);
  const path = `${newBase()}.thumb.webp`;
  await put(path, await resizeToWebp(thumbFile, THUMB_MAX, 0.8));
  return `${mainOf(photoUrl)}#thumb=${encodeURIComponent(path)}`;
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
