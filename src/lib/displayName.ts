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

/** Set name to show: never Japanese/Korean/Chinese characters. Official/verified names first, else the set code. */
export function displaySetName(s: SetLike | null | undefined, lang?: string): string {
  if (!s) return "";
  const local = lang ? s.names?.[lang] : null;
  if (local && !hasCJK(local)) return local;
  if (s.name_noctaris && !hasCJK(s.name_noctaris)) return s.name_noctaris;
  if (s.names?.en && !hasCJK(s.names.en)) return s.names.en;
  if (!hasCJK(s.name)) return s.name;
  // No verified English name: show the set code (a phonetic transliteration would look like a wrong name).
  const code = s.code ?? s.external_id;
  return code ? String(code) : "–";
}

// Pieces of Japanese card names that have a fixed English form (official TCG wording).
const OWNERS: [string, string][] = [
  ["ロケット団の", "Team Rocket's "], ["マグマ団の", "Team Magma's "], ["アクア団の", "Team Aqua's "], ["ギンガ団の", "Team Galactic's "],
  ["プラズマ団の", "Team Plasma's "], ["フレア団の", "Team Flare's "], ["スカル団の", "Team Skull's "], ["エール団の", "Team Yell's "],
  ["シロナの", "Cynthia's "], ["ナンジャモの", "Iono's "], ["リーリエの", "Lillie's "], ["Nの", "N's "], ["ホップの", "Hop's "], ["マリィの", "Marnie's "],
  ["スグリの", "Kieran's "], ["ゼイユの", "Carmine's "], ["ペパーの", "Arven's "], ["ネモの", "Nemona's "], ["ボタンの", "Penny's "], ["アオキの", "Larry's "],
  ["ヒビキの", "Ethan's "], ["カスミの", "Misty's "], ["タケシの", "Brock's "], ["エリカの", "Erika's "], ["ナツメの", "Sabrina's "], ["サカキの", "Giovanni's "],
  ["マチスの", "Lt. Surge's "], ["カツラの", "Blaine's "], ["キョウの", "Koga's "], ["アンズの", "Janine's "], ["ダイゴの", "Steven's "], ["ミクリの", "Wallace's "],
  ["アカギの", "Cyrus's "], ["グズマの", "Guzma's "], ["ライムの", "Ryme's "], ["タロの", "Tulip's "], ["ハプウの", "Hapu's "], ["グリーンの", "Blue's "],
  ["ブルーの", "Blue's "], ["レッドの", "Red's "], ["ジムリーダーの", "Gym Leader's "],
  ["メガ", "Mega "], ["アローラ", "Alolan "], ["ガラル", "Galarian "], ["ヒスイ", "Hisuian "], ["パルデア", "Paldean "],
  ["ひかる", "Shining "], ["かがやく", "Radiant "], ["わるい", "Dark "], ["やさしい", "Light "], ["ダーク", "Dark "],
];
const BASIC_ENERGY: Record<string, string> = {
  草: "Grass", 炎: "Fire", 水: "Water", 雷: "Lightning", 超: "Psychic", 闘: "Fighting", 悪: "Darkness", 鋼: "Metal", フェアリー: "Fairy",
};

/**
 * Card name to show – never Asian characters:
 *  1. the official English name of this printing (names.en, from the data sync),
 *  2. Pokémon part translated with the Pokédex + fixed pieces ("シロナのミカルゲ" → "Cynthia's Spiritomb", "メガリザードンXex" → "Mega Charizard X ex"),
 *  3. kana written in Latin letters (last resort, only when nothing else is known).
 */
export function displayCardName(name: string | null | undefined, dex: DexEntry[] | null = pokedexNow(), names?: Record<string, string> | null): string {
  const raw = String(name ?? "");
  if (!hasCJK(raw)) return raw;
  if (names?.en && !hasCJK(names.en)) return names.en;
  const energy = /^基本(.+)エネルギー$/.exec(raw.trim());
  if (energy && BASIC_ENERGY[energy[1]]) return `Basic ${BASIC_ENERGY[energy[1]]} Energy`;
  // Fixed pieces first, then the Pokémon name (latinName) on what is left.
  let s = raw.normalize("NFKC");
  let pre = "";
  for (let changed = true; changed; ) {
    changed = false;
    for (const [ja, en] of OWNERS) if (s.startsWith(ja)) { pre += en; s = s.slice(ja.length); changed = true; }
  }
  const tag = s.split(/[&＆]/).map((part) => latinName(part.trim(), dex)).join(" & ");
  const out = (pre + tag).replace(/([A-Za-z])(ex|EX|GX|V|VMAX|VSTAR|BREAK)$/, "$1 $2").replace(/\s+/g, " ").trim();
  if (!hasCJK(out)) return out;
  const roma = kanaToRomaji(out) ?? kanaToRomaji(raw);
  if (roma) return roma;
  // Kanji we cannot read and no English name yet: keep only the Latin part – never show Asian characters.
  const latin = out.replace(new RegExp(CJK.source, "g"), " ").replace(/\s+/g, " ").trim();
  return /[A-Za-z]{3}/.test(latin) ? latin : "Japanese card";
}
