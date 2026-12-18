import { matchesSearch } from "../shared/searchText.mjs";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

/**
 * Official Pokémon names per Pokédex number (EN master + DE / FR / JA), from our table pokemon_names
 * (filled weekly from PokéAPI data). Loaded once, kept in the browser for a week – typing never asks a server.
 * If the table cannot be loaded, search simply works as before (English / exact text only).
 */
export type DexEntry = {
  dex: number; en: string; de: string | null; fr: string | null; ja: string | null;
  it?: string | null; es?: string | null; ko?: string | null; zh_hans?: string | null; zh_hant?: string | null; ja_roma?: string | null;
};
/** Every name column we search in – the language of the search never limits the language of the cards found. */
const NAME_COLS = ["en", "de", "fr", "it", "es", "ja", "ja_roma", "ko", "zh_hans", "zh_hant"] as const;
const namesOf = (e: DexEntry) => NAME_COLS.map((c) => e[c]).filter((n): n is string => !!n);

const KEY = "noc-pokedex-v2";
const TTL = 7 * 24 * 3600 * 1000;
let mem: DexEntry[] | null = null;
let loading: Promise<DexEntry[] | null> | null = null;
/** The Pokédex if already loaded (no waiting) – for plain functions that cannot use the hook. */
export const pokedexNow = () => mem;

/** Lower case, no accents, only letters/digits separated by single spaces ("Évoli" → "evoli", "Mr. Mime" → "mr mime"). */
export const fold = (s: string | null | undefined) =>
  ` ${String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

export function loadPokedex(): Promise<DexEntry[] | null> {
  if (mem) return Promise.resolve(mem);
  if (loading) return loading;
  loading = (async () => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const c = JSON.parse(raw) as { at: number; list: DexEntry[] };
        if (Date.now() - c.at < TTL && c.list?.length) return (mem = c.list);
      }
    } catch { /* ignore */ }
    if (!supabase) return null;
    const out: DexEntry[] = [];
    for (let from = 0; ; from += 1000) {
      let { data, error } = await supabase.from("pokemon_names").select("dex,en,de,fr,it,es,ja,ja_roma,ko,zh_hans,zh_hant").order("dex").range(from, from + 999);
      // Before shop14.sql the extra language columns do not exist yet → the four basic ones.
      if (error && /column/.test(error.message)) ({ data, error } = await supabase.from("pokemon_names").select("dex,en,de,fr,ja").order("dex").range(from, from + 999));
      if (error || !data) return mem; // table missing / offline → no aliases, normal search keeps working
      out.push(...(data as DexEntry[]));
      if (data.length < 1000) break;
    }
    if (!out.length) return null;
    mem = out;
    try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), list: out })); } catch { /* ignore */ }
    return out;
  })().finally(() => { loading = null; });
  return loading;
}

export function usePokedex() {
  const [list, setList] = useState<DexEntry[] | null>(mem);
  useEffect(() => {
    if (mem) return;
    let alive = true;
    loadPokedex().then((l) => alive && setList(l));
    return () => { alive = false; };
  }, []);
  return list;
}

/** Small edit distance (insert / delete / replace / swap of neighbours), capped – for typo tolerance. */
function close(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return false;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return false;
  }
  return d[a.length][b.length] <= max;
}

// Same search on the same Pokédex → same answer. Rechecking 2,000 cards asks the same names again and again;
// each fresh search walks ~1,000 Pokémon × 10 languages (and typo checks), which made the admin page lag.
const foldMemo = new Map<string, string>();
const foldTrim = (n: string) => { let f = foldMemo.get(n); if (f == null) { f = fold(n).trim(); foldMemo.set(n, f); } return f; };
const matchCache = new WeakMap<DexEntry[], Map<string, DexEntry[]>>();
/** Pokédex entries meant by a search, in any language ("Glurak", "Dracaufeu", "リザードン", "Lizardon" → Charizard). */
export function dexMatches(term: string, dex: DexEntry[] | null): DexEntry[] {
  if (!dex) return [];
  let cache = matchCache.get(dex);
  if (!cache) { cache = new Map(); matchCache.set(dex, cache); }
  const hit = cache.get(term);
  if (hit) return hit;
  const res = dexMatchesRaw(term, dex);
  if (cache.size > 5000) cache.clear();
  cache.set(term, res);
  return res;
}
function dexMatchesRaw(term: string, dex: DexEntry[] | null): DexEntry[] {
  const t = fold(term).trim();
  if (!dex || t.length < 2) return [];
  const nonLatin = /[^\u0000-\u024f\s]/.test(term);
  if (!nonLatin && t.length < 3) return [];
  const words = foldTrim;
  // 0. an exact name wins: "Mew" means Mew, not Mewtwo
  const exact = dex.filter((e) => namesOf(e).some((n) => words(n) === t));
  if (exact.length) return exact;
  // 1. name starts with the search / a word of the name starts with it
  let hits = dex.filter((e) => namesOf(e).some((n) => { const f = words(n); return f.startsWith(t) || (t.length >= 4 && ` ${f}`.includes(` ${t}`)); }));
  // 2. the search contains a whole Pokémon name ("glurak ex 199", "mega dracaufeu x")
  if (!hits.length) hits = dex.filter((e) => namesOf(e).some((n) => { const f = words(n); return f.length >= 3 && ` ${t} `.includes(` ${f} `); }));
  // 3. small typos ("Charizrd", "Glurack") – only for longer words, never for short ones
  if (!hits.length && !nonLatin && t.length >= 5) {
    const max = t.length >= 8 ? 2 : 1;
    hits = dex.filter((e) => namesOf(e).some((n) => close(words(n), t, max)));
  }
  return hits.slice(0, 25);
}

/**
 * All official names of the Pokémon meant by a search, e.g. "glurak" → [" charizard ", " dracaufeu ", " リザードン ", …].
 * Every language is recognised, whatever language the website is shown in, and the result covers cards of every
 * printing language (English, German, French, Japanese …) – a language filter is the only thing that narrows that.
 */
export function aliasesFor(term: string, _siteLang: string, dex: DexEntry[] | null): string[] {
  const out = new Set<string>();
  for (const e of dexMatches(term, dex)) for (const n of namesOf(e)) out.add(fold(n));
  // The typed word itself is already searched as plain text.
  out.delete(fold(term));
  return [...out];
}

/** Pokédex numbers meant by a search (for card searches that know a card's Pokédex number). */
export const dexIdsFor = (term: string, dex: DexEntry[] | null) => dexMatches(term, dex).map((e) => e.dex);

/**
 * Readable Latin name for a Japanese/Korean/Chinese card name: the Pokémon part becomes its English name,
 * the rest (ex, V, VMAX, GX…) stays: "リザードンex" → "Charizard ex". Trainer cards etc. without a Pokémon
 * name are returned unchanged (we do not invent names). The original stays in the database for searching.
 */
export function latinName(name: string | null | undefined, dex: DexEntry[] | null): string {
  const n = String(name ?? "");
  if (!dex || !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(n)) return n;
  let best: { e: DexEntry; local: string } | null = null;
  for (const e of dex) for (const local of [e.ja, e.ko, e.zh_hant, e.zh_hans]) {
    if (local && n.includes(local) && (!best || local.length > best.local.length)) best = { e, local };
  }
  if (!best) return n;
  const rest = n.replace(best.local, " ").replace(/\s+/g, " ").trim();
  const out = n.indexOf(best.local) === 0 ? `${best.e.en} ${rest}` : `${rest} ${best.e.en}`;
  return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(rest) ? n : out.trim().replace(/\s+/g, " ");
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/** The words of a search that are not part of a recognised Pokémon name ("glurak 199" → ["199"]). */
export function restWordsOf(term: string, dex: DexEntry[] | null) {
  let t = fold(term);
  for (const e of dexMatches(term, dex)) for (const n of namesOf(e)) {
    const f = fold(n);
    if (f.trim().length >= 3 && t.includes(f)) t = t.replace(f, " ");
  }
  const left = t.trim();
  return left && left !== fold(term).trim() ? left.split(/\s+/) : [];
}

/**
 * The one search matcher used by every shop and binder search. A product/card matches when
 *  – its text contains the search (case and accents ignored), or
 *  – it contains the name of the Pokémon meant by the search, in any language, as a whole word
 *    ("Glurak", "Dracaufeu", "リザードン" all find "Charizard ex", "Glurak VMAX", "Dracaufeu-GX" …; "Mew" never finds "Mewtwo"),
 *    plus any extra words of the search such as a card number or set ("glurak 199", "glurak 151").
 * The language of the search never restricts the printing language of the results.
 */
export function makeMatcher(term: string, _siteLang: string, dex: DexEntry[] | null) {
  const raw = term.trim().toLowerCase();
  const folded = fold(term).trim();
  const aliases = aliasesFor(term, _siteLang, dex);
  const rest = aliases.length ? restWordsOf(term, dex) : [];
  return (...texts: (string | null | undefined)[]) => {
    if (!raw) return true;
    const all = texts.filter(Boolean).map((x) => fold(x)).join(" ");
    for (const x of texts) {
      if (!x) continue;
      if (x.toLowerCase().includes(raw)) return true;
      if (folded && fold(x).includes(folded)) return true;
    }
    if (matchesSearch(texts, term)) return true;
    const hit = aliases.some((a) => (CJK.test(a) ? all.includes(a.trim()) : all.includes(a)));
    return hit && rest.every((w) => all.includes(` ${w}`));
  };
}

/** Search words to send to the database for a rough pre-selection (the matcher above makes the final decision). */
export function serverTerms(term: string, dex: DexEntry[] | null): string[] {
  const out = new Set<string>();
  for (const e of dexMatches(term, dex)) for (const n of [e.en, e.de, e.fr, e.ja]) if (n) out.add(n.replace(/[%,()]/g, " ").trim());
  return [...out].slice(0, 30);
}
