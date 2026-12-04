// Official Pokémon species names in many languages, from PokéAPI's open data
// (free, no key; one CSV file on GitHub). Used to show Asian Pokémon cards with the
// species name in the website language. Only exact matches are translated – anything
// else (trainers, items, "Lillie's …", regional forms) stays untranslated.
import { getText } from "./lib.mjs";

const CSV = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv";

// PokéAPI local_language_id → language
const LANG_IDS = { 1: "ja", 3: "ko", 4: "zh-tw", 5: "fr", 6: "de", 9: "en", 11: "ja", 12: "zh-cn" };
// Card language (TCGdex) → which PokéAPI names the printed card uses. Indonesian cards use English names.
const CARD_LANG_SOURCE = { ja: "ja", ko: "ko", "zh-tw": "zh-tw", "zh-cn": "zh-cn", id: "en" };
const TARGETS = ["en", "de", "fr"];

// What may follow the species name on the card: Latin letters, digits and symbols only
// (ex, V, VMAX, VSTAR, GX, EX, BREAK, LV.X, ◇, δ, ☆ …).
const SUFFIX_OK = /^[\sA-Za-z0-9.\-&'★☆◇δ]*$/;

let cache;

export async function loadSpecies() {
  if (cache !== undefined) return cache;
  const text = await getText(CSV);
  if (!text) return (cache = null); // unavailable → no translations this run, never guesses
  const byId = new Map();
  const byLocal = new Map(); // "ja" → Map(name → id)
  for (const line of text.split("\n").slice(1)) {
    const [id, langId, name] = line.split(",");
    const l = LANG_IDS[langId];
    if (!l || !name) continue;
    const n = name.normalize("NFKC").trim();
    if (!byId.has(id)) byId.set(id, {});
    byId.get(id)[l] = n;
    if (!byLocal.has(l)) byLocal.set(l, new Map());
    if (!byLocal.get(l).has(n)) byLocal.get(l).set(n, id);
  }
  return (cache = { byId, byLocal });
}

/**
 * Translated names {en, de, fr} for an Asian Pokémon card, or null.
 * @param species result of loadSpecies()
 * @param cardLang TCGdex language of the card (ja, ko, zh-tw, zh-cn, id, th)
 */
export function translateCardName(species, cardLang, name, category, dexIds) {
  if (!species || !name) return null;
  if (category && category !== "Pokemon") return null;
  const src = CARD_LANG_SOURCE[cardLang];
  if (!src) return null; // Thai: PokéAPI has no Thai names
  const local = species.byLocal.get(src);
  if (!local) return null;
  const n = name.normalize("NFKC").trim();

  let id = null;
  let base = null;
  const dex = Array.isArray(dexIds) && dexIds.length === 1 ? String(dexIds[0]) : null;
  if (dex) {
    const own = species.byId.get(dex)?.[src];
    if (own && n.startsWith(own)) { id = dex; base = own; }
    else return null; // card name doesn't match its own species → don't guess
  } else {
    for (const [candidate, cid] of local) {
      if (n.startsWith(candidate) && (!base || candidate.length > base.length)) { id = cid; base = candidate; }
    }
  }
  if (!id) return null;
  const suffix = n.slice(base.length).trim();
  if (!SUFFIX_OK.test(suffix)) return null;

  const names = species.byId.get(id);
  const out = {};
  for (const l of TARGETS) {
    if (!names?.[l]) return null;
    out[l] = suffix ? `${names[l]} ${suffix}` : names[l];
  }
  return out;
}
