// CardCorpus (cardcorpus.com, data CC BY 4.0, free, no key, static JSON files – no request limit to respect beyond
// being polite). Shared by the admin page (button "Load missing cards") and the weekly sync – same rules everywhere.
//
// How it fits in: CardCorpus never talks to PokéWallet or TCGdex. It only talks to OUR card database:
//   set:  their set ↔ our set by printed set code (+ language), stored in set_xref
//   card: their card ↔ our card by the one number rule (cardNumber.mjs), stored in card_xref
//   check: their Pokédex number(s) ↔ ours; different Pokémon → nothing is changed, "Sources disagree" for the admin
import { numberKey } from "./cardNumber.mjs";

export const CC_API = "https://pokemon.cardcorpus.com/v1";
export const ccImage = (id, w) => (id ? `https://img.cardcorpus.com/s1/${w}/${id}.avif` : null);
/** our language → CardCorpus catalogue (each one is its own physical release; translations are not separate sets) */
export const CATALOG = { ja: "japanese", "zh-cn": "zh-hans", "zh-tw": "zh-hant", ko: "korean", th: "thai", id: "indonesian", en: "english" };
export const LANG_OF = Object.fromEntries(Object.entries(CATALOG).map(([l, c]) => [c, l]));
export const REGION_OF = (lang) => (lang === "en" ? "eu" : "as");
const norm = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const fold = (v) => String(v ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9぀-ヿ一-鿿가-힯]+/g, " ").trim();
/** Pokémon TCG Pocket is never imported. */
/** Product language codes (Excel) that belong to one of our card languages. */
const PRODUCT_LANGS = { ja: ["jp", "ja"], "zh-cn": ["zh", "ch", "cn", "sc", "zh-cn", "zh-hans"], "zh-tw": ["zh", "ch", "tw", "tc", "zh-tw", "zh-hant"], ko: ["ko", "kr"], th: ["th"], id: ["id", "in"], en: ["en", "de", "fr", "it", "es", "pt", "nl", "pl"] };
export const productFits = (lang, productLang) => (PRODUCT_LANGS[lang] ?? [lang]).includes(String(productLang ?? "").toLowerCase());
export const isPocket = (s) => /pocket/i.test(`${s.name ?? ""} ${s.englishName ?? ""} ${s.type ?? ""}`);

const listCache = new Map();
// short pause between database batches so the shop stays fast for customers while the admin imports
const breathe = (ms = 150) => new Promise((r) => setTimeout(r, ms));
/** All sets of one CardCorpus catalogue (one request, cached). */
export async function ccSets(catalog, getJson) {
  if (!listCache.has(catalog)) listCache.set(catalog, getJson(`${CC_API}/sets/${catalog}.json`).then((d) => d?.sets ?? []));
  return listCache.get(catalog);
}

/** Their set for our set: same language, same printed code; else same English name + same release date. */
export function matchSet(our, list) {
  // exact code first ("M-P" is Mega Evolution Promos, "MP" is Miscellaneous Promos – never mix them up)
  // "CEL:CC" (Classic Collection) → also its main set "CEL"; printed codes like "SVP EN" → "SVP"
  const ours = [our.external_id, our.code].filter(Boolean).map((c) => String(c).trim().toLowerCase());
  const exact = new Set([...ours, ...ours.filter((c) => c.includes(":")).map((c) => c.split(":")[0])]);
  const theirCodes = (s) => [s.code, s.printedCode, s.printedCode?.replace(/\s+(en|de|fr|it|es|pt|nl|pl)$/i, "")].filter(Boolean).map((c) => String(c).trim().toLowerCase());
  const ex = list.filter((s) => !isPocket(s) && theirCodes(s).some((c) => exact.has(c)));
  if (ex.length) return ex.length > 1 && our.release_date ? ex.find((s) => s.released?.date === our.release_date) ?? ex[0] : ex[0];
  const codes = new Set([norm(our.external_id), norm(our.code)].filter(Boolean));
  let hit = list.filter((s) => !isPocket(s) && [s.code, s.printedCode].some((c) => c && codes.has(norm(c))));
  if (hit.length > 1) hit = []; // ambiguous without the exact code → not by code
  if (hit.length > 1 && our.release_date) hit = hit.filter((s) => s.released?.date === our.release_date).concat(hit).slice(0, 1);
  if (hit.length) return hit[0];
  const names = [our.name, our.name_noctaris, our.names?.en].filter(Boolean).map(fold);
  return list.find((s) => !isPocket(s) && our.release_date && s.released?.date === our.release_date && names.includes(fold(s.englishName ?? s.name))) ?? null;
}

/** One CardCorpus card → a row for catalog_add_cards (pictures only if you allowed them). */
export function cardRow(set, c, useImages) {
  const img = c.picture?.front?.image ?? null;
  const number = c.number?.short;
  const lang = LANG_OF[set.catalog] ?? set.language;
  return {
    external_id: `${set.id}/${c.id}`,
    number,
    number_sort: Number((String(number).match(/\d+/) ?? ["0"])[0]) || null,
    name: c.name ?? c.englishName,
    names: { en: c.englishName ?? c.name, ...(lang && lang !== "en" ? { [lang]: c.name } : {}) },
    rarity: c.rarity ?? null,
    category: c.cardType ?? null,
    image_small: useImages ? ccImage(img, 480) : null,
    image_large: useImages ? ccImage(img, 960) : null,
    details: { dex_id: (c.species ?? []).map((s) => s.id).filter(Boolean), printed_number: c.number?.printed ?? null, cardcorpus_picture: img },
  };
}

/**
 * Fill one of our sets with the cards CardCorpus has and we don't (e.g. Shiny Star V #191–330).
 * Never replaces a card, never adds a second card with the same number. Different Pokémon on the same number → conflict.
 * @returns {{ ccSet: any, added: number, missing: number, conflicts: number, note: string }}
 */
export async function fillSet({ db, set, getJson, useImages }) {
  const catalog = CATALOG[set.lang];
  if (set.game !== "pokemon" || !catalog) return { ccSet: null, added: 0, missing: 0, conflicts: 0, note: "CardCorpus has no catalogue for this language" };
  const list = await ccSets(catalog, getJson);
  const { data: fixed } = await db.from("set_xref").select("external_id").eq("provider", "cardcorpus").eq("set_id", set.id);
  // several links for one set → the one whose code is exactly ours
  const linked = (fixed ?? []).map((x) => list.find((s) => s.id === x.external_id)).filter(Boolean);
  const meta = linked.length === 1 ? linked[0] : linked.length > 1 ? matchSet(set, linked) : matchSet(set, list);
  if (!meta) return { ccSet: null, added: 0, missing: 0, conflicts: 0, note: `CardCorpus has no ${catalog} set with code ${set.external_id}` };
  const full = await getJson(`${CC_API}/sets/${meta.id}.json`);
  // only cards with a printed collector number (cards without one cannot be matched safely)
  const theirs = (full?.cards ?? []).filter((c) => numberKey(c.number?.short));
  const ours = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("tcg_cards").select("id,number,name,names,details").eq("set_id", set.id).range(from, from + 999);
    if (error) throw new Error(error.message);
    ours.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  const byKey = new Map(ours.map((c) => [numberKey(c.number), c]));
  const missing = [], conflicts = [];
  for (const c of theirs) {
    const mine = byKey.get(numberKey(c.number?.short));
    if (!mine) { missing.push(c); continue; }
    const a = new Set((mine.details?.dex_id ?? []).map(Number)), b = (c.species ?? []).map((s) => Number(s.id));
    if (a.size && b.length && !b.some((x) => a.has(x)))
      conflicts.push({ provider: "cardcorpus", set_id: set.id, number_key: numberKey(mine.number), card_id: mine.id, our_name: mine.names?.en ?? mine.name, provider_name: c.englishName ?? c.name, external_id: `${meta.id}/${c.id}` });
  }
  if (!linked.length) await db.from("set_xref").upsert({ provider: "cardcorpus", external_id: meta.id, set_id: set.id }, { onConflict: "provider,external_id", ignoreDuplicates: true });
  if (conflicts.length) await db.from("source_conflicts").upsert(conflicts, { onConflict: "provider,set_id,number_key", ignoreDuplicates: true });
  // the cards with a conflicting number are never touched; everything else: add what is missing, map what exists
  const skip = new Set(conflicts.map((x) => x.external_id));
  const rows = theirs.filter((c) => !skip.has(`${meta.id}/${c.id}`)).map((c) => cardRow({ ...meta, catalog }, c, useImages));
  let added = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error } = await db.rpc("catalog_add_cards", { p_set: set.id, p_provider: "cardcorpus", p_cards: rows.slice(i, i + 200) });
    if (error) throw new Error(/function|does not exist/i.test(error.message) ? "Run shop27.sql first" : error.message);
    added += Number(data ?? 0);
    await breathe();
  }
  return { ccSet: meta, added, missing: missing.length, conflicts: conflicts.length,
    note: `${meta.englishName ?? meta.name}: CardCorpus ${theirs.length} cards, ours ${ours.length} → ${added} added${conflicts.length ? `, ${conflicts.length} disagree (not changed)` : ""}` };
}

/** Payload for a new-set candidate (shown in the admin for preview + approval). */
export function setPayload(s, catalog, usedBy = 0) {
  const lang = LANG_OF[catalog];
  return {
    name: s.englishName ?? s.name, local_name: s.name, code: s.code ?? s.printedCode ?? null, language: catalog, lang, region: REGION_OF(lang),
    cards: s.cardCount ?? s.actualTotal ?? null, printed_total: s.printedTotal ?? null, type: s.type ?? null, release_date: s.released?.date ?? null,
    series: s.era?.englishName ?? s.era?.name ?? null, logo: s.logo ?? null, symbol: s.symbol ?? null, used_by_products: usedBy,
  };
}

/**
 * Compare CardCorpus with our database (no changes to cards): new sets → candidates (need approval),
 * our sets with fewer cards → candidates "cards" (added automatically only if you allowed it).
 */
export async function discover({ db, getJson, ourSets, products = [], log = () => {} }) {
  const out = { newSets: 0, gapSets: 0, gapCards: 0, byCatalog: {} };
  const { data: fixed } = await db.from("set_xref").select("external_id,set_id").eq("provider", "cardcorpus");
  const fixedIds = new Set((fixed ?? []).map((x) => x.external_id));
  for (const [lang, catalog] of Object.entries(CATALOG)) {
    const list = (await ccSets(catalog, getJson)).filter((s) => !isPocket(s));
    const mine = ourSets.filter((s) => s.game === "pokemon" && s.lang === lang);
    const matched = new Map();
    for (const o of mine) { const m = matchSet(o, list); if (m && !matched.has(m.id)) matched.set(m.id, o); }
    for (const x of fixed ?? []) { const o = mine.find((s) => s.id === x.set_id); if (o) matched.set(x.external_id, o); }
    const cands = [];
    let gapSets = 0, gapCards = 0, newSets = 0;
    for (const s of list) {
      const o = matched.get(s.id);
      if (!o && !fixedIds.has(s.id)) {
        const keys = new Set([norm(s.code), norm(s.printedCode), norm(s.englishName)].filter(Boolean));
        const used = products.filter((p) => productFits(lang, p.card_language) && (keys.has(norm(p.set_code)) || keys.has(norm(p.set_name)))).length;
        cands.push({ provider: "cardcorpus", kind: "set", external_id: s.id, payload: setPayload(s, catalog, used) });
        newSets++;
        continue;
      }
      const gap = (s.cardCount ?? 0) - (o?.cards_available || o?.card_count_total || 0);
      if (o && gap > 0) {
        cands.push({ provider: "cardcorpus", kind: "cards", external_id: s.id, set_id: o.id, payload: { name: s.englishName ?? s.name, code: s.code, language: catalog, ours: o.cards_available || o.card_count_total || 0, theirs: s.cardCount, missing: gap } });
        gapSets++; gapCards += gap;
      }
    }
    // keep your decisions: only new rows are inserted, existing ones keep their status
    for (let i = 0; i < cands.length; i += 300) await db.from("catalog_candidates").upsert(cands.slice(i, i + 300), { onConflict: "provider,kind,external_id", ignoreDuplicates: true });
    out.byCatalog[catalog] = { theirs: list.length, ours: mine.length, matched: matched.size, newSets, gapSets, gapCards };
    out.newSets += newSets; out.gapSets += gapSets; out.gapCards += gapCards;
    log(`cardcorpus ${catalog}: ${list.length} sets, ${matched.size} matched, ${newSets} new, ${gapSets} sets missing ${gapCards} cards`);
  }
  return out;
}

/** Card name for comparing: "Mewtwo-EX" = "Mewtwo EX", "Gardevoir ex δ" = "Gardevoir ex", "Umbreon ☆" = "Umbreon Star". */
export const cardNameKey = (v) => String(v ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/☆|★/g, " star").replace(/δ/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Classic Collection cards ↔ CardCorpus cards by NAME (their numbers are the original ones, ours are 1, 2, 3 …).
 * Same name twice (two Charizards, the two halves of a LEGEND card): first the reprinted ones (original number,
 * e.g. "4/102"), then in order – our lowest number gets their first one. Unclear → no picture.
 */
export function classicPairs(mine, cards, printedTotal) {
  const isReprint = (c) => { const m = String(c.number?.printed ?? "").match(/\/\s*(\d+)/); return !!m && Number(m[1]) !== Number(printedTotal); };
  const groups = new Map();
  for (const c of mine) { const k = cardNameKey(c.names?.en ?? c.name); groups.set(k, [...(groups.get(k) ?? []), c]); }
  const out = new Map();
  for (const [k, ours] of groups) {
    if (!k) continue;
    // reprints first (exact name, then longer name: "Palkia" → "Palkia LV.X", "_____'s Pikachu" → "… (Birthday Pikachu)")
    const exact = cards.filter((c) => cardNameKey(c.englishName ?? c.name) === k);
    const longer = cards.filter((c) => cardNameKey(c.englishName ?? c.name).startsWith(k));
    const cand = [exact.filter(isReprint), longer.filter(isReprint), exact, longer].find((l) => l.length) ?? [];
    if (cand.length !== ours.length) continue;
    const sorted = [...ours].sort((a, b) => String(a.number).localeCompare(String(b.number), "en", { numeric: true }));
    sorted.forEach((c, i) => out.set(c.id, cand[i]));
  }
  return out;
}

/**
 * Pictures only: our cards that have NO picture get the CardCorpus picture of exactly that card
 * (same set + language, same number by the one rule, same Pokémon). Nothing else is touched:
 * cards that already have a picture are never changed. Pictures are embedded from the CardCorpus host
 * (written permission for commercial embedding) – no download, no storage used.
 * @returns {Promise<{ cards: number, sets: number, filled: number, noSet: number, noCard: number, noPicture: number, disagree: number, notes: string[] }>}
 */
export async function fillMissingPictures({ db, getJson, dryRun = false, onProgress = () => {} }) {
  const cards = [];
  // page by id (not by offset) – fast on 50,000 cards (partial index from shop28.sql)
  for (let last = 0; ; ) {
    const { data, error } = await db.from("tcg_cards").select("id,set_id,number,name,names,details").eq("game", "pokemon").is("image_small", null).gt("id", last).order("id").limit(1000);
    if (error) throw new Error(error.message);
    cards.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
    last = data[data.length - 1].id;
  }
  const bySet = new Map();
  for (const c of cards) bySet.set(c.set_id, [...(bySet.get(c.set_id) ?? []), c]);
  const r = { cards: cards.length, sets: bySet.size, filled: 0, noSet: 0, noCard: 0, noPicture: 0, disagree: 0, notes: [] };
  const ids = [...bySet.keys()];
  const sets = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("tcg_sets").select("id,game,lang,external_id,code,name,name_noctaris,names,release_date").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    sets.push(...(data ?? []));
  }
  const { data: fixed } = await db.from("set_xref").select("external_id,set_id").eq("provider", "cardcorpus");
  const fixedBy = new Map();
  for (const x of fixed ?? []) fixedBy.set(x.set_id, [...(fixedBy.get(x.set_id) ?? []), x.external_id]);
  let done = 0;
  for (const set of sets) {
    const mine = bySet.get(set.id) ?? [];
    onProgress(++done, sets.length, set.name_noctaris || set.name);
    const catalog = CATALOG[set.lang];
    if (!catalog) { r.noSet += mine.length; continue; }
    const list = await ccSets(catalog, getJson);
    const linked = (fixedBy.get(set.id) ?? []).map((id) => list.find((s) => s.id === id)).filter(Boolean);
    const meta = linked.length === 1 ? linked[0] : linked.length > 1 ? matchSet(set, linked) : matchSet(set, list);
    if (!meta) { r.noSet += mine.length; r.notes.push(`${set.external_id} (${set.lang}): no CardCorpus set`); continue; }
    const full = await getJson(`${CC_API}/sets/${meta.id}.json`);
    const theirs = new Map();
    for (const c of full?.cards ?? []) { const k = numberKey(c.number?.short); if (k && !theirs.has(k)) theirs.set(k, c); }
    // Classic Collections reprint old cards with their ORIGINAL numbers (e.g. "BS 58/102") – our list numbers
    // them 1, 2, 3 … So for these sets only: the card with exactly the same name, if there is only one.
    const classic = /classic/i.test(`${set.name} ${set.name_noctaris ?? ""} ${set.external_id}`);
    const pick = classic ? classicPairs(mine, full?.cards ?? [], meta.printedTotal) : null;
    const updates = [];
    for (const c of mine) {
      const cc = classic ? pick.get(c.id) ?? null : theirs.get(numberKey(c.number));
      if (!cc) { r.noCard++; continue; }
      const a = new Set((c.details?.dex_id ?? []).map(Number)), b = (cc.species ?? []).map((s) => Number(s.id));
      if (a.size && b.length && !b.some((x) => a.has(x))) { r.disagree++; continue; } // different Pokémon → never
      const img = cc.picture?.front?.image;
      if (!img) { r.noPicture++; continue; }
      updates.push({ id: c.id, image_small: ccImage(img, 480), image_large: ccImage(img, 960), picture_id: img, external_id: `${meta.id}/${cc.id}` });
    }
    if (!updates.length) continue;
    if (dryRun) { r.filled += updates.length; continue; }
    const { data: n, error } = await db.rpc("catalog_set_pictures", { p_provider: "cardcorpus", p_rows: updates });
    if (error) throw new Error(/function|does not exist/i.test(error.message) ? "Run supabase/shop28.sql first" : error.message);
    r.filled += Number(n ?? 0);
    await breathe();
    if (!linked.length) await db.from("set_xref").upsert({ provider: "cardcorpus", external_id: meta.id, set_id: set.id }, { onConflict: "provider,external_id", ignoreDuplicates: true });
  }
  return r;
}

/**
 * Set logos and symbols: only sets WITHOUT a logo / symbol get the CardCorpus one of exactly that set.
 * An existing logo or symbol (also your own upload) is never replaced.
 */
export async function fillMissingLogos({ db, getJson, onProgress = () => {} }) {
  const sets = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("tcg_sets").select("id,game,lang,external_id,code,name,name_noctaris,names,release_date,logo_url,symbol_url").eq("game", "pokemon").or("logo_url.is.null,symbol_url.is.null").range(from, from + 999);
    if (error) throw new Error(error.message);
    sets.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  const { data: fixed } = await db.from("set_xref").select("external_id,set_id").eq("provider", "cardcorpus");
  const fixedBy = new Map();
  for (const x of fixed ?? []) fixedBy.set(x.set_id, [...(fixedBy.get(x.set_id) ?? []), x.external_id]);
  const r = { sets: sets.length, logos: 0, symbols: 0, notFound: 0 };
  let done = 0;
  for (const set of sets) {
    onProgress(++done, sets.length, set.name_noctaris || set.name);
    const catalog = CATALOG[set.lang];
    if (!catalog) { r.notFound++; continue; }
    const list = await ccSets(catalog, getJson);
    const linked = (fixedBy.get(set.id) ?? []).map((id) => list.find((s) => s.id === id)).filter(Boolean);
    const meta = linked.length === 1 ? linked[0] : linked.length > 1 ? matchSet(set, linked) : matchSet(set, list);
    if (!meta) { r.notFound++; continue; }
    if (!set.logo_url && meta.logo) {
      const { data, error } = await db.from("tcg_sets").update({ logo_url: ccImage(meta.logo, 480), logo_note: "cardcorpus" }).eq("id", set.id).is("logo_url", null).select("id");
      if (error) throw new Error(error.message);
      if (data?.length) r.logos++;
    }
    if (!set.symbol_url && meta.symbol) {
      const { data, error } = await db.from("tcg_sets").update({ symbol_url: ccImage(meta.symbol, 240) }).eq("id", set.id).is("symbol_url", null).select("id");
      if (error) throw new Error(error.message);
      if (data?.length) r.symbols++;
    }
  }
  return r;
}
