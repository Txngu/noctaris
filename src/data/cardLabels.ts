// Customer-facing names for card data (owner, 22 Dec 2026 – Single cards redesign).
// The database keeps its values ("DE", "SAR", "Common (C)", "NM" …); only what customers read is formatted here.
// One place for all pages: tiles, list table, filters, product page.
import type { Lang } from "../lib/i18n";
import { rarityTranslation } from "./terms";
import { langLabel } from "../components/db/games";
import { langKey } from "./langKey";

/**
 * Official rarity codes per game. Codes mean different things in different games (e.g. "SR"), so each game has
 * its own list – nothing is shared. Codes not listed are shown exactly as stored (nothing is guessed).
 * Pokémon: Japanese codes (AR, SAR, SR, UR, S, SSR, K, CHR, CSR, RRR …) and the English ones (IR, SIR, ACE).
 */
const RARITY_CODES: Record<string, Record<string, string>> = {
  pokemon: {
    C: "Common", U: "Uncommon", R: "Rare", RR: "Double Rare", RRR: "Triple Rare",
    AR: "Art Rare", SAR: "Special Art Rare", SR: "Super Rare", UR: "Ultra Rare", HR: "Hyper Rare",
    S: "Shiny Rare", SSR: "Shiny Super Rare", K: "Radiant Rare", CHR: "Character Rare", CSR: "Character Super Rare",
    IR: "Illustration Rare", SIR: "Special Illustration Rare", ACE: "ACE SPEC Rare", PR: "Promo", MA: "Mega Attack",
  },
  onepiece: { C: "Common", UC: "Uncommon", R: "Rare", SR: "Super Rare", SEC: "Secret Rare", L: "Leader", P: "Promo", SP: "Special Card", TR: "Treasure Rare" },
  magic: { C: "Common", U: "Uncommon", R: "Rare", M: "Mythic Rare", S: "Special" },
  yugioh: {
    C: "Common", R: "Rare", SR: "Super Rare", UR: "Ultra Rare", ScR: "Secret Rare", UtR: "Ultimate Rare", GR: "Ghost Rare",
    CR: "Collector's Rare", StR: "Starlight Rare", QCSR: "Quarter Century Secret Rare", PScR: "Prismatic Secret Rare",
  },
  riftbound: { C: "Common", U: "Uncommon", R: "Rare", E: "Epic" },
};
const NO_RARITY = new Set(["", "none", "-", "—", "n/a"]);
const KEEP_UPPER = /^(ACE|SPEC|V|VMAX|VSTAR|GX|EX|LV\.X|AA|SP)$/i;

/**
 * Comparable rarity key for one game: "Common", "Common (C)" and "C" all become "Common".
 * Used for filtering and grouping; null = no rarity.
 */
export function rarityKey(rarity: string | null | undefined, game: string | null | undefined): string | null {
  const raw = (rarity ?? "").trim();
  if (NO_RARITY.has(raw.toLowerCase())) return null;
  const both = /^(.+?)\s*\(([A-Za-z]{1,5})\)$/.exec(raw); // "Art Rare (AR)" → "Art Rare"
  const name = both ? both[1].trim() : raw;
  const codes = RARITY_CODES[game ?? ""] ?? {};
  const full = codes[name] ?? codes[name.toUpperCase()] ?? name;
  // Same spelling for the same rarity: "Double rare" (source) → "Double Rare"; codes and words like VMAX stay.
  return full.split(" ").map((w) => (KEEP_UPPER.test(w) ? w.toUpperCase() : /[A-Z]{2,}/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

/** Rarity as customers read it, in the website language when a translation is known. */
export function rarityName(rarity: string | null | undefined, game: string | null | undefined, lang: Lang): string | null {
  const key = rarityKey(rarity, game);
  if (!key) return null;
  return (game === "pokemon" ? rarityTranslation(key, lang) : null) ?? key;
}

/** Full language name in the website language ("DE" → "German" / "Deutsch" / "Allemand"). */
export function languageName(code: string | null | undefined, lang: Lang): string | null {
  const k = langKey(code);
  return k ? langLabel(k, lang) : null;
}

/** Variant worth showing to customers (the normal printing is not labelled). */
export function variantLabel(variant: string | null | undefined): string | null {
  const v = (variant ?? "").trim();
  if (!v || /^(normal|common|non[- ]?holo|standard)$/i.test(v)) return null;
  return v;
}

/** Colour of each condition grade (same fixed colours as the condition guide). */
export const CONDITION_DOT: Record<string, string> = {
  MT: "bg-[#15803d]", NM: "bg-ok", EX: "bg-[#4fa36a]", GD: "bg-[#c9a227]", LP: "bg-[#d97b2b]", PL: "bg-[#dc5f2b]", PO: "bg-sale",
};
