// Checks for admin image uploads (card scans, set logos): only plain picture formats and a sane size.
// SVG is refused on purpose (it can contain scripts).
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/avif"] as const;
export const IMAGE_ACCEPT = IMAGE_TYPES.join(",");
export const IMAGE_MAX_MB = 5;
export function imageFileProblem(f: File): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(f.type)) return `${f.name}: only PNG, JPEG, WebP or AVIF pictures`;
  if (f.size > IMAGE_MAX_MB * 1024 * 1024) return `${f.name}: larger than ${IMAGE_MAX_MB} MB`;
  if (f.size < 200) return `${f.name}: file is empty`;
  return null;
}
export const fileExt = (f: File) => ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif" })[f.type] ?? "img";
