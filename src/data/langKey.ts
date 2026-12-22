/** Normalise card-language codes from products, sets and collections ("EN", "jp", "zh-tw" …). */
export function langKey(code: string | null | undefined): string {
  const c = (code ?? "").trim().toLowerCase();
  if (c === "jp" || c === "jpn") return "ja";
  if (c === "kr") return "ko";
  if (c === "zh-hant") return "zh-tw";
  if (c === "zh-hans" || c === "cn") return "zh-cn";
  return c;
}
