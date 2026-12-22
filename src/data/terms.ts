import type { Lang } from "../lib/i18n";

/**
 * Pokémon TCG labels in German and French, exactly as TCGdex returns them for the
 * same card in its German / French data (checked card by card, 5 Dec 2026).
 * Labels not in this list are shown as delivered by the source – nothing is guessed.
 */
const RARITY: Record<string, [de: string, fr: string]> = {
  "ACE SPEC Rare": ["ASS-KLASSE", "HIGH-TECH rare"],
  "Amazing Rare": ["Atemberaubend", "Magnifique"],
  "Black White Rare": ["Schwarz-Weiß Selten", "Rare Noir Blanc"],
  Common: ["Häufig", "Commune"],
  Crown: ["Couronne", "Couronne"],
  "Double rare": ["Doppelselten", "Double rare"],
  "Full Art Trainer": ["Vollkunsttrainer", "Dresseur Full Art"],
  "Holo Rare": ["Holografisch Selten", "Holo Rare"],
  "Holo Rare V": ["Holografisch Selten V", "Holo Rare V"],
  "Holo Rare VMAX": ["Holografisch Selten VMAX", "Holo Rare VMAX"],
  "Holo Rare VSTAR": ["Holografisch Selten VSTAR", "Holo Rare VSTAR"],
  "Hyper rare": ["Hyperselten", "Hyper rare"],
  "Illustration rare": ["Selten, Illustration", "Illustration rare"],
  LEGEND: ["LEGENDE", "LÉGENDE"],
  "Mega Hyper Rare": ["Mega Hyper Selten", "Méga Hyper Rare"],
  None: ["Keine", "Sans Rareté"],
  Promo: ["Promo", "Promo"],
  "Radiant Rare": ["Selten, Strahlend", "Radieux Rare"],
  Rare: ["Selten", "Rare"],
  "Rare Holo": ["Selten, Holografisch", "Rare Holo"],
  "Rare Holo LV.X": ["Selten, Holografisch LV.X", "Rare Holo LV.X"],
  "Rare PRIME": ["selten, Primus", "Rare Prime"],
  "Secret Rare": ["Versteckt Selten", "Magnifique rare"],
  "Shiny Ultra Rare": ["ultraselten, Schillernd", "Chromatique ultra rare"],
  "Special illustration rare": ["Selten, besondere Illustration", "Illustration spéciale rare"],
  "Ultra Rare": ["Ultra Selten", "Ultra Rare"],
  Uncommon: ["Ungewöhnlich", "Peu Commune"],
};
const CATEGORY: Record<string, [string, string]> = {
  Pokemon: ["Pokémon", "Pokémon"],
  Trainer: ["Trainer", "Dresseur"],
  Energy: ["Energie", "Énergie"],
};
const TYPE: Record<string, [string | null, string | null]> = {
  Grass: ["Pflanze", "Plante"], Fire: ["Feuer", "Feu"], Water: ["Wasser", "Eau"], Lightning: ["Elektro", "Électrique"],
  Psychic: ["Psycho", "Psy"], Fighting: ["Kampf", "Combat"], Darkness: ["Unlicht", "Obscurité"], Metal: ["Metall", "Métal"],
  Fairy: [null, "Fée"], Dragon: ["Drache", "Dragon"], Colorless: ["Farblos", "Incolore"],
};
const STAGE: Record<string, [string, string]> = {
  Basic: ["Basis", "Base"], Stage1: ["Rang 1", "Niveau 1"], Stage2: ["Rang 2", "Niveau 2"], BREAK: ["TURBO", "TURBO"],
  MEGA: ["MEGA", "MÉGA"], VMAX: ["VMAX", "VMAX"], VSTAR: ["VSTAR", "VSTAR"], "V-UNION": ["V-UNION", "V-UNION"],
};
const TABLES = { rarity: RARITY, category: CATEGORY, type: TYPE, stage: STAGE } as const;

/** Pokémon label in the website language (English labels stay as delivered). */
export function term(kind: keyof typeof TABLES, value: string | null | undefined, lang: Lang, game = "pokemon"): string | null {
  if (!value) return null;
  if (game !== "pokemon" || lang === "en") return value === "Pokemon" ? "Pokémon" : value;
  const row = (TABLES[kind] as Record<string, readonly (string | null)[]>)[value];
  const v = row?.[lang === "de" ? 0 : 1];
  return v ?? (value === "Pokemon" ? "Pokémon" : value);
}

/** German / French name of a Pokémon rarity given in English (any letter case), or null when not in the list. */
export function rarityTranslation(english: string, lang: Lang): string | null {
  if (lang === "en") return null;
  const key = Object.keys(RARITY).find((k) => k.toLowerCase() === english.toLowerCase());
  return key ? RARITY[key][lang === "de" ? 0 : 1] : null;
}
