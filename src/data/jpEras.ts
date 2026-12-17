/**
 * Japanese Pokémon TCG eras (series) in Latin letters only (no Japanese characters are shown).
 * Only the recognised names of the real eras – nothing invented. Eras already written in Latin letters
 * (VS, web, ADV, PCG, LEGEND, BW, XY, XY BREAK) stay as they are. Unknown names are shown unchanged.
 */
const ERAS: Record<string, string> = {
  "ポケットモンスターカードゲーム": "Pocket Monsters Card Game",
  "ポケモンカード★neo": "Pokémon Card ★neo",
  "ポケモンカードe": "Pokémon Card e",
  "サン＆ムーン": "Sun & Moon",
  "サン&ムーン": "Sun & Moon",
  "剣と盾": "Sword & Shield",
  "ポケモンカードゲーム スカーレット&バイオレット": "Scarlet & Violet",
  "スカーレット&バイオレット": "Scarlet & Violet",
  "ポケモンカードゲーム MEGA": "Mega Evolution",
  "MEGA": "Mega Evolution",
  "BW": "Black & White",
  "Original Era": "Original",
  // Korean, Chinese, Thai, Indonesian series names → the same English era names (one entry per era in the filter)
  "검과 방패": "Sword & Shield", "스칼렛・바이올렛": "Scarlet & Violet", "썬&문": "Sun & Moon",
  "剑&盾": "Sword & Shield", "太阳&月亮": "Sun & Moon", "朱&紫": "Scarlet & Violet",
  "劍＆盾": "Sword & Shield", "朱&紫系列": "Scarlet & Violet",
  "ซอร์ด แอนด์ ชีลด์": "Sword & Shield", "สการ์เล็ต&ไวโอเล็ต": "Scarlet & Violet",
  "Pedang & Perisai": "Sword & Shield",
};

// Japanese, Chinese, Korean or Thai letters
const hasJapanese = (s: string) => /[぀-ヿ㐀-鿿＀-￯가-힯ᄀ-ᇿ฀-๿]/.test(s);

/** "剣と盾" → "Sword & Shield"; "BW" → "BW". The Japanese original stays in the database (search, matching). */
export function eraLabel(series: string | null | undefined): string {
  const s = String(series ?? "").trim();
  if (!s) return "";
  // Never show Japanese characters: an unknown Japanese era is shown as "Other".
  return ERAS[s] ?? (hasJapanese(s) ? "Other" : s);
}

/** Only the Latin part (for compact places), falling back to the original. */
export function eraShort(series: string | null | undefined): string {
  const s = String(series ?? "").trim();
  return ERAS[s] ?? (hasJapanese(s) ? "Other" : s);
}

export { hasJapanese };

/** Official English names of the Japanese rarity names printed in the card data. Unknown values stay unchanged. */
const RARITIES: Record<string, string> = {
  "コモン": "Common", "アンコモン": "Uncommon", "レア": "Rare", "ダブルレア": "Double Rare", "トリプルレア": "Triple Rare",
  "ウルトラレア": "Ultra Rare", "アートレア": "Art Rare", "スペシャルアートレア": "Special Art Rare", "ハイパーレア": "Hyper Rare",
  "シャイニーレア": "Shiny Rare", "シャイニースーパーレア": "Shiny Super Rare", "キャラクターレア": "Character Rare",
  "キャラクタースーパーレア": "Character Super Rare", "スーパーレア": "Super Rare", "シークレットレア": "Secret Rare",
  "プロモ": "Promo", "エーススペック": "ACE SPEC", "色違い": "Shiny", "なし": "None",
};
export const rarityLabel = (r: string | null | undefined) => (r ? RARITIES[r.trim()] ?? (hasJapanese(r) ? "" : r) : "");
