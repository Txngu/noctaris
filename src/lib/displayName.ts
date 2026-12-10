// One place that decides how card and set names are SHOWN (the originals stay in the database for search,
// matching and links). Order: 1. official name in the visitor's language, 2. our verified English name,
// 3. Latin transliteration (kana → Hepburn romaji), 4. for sets only: the set code. Names are never invented.
import { latinName, pokedexNow, type DexEntry } from "../data/pokedex";

export const CJK = /[぀-ヿ㐀-鿿가-힯ｦ-ﾟ]/;
export const hasCJK = (s: string | null | undefined) => !!s && CJK.test(s);

// ─── Kana → romaji (modified Hepburn) ─────────────────────────────
const BASE: Record<string, string> = {
  あ: "a", い: "i", う: "u", え: "e", お: "o", か: "ka", き: "ki", く: "ku", け: "ke", こ: "ko", さ: "sa", し: "shi", す: "su", せ: "se", そ: "so",
  た: "ta", ち: "chi", つ: "tsu", て: "te", と: "to", な: "na", に: "ni", ぬ: "nu", ね: "ne", の: "no", は: "ha", ひ: "hi", ふ: "fu", へ: "he", ほ: "ho",
  ま: "ma", み: "mi", む: "mu", め: "me", も: "mo", や: "ya", ゆ: "yu", よ: "yo", ら: "ra", り: "ri", る: "ru", れ: "re", ろ: "ro", わ: "wa", を: "o", ん: "n",
  が: "ga", ぎ: "gi", ぐ: "gu", げ: "ge", ご: "go", ざ: "za", じ: "ji", ず: "zu", ぜ: "ze", ぞ: "zo", だ: "da", ぢ: "ji", づ: "zu", で: "de", ど: "do",
  ば: "ba", び: "bi", ぶ: "bu", べ: "be", ぼ: "bo", ぱ: "pa", ぴ: "pi", ぷ: "pu", ぺ: "pe", ぽ: "po", ゔ: "vu",
  ぁ: "a", ぃ: "i", ぅ: "u", ぇ: "e", ぉ: "o",
};
const SMALL: Record<string, string> = { ゃ: "ya", ゅ: "yu", ょ: "yo" };
const toHira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** Kana-only text (with Latin letters, digits, spaces, punctuation) → romaji; null when it contains kanji/hangul. */
export function kanaToRomaji(text: string): string | null {
  if (/[㐀-鿿가-힯]/.test(text)) return null;
  const s = toHira(text.normalize("NFKC"));
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i], next = s[i + 1];
    if (c === "っ") { const r = BASE[next] ?? ""; out += r ? r[0] : ""; continue; }       // ッ doubles the next consonant
    if (c === "ー") { out += out.slice(-1); continue; }                                     // long vowel
    if (SMALL[next] && BASE[c]) { const b = BASE[c]; out += (/^(shi|chi|ji)$/.test(b) ? b.slice(0, -1) + SMALL[next].slice(1) : b.slice(0, -1) + SMALL[next]); i++; continue; }
    if (c === "ゔ" && /[ぁぃぇぉ]/.test(next ?? "")) { out += "v" + BASE[next]; i++; continue; }
    if (/[ァ-ヿ]/.test(c) && !BASE[c]) { out += ""; continue; }
    if (c === "・") { out += " "; continue; }
    out += BASE[c] ?? c;
  }
  // Words: capitalise each part
  return out.replace(/\s+/g, " ").trim().replace(/(^|\s)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()) || null;
}

type SetLike = { name: string; name_noctaris?: string | null; names?: Record<string, string> | null; code?: string | null; external_id?: string | null };

/** Set name to show: never Japanese/Korean/Chinese characters. */
export function displaySetName(s: SetLike | null | undefined, lang?: string): string {
  if (!s) return "";
  const local = lang ? s.names?.[lang] : null;
  if (local && !hasCJK(local)) return local;
  if (s.name_noctaris && !hasCJK(s.name_noctaris)) return s.name_noctaris;
  if (!hasCJK(s.name)) return s.name;
  const roma = kanaToRomaji(s.name);
  if (roma) return roma;
  const code = s.code ?? s.external_id;
  return code ? `${code} (JP)` : s.name;
}

/** Card name to show: Pokémon part in Latin letters ("リザードンex" → "Charizard ex"); kana-only names transliterated. */
export function displayCardName(name: string | null | undefined, dex: DexEntry[] | null = pokedexNow()): string {
  const n = latinName(name, dex);
  if (!hasCJK(n)) return n;
  return kanaToRomaji(n) ?? n;
}
