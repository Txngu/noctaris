// Second image sources for Pokémon cards that TCGdex delivers without an image.
// Runs after the card sync. Never touches images set by an admin, never overwrites an existing image.
//
//  EU (English printings): Pokémon TCG API data (github.com/PokemonTCG/pokemon-tcg-data, free, no key).
//     A card is only matched when set, number AND English name agree – same printing.
//  AS (ja, zh-tw, zh-cn, ko, id, th): the same set code and number in another Asian language on TCGdex
//     (e.g. a Thai SV2a card gets the Japanese SV2a image). Only if both sets list the same official
//     card count. The card page labels these images ("Bild der japanischen Ausgabe").
//  CardCorpus (cardcorpus.com, CC BY 4.0, free, no key): the same printing in its own language – fills
//     cards still without image, replaces borrowed "other language" images, and fills missing set logos
//     and symbols (EU and Asian sets). Credit "CardCorpus" is shown in the site footer (licence requirement).
import { db, getJson, pool } from "../lib.mjs";

const TCGDEX = "https://api.tcgdex.net/v2";
const RAW = "https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master";
const AS_ORDER = ["ja", "zh-tw", "zh-cn", "ko", "id", "th"]; // preferred language for a borrowed image
export const CC = "https://pokemon.cardcorpus.com/v1";
const CC_IMG = (id, w) => `https://img.cardcorpus.com/s1/${w}/${id}.avif`;
/** Our set language → CardCorpus catalog. */
const CC_CATALOG = { en: "english", ja: "japanese", "zh-tw": "zh-hant", "zh-cn": "zh-hans", ko: "korean", th: "thai", id: "indonesian" };

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
/** "001" = "1", "H01" = "H1", "SWSH001" = "SWSH1". */
export const nnum = (s) => {
  let v = String(s ?? "");
  try { v = decodeURIComponent(v); } catch { /* keep */ }
  return norm(v).replace(/(^|[a-z])0+(?=\d)/g, "$1");
};

async function missingCards() {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("tcg_cards")
      .select("id,number,name,set:tcg_sets!inner(id,region,lang,external_id,code,name,name_noctaris,release_date,card_count_official,card_count_total)")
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

/** Replace a borrowed image (other language) with the card's own picture – never an admin image. */
async function upgradeImage(card, small, large, note) {
  const { error } = await db
    .from("tcg_cards")
    .update({ image_small: small, image_large: large, image_note: note })
    .eq("id", card.id)
    .eq("image_admin", false)
    .like("image_note", "lang:%");
  if (error) throw new Error(error.message);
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

// ─── CardCorpus: own-language images, set logos and symbols ─────────
const ccCatalogs = new Map();
async function ccSets(catalog) {
  if (!ccCatalogs.has(catalog)) ccCatalogs.set(catalog, (await getJson(`${CC}/sets/${catalog}.json`).catch(() => null))?.sets ?? []);
  return ccCatalogs.get(catalog);
}
/** Like norm, but keeps Japanese/Korean/Chinese/Thai letters (norm would turn those names into ""). */
export const unorm = (s) => String(s ?? "").toLowerCase().normalize("NFKC").replace(/&/g, "and").replace(/[^\p{L}\p{N}]/gu, "");
const days = (a, b) => (a && b ? Math.abs(new Date(a) - new Date(b)) / 864e5 : null);
/** Our set → the one CardCorpus set of the same printing (by set code, then name; count/date decide ties). Null if unsure. */
export async function ccMatch(s) {
  const catalog = CC_CATALOG[s.region === "eu" ? "en" : s.lang];
  if (!catalog) return null;
  const list = await ccSets(catalog);
  const codes = new Set([s.code, s.external_id].filter(Boolean).map(norm));
  const sameCount = (x) => (s.card_count_official != null && x.printedTotal === s.card_count_official) || (s.card_count_total != null && x.cardCount === s.card_count_total);
  const near = (x) => { const d = days(x.released?.date, s.release_date); return d == null || d <= 45; };
  const sameDay = (x) => { const d = days(x.released?.date, s.release_date); return d != null && d <= 3; };
  const names = new Set([s.name, s.name_noctaris].map(unorm).filter(Boolean));
  const sameName = (x) => names.has(unorm(x.name)) || names.has(unorm(x.englishName));
  const pick = (cands) => {
    for (const f of [sameName, sameCount, sameDay]) {
      if (cands.length <= 1) break;
      const a = cands.filter(f);
      if (a.length) cands = a;
    }
    if (cands.length !== 1) return null; // still ambiguous → leave it
    const m = cands[0];
    // A code match with another name (e.g. a starter deck sharing a code) must also agree on card count or date.
    return sameName(m) || sameCount(m) || sameDay(m) ? m : null;
  };
  const byCode = list.filter((x) => [x.code, String(x.printedCode ?? "").split(" ")[0]].filter(Boolean).some((c) => codes.has(norm(c))) && near(x));
  if (byCode.length) return pick(byCode);
  return pick(list.filter((x) => sameName(x) && near(x)));
}

async function fillCardCorpus(cards, log) {
  if (!cards.length) return 0;
  const bySet = new Map();
  for (const c of cards) bySet.set(c.set.id, [...(bySet.get(c.set.id) ?? []), c]);
  let n = 0;
  let sets = 0;
  await pool([...bySet.values()], 3, async (list) => {
    const s = list[0].set;
    const m = await ccMatch(s).catch(() => null);
    if (!m) return;
    const file = await getJson(`${CC}/sets/${m.id}.json`).catch(() => null);
    if (!file?.cards?.length) return;
    sets++;
    const byNum = new Map();
    for (const x of file.cards) {
      const k = nnum(x.number?.short ?? x.id);
      byNum.set(k, byNum.has(k) ? null : x); // two cards with one number → ambiguous
    }
    for (const c of list) {
      if (!nnum(c.number)) continue;
      const x = byNum.get(nnum(c.number));
      const img = x?.picture?.front?.image;
      if (!img) continue;
      // The card name must agree too (same safety rule as the other EU source).
      if (unorm(c.name) && unorm(x.name) && ![x.name, x.englishName].some((v) => unorm(v) === unorm(c.name))) continue;
      if (c.upgrade) await upgradeImage(c, CC_IMG(img, 480), CC_IMG(img, 960), "cardcorpus");
      else await setImage(c, CC_IMG(img, 480), CC_IMG(img, 960), "cardcorpus");
      n++;
    }
  });
  log(`  CardCorpus: ${sets} sets matched`);
  return n;
}

/** Cards that only have an image borrowed from another language – CardCorpus may have their own. */
async function borrowedCards() {
  // Page by id (not by offset) in small steps – a deep offset over all cards hit the statement timeout.
  const out = [];
  let last = null;
  for (;;) {
    let q = db
      .from("tcg_cards")
      .select("id,number,name,set:tcg_sets!inner(id,region,lang,external_id,code,name,name_noctaris,release_date,card_count_official,card_count_total)")
      .eq("game", "pokemon").eq("image_admin", false).like("image_note", "lang:%")
      .order("id").limit(500);
    if (last != null) q = q.gt("id", last);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    out.push(...data.map((c) => ({ ...c, upgrade: true })));
    if (data.length < 500) break;
    last = data[data.length - 1].id;
  }
  return out;
}

async function fillSetLogosCardCorpus(log) {
  const { data: missing, error } = await db
    .from("tcg_sets")
    .select("id,region,lang,external_id,code,name,name_noctaris,release_date,card_count_official,card_count_total,logo_url,symbol_url")
    .eq("game", "pokemon").eq("logo_admin", false)
    .or("logo_url.is.null,symbol_url.is.null");
  if (error) { log(`  CardCorpus set logos skipped: ${error.message}`); return 0; }
  let n = 0;
  for (const s of missing ?? []) {
    const m = await ccMatch(s).catch(() => null);
    if (!m) continue;
    const patch = {};
    if (!s.logo_url && m.logo) patch.logo_url = CC_IMG(m.logo, 480);
    if (!s.symbol_url && m.symbol) patch.symbol_url = CC_IMG(m.symbol, 240);
    if (!Object.keys(patch).length) continue;
    const { error: e2 } = await db.from("tcg_sets").update({ ...patch, logo_note: "cardcorpus" }).eq("id", s.id).eq("logo_admin", false);
    if (!e2) n++;
  }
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
  // Each step on its own: one failing step (e.g. a timeout) must not stop the others.
  const step = async (name, fn) => {
    try { return await fn(); } catch (e) { log(`  ${name} skipped: ${e.message}`); return 0; }
  };
  // Set logos/symbols first – quick, and what the Card Sets page shows.
  const d = await step("CardCorpus set logos", () => fillSetLogosCardCorpus(log));
  log(`  Set logos/symbols filled (CardCorpus): ${d}`);
  const a = await step("EU images", () => fillEu(eu, log));
  log(`  EU: ${a} filled from the Pokémon TCG API data`);
  // Own-language picture from CardCorpus for what is still missing, then for borrowed images.
  const still = await step("missing list", () => missingCards()) || [];
  const cc = await step("CardCorpus images", () => fillCardCorpus(still, log));
  log(`  CardCorpus: ${cc} cards filled with their own picture`);
  const up = await step("CardCorpus borrowed images", async () => fillCardCorpus(await borrowedCards(), log));
  log(`  CardCorpus: ${up} borrowed (other-language) images replaced by the card's own`);
  const b = await step("AS images", async () => fillAs((await missingCards()).filter((c) => c.set.region === "as"), log));
  log(`  AS: ${b} filled from the same card in another Asian language`);
  const c = await step("EU set logos", () => fillSetLogos(log));
  log(`  EU set logos/symbols filled (Pokémon TCG API data): ${c}`);
  const left = await missingCards().catch(() => null);
  log(`  Still without image: ${left ? left.length : "?"}`);
  return { sets: d + c, cards: a + cc + up + b, prices: 0, still_missing: left ? left.length : null };
}
