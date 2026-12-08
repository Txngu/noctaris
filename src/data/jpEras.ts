/**
 * Japanese Pokémon TCG eras (series) in Latin letters, with the original Japanese in brackets.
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

/** "剣と盾" → "Sword & Shield (剣と盾)"; "BW" → "BW". */
export function eraLabel(series: string | null | undefined): string {
  const s = String(series ?? "").trim();
  if (!s) return "";
  const latin = ERAS[s];
  if (latin) return `${latin} (${s})`;
  return s;
}

/** Only the Latin part (for compact places), falling back to the original. */
export function eraShort(series: string | null | undefined): string {
  const s = String(series ?? "").trim();
  return ERAS[s] ?? s;
}

export { hasJapanese };
