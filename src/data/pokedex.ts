import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

/**
 * Official Pokémon names per Pokédex number (EN master + DE / FR / JA), from our table pokemon_names
 * (filled weekly from PokéAPI data). Loaded once, kept in the browser for a week – typing never asks a server.
 * If the table cannot be loaded, search simply works as before (English / exact text only).
 */
export type DexEntry = { dex: number; en: string; de: string | null; fr: string | null; ja: string | null };

const KEY = "noc-pokedex-v1";
const TTL = 7 * 24 * 3600 * 1000;
let mem: DexEntry[] | null = null;
let loading: Promise<DexEntry[] | null> | null = null;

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
      const { data, error } = await supabase.from("pokemon_names").select("dex,en,de,fr,ja").order("dex").range(from, from + 999);
      if (error) return mem; // table missing / offline → no aliases, normal search keeps working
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

/**
 * All official names of the Pokémon meant by a search, e.g. ("glurak", "de") → [" charizard ", " dracaufeu ", " リザードン "]
 * and ("charizard", "de") → [" glurak ", " dracaufeu ", " リザードン "].
 * Recognised: the English (master) name, the name in the website language and the Japanese name.
 * So on the German site "Charizard" also finds products named "Glurak", and "Glurak" finds "Charizard".
 */
export function aliasesFor(term: string, siteLang: string, dex: DexEntry[] | null): string[] {
  const t = fold(term).trim();
  if (!dex || t.length < 3) return [];
  const col = siteLang === "de" ? "de" : siteLang === "fr" ? "fr" : null;
  const out = new Set<string>();
  let hits = 0;
  for (const e of dex) {
    const names = [e.en, col ? e[col] : null, e.ja].filter(Boolean) as string[];
    if (!names.some((n) => fold(n).trim().startsWith(t) || (t.length >= 4 && fold(n).includes(` ${t}`)))) continue;
    for (const n of [e.en, e.de, e.fr, e.ja]) if (n) out.add(fold(n));
    if (++hits >= 25) break;
  }
  // The typed word itself is already searched as plain text.
  out.delete(fold(t));
  return [...out];
}

/**
 * Text matcher for product/card search: the plain text match OR the English Pokémon name behind a German/French name.
 * Card forms keep working because the English name is searched as a whole word: "Glurak" finds "Charizard ex",
 * "Mega Charizard X ex" and "Charizard VMAX", but "Mew" never finds "Mewtwo".
 */
export function makeMatcher(term: string, siteLang: string, dex: DexEntry[] | null) {
  const raw = term.trim().toLowerCase();
  const folded = fold(term).trim();
  const aliases = aliasesFor(term, siteLang, dex);
  return (...texts: (string | null | undefined)[]) => {
    if (!raw) return true;
    for (const x of texts) {
      if (!x) continue;
      const lx = x.toLowerCase();
      if (lx.includes(raw)) return true;
      const fx = fold(x);
      if (folded && fx.includes(folded)) return true;
      if (aliases.some((a) => fx.includes(a))) return true;
    }
    return false;
  };
}
