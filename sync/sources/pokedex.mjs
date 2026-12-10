// Official Pokémon names per Pokédex number in EN / DE / FR / JA – for searching in the website language
// ("Glurak" or "Dracaufeu" finds Charizard cards). English stays the master name in our data.
// Source: PokéAPI data (github.com/PokeAPI/pokeapi, CSV files, free, no key) – one small download per run.
import { db } from "../lib.mjs";

const CSV = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv";
// PokéAPI language ids → our columns (11 = ja with kanji/kana, 1 = ja-Hrkt kana only as fallback).
// 9 en, 6 de, 5 fr, 8 it, 7 es, 11 ja (kanji/kana), 1 ja-Hrkt (kana), 2 ja-roma (romaji), 3 ko, 12 zh-hans, 4 zh-hant
const LANG = { 9: "en", 6: "de", 5: "fr", 8: "it", 7: "es", 11: "ja", 1: "ja_kana", 2: "ja_roma", 3: "ko", 12: "zh_hans", 4: "zh_hant" };

/** Small CSV reader (handles quoted fields with commas). */
function parse(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const out = [];
    let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    rows.push(out);
  }
  return rows;
}

export async function sync(log) {
  const res = await fetch(CSV, { headers: { "User-Agent": "NoctarisCardSync/1.0" } });
  if (!res.ok) throw new Error(`PokéAPI data not reachable (${res.status}) – existing names are kept`);
  const rows = parse(await res.text()).slice(1);
  const byDex = new Map();
  for (const [id, lang, name] of rows) {
    const col = LANG[Number(lang)];
    const dex = Number(id);
    if (!col || !dex || !name) continue;
    const r = byDex.get(dex) ?? { dex };
    r[col] = name.trim();
    byDex.set(dex, r);
  }
  const list = [...byDex.values()]
    .filter((r) => r.en)
    .map((r) => ({
      dex: r.dex, en: r.en, de: r.de ?? null, fr: r.fr ?? null, it: r.it ?? null, es: r.es ?? null,
      ja: r.ja ?? r.ja_kana ?? null, ja_roma: r.ja_roma ?? null, ko: r.ko ?? null, zh_hans: r.zh_hans ?? null, zh_hant: r.zh_hant ?? null,
      updated_at: new Date().toISOString(),
    }));
  // Safety: a broken download must not wipe good data.
  if (list.length < 900) throw new Error(`only ${list.length} Pokémon in the download – nothing changed`);
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await db.from("pokemon_names").upsert(list.slice(i, i + 500), { onConflict: "dex" });
    if (error) throw new Error(error.message);
  }
  log(`${list.length} Pokémon names (EN/DE/FR/IT/ES/JA/KO/ZH + romaji) stored`);
  return { sets: 0, cards: list.length, prices: 0 };
}
