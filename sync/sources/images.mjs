// Second image sources for Pokémon cards that TCGdex delivers without an image.
// Runs after the card sync. Never touches images set by an admin, never overwrites an existing image.
//
//  EU (English printings): Pokémon TCG API data (github.com/PokemonTCG/pokemon-tcg-data, free, no key).
//     A card is only matched when set, number AND English name agree – same printing.
//  AS (ja, zh-tw, zh-cn, ko, id, th): the same set code and number in another Asian language on TCGdex
//     (e.g. a Thai SV2a card gets the Japanese SV2a image). Only if both sets list the same official
//     card count. The card page labels these images ("Bild der japanischen Ausgabe").
import { db, getJson, pool } from "../lib.mjs";

const TCGDEX = "https://api.tcgdex.net/v2";
const RAW = "https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master";
const AS_ORDER = ["ja", "zh-tw", "zh-cn", "ko", "id", "th"]; // preferred language for a borrowed image

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
/** "001" = "1", "H01" = "H1", "SWSH001" = "SWSH1". */
const nnum = (s) => {
  let v = String(s ?? "");
  try { v = decodeURIComponent(v); } catch { /* keep */ }
  return norm(v).replace(/(^|[a-z])0+(?=\d)/g, "$1");
};

async function missingCards() {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("tcg_cards")
      .select("id,number,name,set:tcg_sets!inner(id,region,lang,external_id,code,name,release_date,card_count_official,card_count_total)")
      .eq("game", "pokemon")
      .eq("image_admin", false)
      .is("image_small", null)
      .is("image_large", null)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

async function setImage(card, small, large, note) {
  // Guard again in the update: only if the card still has no image and no admin image.
  const { error } = await db
    .from("tcg_cards")
    .update({ image_small: small, image_large: large, image_note: note })
    .eq("id", card.id)
    .eq("image_admin", false)
    .is("image_small", null)
    .is("image_large", null);
  if (error) throw new Error(error.message);
}

// ─── EU: Pokémon TCG API data ─────────────────────────────────
async function fillEu(cards, log) {
  if (!cards.length) return 0;
  const sets = (await getJson(`${RAW}/sets/en.json`)) ?? [];
  if (!sets.length) { log("  Pokémon TCG API data not reachable – skipped"); return 0; }
  const cache = new Map();
  const cardsOf = async (id) => {
    if (!cache.has(id)) cache.set(id, (await getJson(`${RAW}/cards/en/${encodeURIComponent(id)}.json`)) ?? []);
    return cache.get(id);
  };
  const bySet = new Map();
  for (const c of cards) bySet.set(c.set.id, [...(bySet.get(c.set.id) ?? []), c]);
  let n = 0;
  for (const list of bySet.values()) {
    const s = list[0].set;
    const total = s.card_count_total;
    const cands = sets.filter(
      (p) =>
        p.id === s.external_id || p.id === s.external_id.replace(".", "pt") ||
        (s.code && p.ptcgoCode === s.code) ||
        norm(p.name) === norm(s.name) ||
        (s.release_date && String(p.releaseDate).replace(/\//g, "-") === s.release_date && p.total === total),
    );
    if (!cands.length) continue;
    const pool_ = (await Promise.all(cands.map((p) => cardsOf(p.id)))).flat();
    for (const c of list) {
      if (!nnum(c.number)) continue; // e.g. Unown "?" / "!" – no safe comparison
      const hit = pool_.filter((x) => nnum(x.number) === nnum(c.number) && norm(x.name) === norm(c.name));
      if (hit.length !== 1 || !hit[0].images?.small) continue; // ambiguous or no image → leave it
      await setImage(c, hit[0].images.small, hit[0].images.large ?? hit[0].images.small, "pokemontcg");
      n++;
    }
  }
  return n;
}

// ─── AS: same set + number in another Asian language ─────────
async function fillAs(cards, log) {
  if (!cards.length) return 0;
  const setCache = new Map();
  const tcgSet = async (lang, id) => {
    const k = `${lang}/${id}`;
    if (!setCache.has(k)) setCache.set(k, await getJson(`${TCGDEX}/${lang}/sets/${encodeURIComponent(id)}`).catch(() => null));
    return setCache.get(k);
  };
  const bySet = new Map();
  for (const c of cards) bySet.set(c.set.id, [...(bySet.get(c.set.id) ?? []), c]);
  let n = 0;
  await pool([...bySet.values()], 4, async (list) => {
    const s = list[0].set;
    const others = AS_ORDER.filter((l) => l !== s.lang);
    const found = [];
    for (const l of others) {
      const o = await tcgSet(l, s.external_id);
      if (!o?.cards?.length) continue;
      // Same set? Official card count must match (protects against different sets sharing a code).
      if (s.card_count_official != null && o.cardCount?.official != null && o.cardCount.official !== s.card_count_official) continue;
      found.push({ lang: l, cards: new Map(o.cards.filter((c) => c.image).map((c) => [nnum(c.localId), c.image])) });
    }
    for (const c of list) {
      if (!nnum(c.number)) continue;
      const src = found.find((f) => f.cards.has(nnum(c.number)));
      if (!src) continue;
      const base = src.cards.get(nnum(c.number));
      await setImage(c, `${base}/low.webp`, `${base}/high.webp`, `lang:${src.lang}`);
      n++;
    }
  });
  return n;
}

// ─── EU set logos/symbols that TCGdex lacks (trainer kits, promos …) ─────
async function fillSetLogos(log) {
  const { data: missing, error } = await db
    .from("tcg_sets")
    .select("id,external_id,code,name,release_date,card_count_total,logo_url,symbol_url")
    .eq("game", "pokemon").eq("region", "eu").eq("logo_admin", false)
    .or("logo_url.is.null,symbol_url.is.null");
  if (error) { log(`  set logos skipped: ${error.message}`); return 0; }
  if (!missing?.length) return 0;
  const sets = (await getJson(`${RAW}/sets/en.json`)) ?? [];
  let n = 0;
  for (const s of missing) {
    const cands = sets.filter(
      (p) =>
        p.id === s.external_id || p.id === s.external_id.replace(".", "pt") ||
        (s.code && p.ptcgoCode === s.code && norm(p.name) === norm(s.name)) ||
        norm(p.name) === norm(s.name),
    );
    if (cands.length !== 1) continue; // only an unambiguous match
    const img = cands[0].images ?? {};
    const patch = {};
    if (!s.logo_url && img.logo) patch.logo_url = img.logo;
    if (!s.symbol_url && img.symbol) patch.symbol_url = img.symbol;
    if (!Object.keys(patch).length) continue;
    const { error: e2 } = await db.from("tcg_sets").update({ ...patch, logo_note: "pokemontcg" }).eq("id", s.id).eq("logo_admin", false);
    if (!e2) n++;
  }
  return n;
}

export async function sync(log) {
  const cards = await missingCards();
  const eu = cards.filter((c) => c.set.region === "eu");
  const as = cards.filter((c) => c.set.region === "as");
  log(`${cards.length} Pokémon cards without image (${eu.length} EU, ${as.length} AS)`);
  const a = await fillEu(eu, log);
  log(`  EU: ${a} filled from the Pokémon TCG API data`);
  const b = await fillAs(as, log);
  log(`  AS: ${b} filled from the same card in another Asian language`);
  const c = await fillSetLogos(log);
  log(`  EU set logos/symbols filled: ${c}`);
  return { sets: null, cards: a + b, prices: 0, still_missing: cards.length - a - b };
}
