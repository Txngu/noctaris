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
  "ポケモンカードゲーム MEGA": "MEGA",
};

const hasJapanese = (s: string) => /[぀-ヿ㐀-鿿＀-￯]/.test(s);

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
