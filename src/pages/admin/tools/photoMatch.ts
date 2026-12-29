// Bulk product photos (owner, 29 Dec 2026): read the owner's photo file names and find the product for each.
// Names look like:
//   "Mew ex - 30th Celebration - 129-103 - Japanese - Front.webp"
//   "Mew VMAX - VMAX Climax - 280-184 - Japanese - PSA 10 - Front.webp"            (graded)
//   "One Piece - Boa Hancock - The Azure Sea's Seven - OP14-112 - English - Special Card - Back.webp"
//   "Golduck 3-Pack Blister - Mega Evolution - French - View 03.webp"              (sealed, no number)
// Pure functions – tested in tests/photoMatch.test.mjs.
import { numberKey } from "../../../shared/cardNumber.mjs";
import { foldSearch } from "../../../shared/searchText.mjs";

export const LANGS: Record<string, string> = {
  english: "EN", german: "DE", french: "FR", japanese: "JP", korean: "KO", chinese: "ZH", "simplified chinese": "ZH", "traditional chinese": "ZH",
  italian: "IT", spanish: "ES", portuguese: "PT", dutch: "NL", thai: "TH", indonesian: "ID",
};
const GAME_PREFIX: Record<string, string> = { "one piece": "onepiece", riftbound: "riftbound", "yu-gi-oh!": "yugioh", "yu-gi-oh": "yugioh", magic: "magic", pokemon: "pokemon", "pokémon": "pokemon" };

export type PhotoInfo = {
  file: string;
  game: string | null;
  name: string;
  set: string | null;
  number: string | null;
  lang: string | null;
  extras: string[];
  /** graded copy: grader + grade ("PSA", "10") */
  grader: string | null;
  grade: string | null;
  side: "front" | "back" | "view";
  /** order inside the same side: "Front" = 1, "Front 02" = 2, "View 03" = 3 */
  n: number;
};

const GRADE = /^(PSA|PCA|CGC|BGS|BECKETT|SGC|ACE|AP|COLLECT ?AURA|GRADED)\s*([0-9]+(?:\.[05])?)$/i;

export function parsePhotoName(file: string): PhotoInfo | null {
  const base = file.replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]+$/i, "").trim();
  let parts = base.split(" - ").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) return null;
  // last part = which photo
  const last = parts.pop()!;
  const sm = /^(front|back|view)(?:\s+(\d+))?$/i.exec(last);
  const side = (sm ? sm[1].toLowerCase() : "view") as PhotoInfo["side"];
  const n = sm?.[2] ? Number(sm[2]) : sm ? 1 : 50; // "Charmander Side" = an extra view at the end
  // optional game prefix
  let game: string | null = null;
  const g = GAME_PREFIX[parts[0].toLowerCase()];
  if (g && parts.length > 3) { game = g; parts = parts.slice(1); }
  // language = the last part that is a language word
  const li = parts.map((p) => p.toLowerCase()).lastIndexOf(parts.map((p) => p.toLowerCase()).reverse().find((p) => p in LANGS) ?? "\u0000");
  if (li < 1) return null;
  const lang = LANGS[parts[li].toLowerCase()];
  const extras = parts.slice(li + 1);
  const head = parts.slice(0, li);
  // number = the part right before the language when it contains a digit (singles); sealed products have none
  let number: string | null = null;
  if (head.length >= 3 && /\d/.test(head[head.length - 1]) && head[head.length - 1].length <= 20) {
    // "/" can't be in a file name, so "129-103" means 129/103 – only when both sides have the same letter prefix
    // ("129-103", "TG04-TG30", "GG41-GG70"); One Piece "OP14-112" is a real dash (set OP14, card 112) and stays.
    number = head.pop()!.replace(/^([A-Z]*)(\d+[a-z]?)-\1(\d+)$/i, "$1$2/$1$3");
    number = number.replace(/^([A-Z]+)-(\d+)-(\d+)$/i, "$1-$2/$3"); // Riftbound "SFD-237-221" → "SFD-237/221"
  }
  const name = head[0];
  const set = head.length > 1 ? head.slice(1).join(" - ") : null;
  let grader: string | null = null, grade: string | null = null;
  for (const e of extras) {
    const m = GRADE.exec(e);
    if (m) { grader = m[1].toUpperCase(); grade = String(Number(m[2])); }
  }
  return { file, game, name, set, number, lang, extras, grader, grade, side, n };
}

export type MatchProduct = {
  id: string; sku: string | null; slug: string; kind: string; game: string | null;
  name_en: string | null; name_de: string | null; name_fr: string | null;
  set_name: string | null; card_number: string | null; card_language: string | null; product_language?: string | null;
  grader: string | null; grade: string | number | null; images: string[] | null;
};

const words = (s: string | null | undefined) => new Set(foldSearch(s ?? "").split(" ").filter((w) => w.length > 1 || /\d/.test(w)));
function overlap(a: Set<string>, b: Set<string>) {
  if (!a.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / a.size;
}
const sameLang = (a: string | null, b: string | null) => {
  const x = (a ?? "").toUpperCase().replace("JA", "JP"), y = (b ?? "").toUpperCase().replace("JA", "JP");
  return !!x && x === y;
};

export type Match = { status: "ok" | "choose" | "none"; product: MatchProduct | null; candidates: MatchProduct[] };

// sealed product kinds as they are written in file names
const KIND_WORDS: Record<string, string> = {
  elite_trainer_box: "elite trainer box etb", booster_display: "booster display", blister: "blister pack",
  tin: "tin", collection: "collection box", starter_deck: "starter deck", other: "",
};
/** graded/sealed names carry the grade or nothing useful after "·" ("Leafeon V · PSA 9") */
const baseName = (s: string | null | undefined) => (s ?? "").split("·")[0];

/** Find the product for one photo (all photos of the same item give the same answer). */
export function matchPhoto(p: PhotoInfo, products: MatchProduct[]): Match {
  const nameW = words(p.name), setW = words(p.set);
  const lang = (x: MatchProduct) => x.card_language ?? x.product_language ?? null;
  const names = (x: MatchProduct) => [x.name_en, x.name_de, x.name_fr].map(baseName);
  let cands: MatchProduct[];
  let score: (x: MatchProduct) => number;
  let min: number;
  if (p.grader) {
    // graded slabs are stored without a card number: name + grade + language (grader company as a tie-breaker)
    const grader = p.grader.replace("BECKETT", "BGS").replace(/\s/g, "");
    cands = products.filter((x) => x.kind === "graded" && String(Number(x.grade)) === p.grade && sameLang(lang(x), p.lang)
      && (!p.game || !x.game || x.game === p.game));
    score = (x) => Math.max(...names(x).map((nm) => overlap(nameW, words(nm)))) * 2
      + (p.number && numberKey(x.card_number) === numberKey(p.number) ? 1 : 0)
      + ((x.grader ?? "").toUpperCase().replace(/\s/g, "") === grader ? 0.5 : 0);
    min = 2;
  } else if (p.number) {
    const key = numberKey(p.number);
    cands = products.filter((x) => x.kind === "single" && (!p.game || !x.game || x.game === p.game)
      && key != null && numberKey(x.card_number) === key && sameLang(lang(x), p.lang));
    score = (x) => Math.max(...names(x).map((nm) => overlap(nameW, words(nm)))) * 2 + overlap(setW, words(x.set_name));
    min = 1;
  } else {
    // sealed: most of the product's words (name, set, kind) must be in the file name
    const fileW = new Set([...nameW, ...setW]);
    cands = products.filter((x) => x.kind !== "single" && x.kind !== "graded" && (!lang(x) || sameLang(lang(x), p.lang)));
    score = (x) => Math.max(...names(x).map((nm) => {
      const pw = words(`${nm} ${x.set_name ?? ""} ${KIND_WORDS[x.kind] ?? ""}`);
      return pw.size ? overlap(pw, fileW) : 0;
    })) * 3;
    min = 1.8;
  }
  const scored = cands.map((x) => ({ x, s: score(x) })).filter((c) => c.s >= min).sort((a, b) => b.s - a.s);
  if (!scored.length) return { status: "none", product: null, candidates: cands.slice(0, 8) };
  const best = scored.filter((c) => c.s === scored[0].s).map((c) => c.x);
  if (best.length === 1) return { status: "ok", product: best[0], candidates: scored.map((c) => c.x).slice(0, 8) };
  // several copies of the same card (other condition or printing): only a suggestion – the admin decides
  const free = best.filter((x) => !x.images?.length);
  return { status: "choose", product: free.length === 1 ? free[0] : null, candidates: best.slice(0, 8) };
}

/** Order of the photos of one product: fronts, backs, then the other views (each by their number). */
export function photoOrder(a: PhotoInfo, b: PhotoInfo) {
  const r = { front: 0, back: 1, view: 2 } as const;
  return r[a.side] - r[b.side] || a.n - b.n || a.file.localeCompare(b.file);
}

/** One product's photos: all files whose name means the same item ("… - Front", "… - Back", "… - View 02"). */
export type PhotoGroup = { key: string; info: PhotoInfo; files: PhotoInfo[] };

/**
 * Group the chosen files by item. The owner's export has the same photo in several folders
 * ("High Quality", "Website", "Thumbnails"): the biggest version of each name is kept, the rest is ignored.
 */
export function groupPhotos<T extends { name: string; path: string; size: number }>(files: T[]): { groups: PhotoGroup[]; unreadable: string[]; pick: Map<string, T> } {
  const pick = new Map<string, T>(); // file name → best file
  for (const f of files) {
    const cur = pick.get(f.name);
    if (!cur || f.size > cur.size) pick.set(f.name, f);
  }
  const groups = new Map<string, PhotoGroup>();
  const unreadable: string[] = [];
  for (const name of pick.keys()) {
    const p = parsePhotoName(name);
    if (!p) { unreadable.push(name); continue; }
    const key = [p.game, p.name, p.set, p.number, p.lang, p.grader, p.grade].join("|").toLowerCase();
    const g = groups.get(key) ?? { key, info: p, files: [] };
    g.files.push(p);
    groups.set(key, g);
  }
  for (const g of groups.values()) g.files.sort(photoOrder);
  return { groups: [...groups.values()].sort((a, b) => a.info.name.localeCompare(b.info.name)), unreadable, pick };
}

/**
 * New photo list of a product: its photos stay first and unchanged, the new ones follow in Front, Back, View order.
 * Single cards: the first new Front / Back photo is marked as the copy's front / back (camera icon in the shop),
 * unless the product already has a photo marked that way.
 */
export function addPhotos(existing: string[], added: { url: string; side: PhotoInfo["side"] }[], markSides: boolean,
  setSide: (list: string[], i: number, side: "f" | "b" | null) => string[], sideOf: (u: string) => "f" | "b" | null): string[] {
  let list = [...existing, ...added.map((a) => a.url)];
  if (!markSides) return list;
  for (const [side, mark] of [["front", "f"], ["back", "b"]] as const) {
    if (existing.some((u) => sideOf(u) === mark)) continue;
    const i = added.findIndex((a) => a.side === side);
    if (i >= 0) list = setSide(list, existing.length + i, mark);
  }
  return list;
}
