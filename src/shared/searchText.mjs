// One search rule for the whole website (shop, binder, admin).
// The SQL function search_fold() in supabase/shop35.sql does exactly the same – tests/searchText.test.mjs checks both.
//
//  "Scarlet & Violet"  → "scarlet and violet"
//  "Team Rocket’s"     → "team rockets"
//  "  Pokémon   Café " → "pokemon cafe"
//  "Sandshrew"         → "sandshrew"   (only a standalone "&" changes, never letters inside words)
//
// Letters of other scripts (Japanese, Chinese, Korean …) are kept as they are.

const FROM = "àáâãäåāăąèéêëēėęěìíîïīįòóôõöøōőùúûüūůűųýÿçćčñńšśžźżđ";
const TO = "aaaaaaaaaeeeeeeeeiiiiiioooooooouuuuuuuuyycccnnsszzzd";
const MAP = new Map([...FROM].map((c, i) => [c, TO[i]]));
// Apostrophes vanish ("rocket's" = "rockets"); these become a space.
const APOS = /['’‘`´]/g;
const PUNCT = /[-_.,:;!?/\\()[\]{}"“”„+*#~|<>=@^$%]/g;

/** Normalised text for comparing search queries with names. */
export function foldSearch(v) {
  if (v == null) return "";
  let s = String(v).toLowerCase();
  s = [...s].map((c) => MAP.get(c) ?? c).join("");
  s = s.replace(/ß/g, "ss").replace(/œ/g, "oe").replace(/æ/g, "ae");
  s = s.replace(APOS, "").replace(/&/g, " and ").replace(PUNCT, " ");
  return s.replace(/\s+/g, " ").trim();
}

/** True when the query is part of any of the texts (after folding both). An empty query matches everything. */
export function matchesSearch(texts, query) {
  const q = foldSearch(query);
  if (!q) return true;
  const list = Array.isArray(texts) ? texts : [texts];
  return list.some((t) => t != null && foldSearch(t).includes(q));
}

/**
 * Patterns for plain database columns that have no folded copy (ILIKE, % already around).
 * Covers "&" ⇄ "and" and apostrophe differences; characters PostgREST filters cannot take are removed.
 */
export function ilikeVariants(query) {
  const base = String(query ?? "").replace(/[%,()*]/g, " ").replace(/\s+/g, " ").trim();
  if (!base) return [];
  const out = new Set([base]);
  const amp = base.replace(/\s*&\s*/g, " & ");
  out.add(amp.replace(/ & /g, " and "));
  out.add(base.replace(/\band\b/gi, "&"));
  for (const v of [...out]) if (/['’‘`´]/.test(v)) out.add(v.replace(/['’‘`´]/g, "_"));
  return [...out].filter(Boolean);
}

/** PostgREST `or` filter: every column × every variant. */
export function ilikeOr(columns, query) {
  const vs = ilikeVariants(query);
  return columns.flatMap((c) => vs.map((v) => `${c}.ilike.%${v}%`)).join(",");
}
