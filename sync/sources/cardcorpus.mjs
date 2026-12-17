// CardCorpus (2nd source after PokéWallet; data CC BY 4.0, free, static JSON – no key, no request limit).
// Weekly, right after the TCGdex Pokémon sync:
//   1. compare CardCorpus with our database → new sets / sets with missing cards become candidates (Admin → Card sources)
//   2. sets you approved, and – only if you allowed "add missing cards automatically" – the missing cards of known sets
// Never replaces a card, never touches products, stock, prices, binders or orders. Pocket is never imported.
import { db, getJson } from "../lib.mjs";
import { CATALOG, ccSets, discover, fillMissingPictures, fillSet } from "../../src/shared/cardcorpus.mjs";

async function all(table, select, apply = (q) => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await apply(db.from(table).select(select)).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

export async function sync(log) {
  const { data: src, error } = await db.from("catalog_sources").select("*").eq("id", "cardcorpus").maybeSingle();
  if (error) throw new Error(`catalog_sources: ${error.message} – run supabase/shop27.sql`);
  const get = (url) => getJson(url, { delay: 150 });
  const ourSets = await all("tcg_sets", "id,game,lang,region,external_id,code,name,name_noctaris,names,release_date,card_count_total,cards_available", (q) => q.eq("game", "pokemon"));
  const products = await all("products", "set_code,set_name,card_language", (q) => q.in("kind", ["single", "graded"]).neq("status", "draft"));
  const d = await discover({ db, getJson: get, ourSets, products, log });
  let filled = 0, added = 0, failed = 0;
  // sets with missing cards: only with your permission (Admin → Card sources → "Add missing cards automatically")
  const todo = src?.auto_add_cards ? await all("catalog_candidates", "id,set_id,external_id", (q) => q.eq("provider", "cardcorpus").eq("kind", "cards").in("status", ["pending", "approved"]))
    : await all("catalog_candidates", "id,set_id,external_id", (q) => q.eq("provider", "cardcorpus").eq("kind", "cards").eq("status", "approved"));
  for (const c of todo) {
    const set = ourSets.find((s) => s.id === c.set_id);
    if (!set) continue;
    try {
      const r = await fillSet({ db, set, getJson: get, useImages: !!src?.use_images });
      added += r.added; filled++;
      await db.from("catalog_candidates").update({ status: "done", note: r.note, decided_at: new Date().toISOString() }).eq("id", c.id);
    } catch (e) { failed++; log(`${set.external_id}: ${e.message}`); }
  }
  // cards without a picture (also the ones TCGdex adds each week) → CardCorpus picture of exactly that card
  if (src?.use_images) {
    const p = await fillMissingPictures({ db, getJson: get }).catch((e) => { log(`pictures: ${e.message}`); return null; });
    if (p) log(`cardcorpus pictures: ${p.filled} of ${p.cards} cards without picture filled`);
  }
  let cards = 0;
  for (const cat of Object.values(CATALOG)) cards += (await ccSets(cat, get)).reduce((a, s) => a + (s.cardCount ?? 0), 0);
  const sets = Object.values(d.byCatalog).reduce((a, x) => a + x.theirs, 0);
  await db.from("catalog_sources").update({ sets_total: sets, cards_total: cards, last_run_at: new Date().toISOString(), failed_requests: failed,
    last_note: `${d.newSets} new sets found, ${d.gapSets} sets missing ${d.gapCards} cards, ${added} cards added in ${filled} sets`, updated_at: new Date().toISOString() }).eq("id", "cardcorpus");
  return { sets, cards: added, prices: 0 };
}
