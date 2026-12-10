// Official English names for Asian Pokémon cards (ja, zh-tw, zh-cn, ko, th, id) from CardCorpus
// (pokemon.cardcorpus.com, CC BY 4.0, free, no key – credit is in the site footer).
// "シロナのミカルゲ" → names.en = "Cynthia's Spiritomb". The original name is never changed.
// A name is only taken when set, card number AND the original name agree (same printing). Unsure → skipped.
import { db, getJson, pool } from "../lib.mjs";
import { CC, ccMatch, nnum, unorm } from "./images.mjs";

async function asianSets() {
  const { data, error } = await db
    .from("tcg_sets")
    .select("id,region,lang,external_id,code,name,name_noctaris,release_date,card_count_official,card_count_total")
    .eq("game", "pokemon").eq("region", "as");
  if (error) throw new Error(error.message);
  return data;
}

async function cardsOf(setId) {
  const { data, error } = await db.from("tcg_cards").select("id,number,name,names").eq("set_id", setId).limit(2000);
  if (error) throw new Error(error.message);
  return data;
}

export async function sync(log) {
  const sets = await asianSets();
  log(`${sets.length} Asian Pokémon sets`);
  let matched = 0, written = 0, skipped = 0;
  await pool(sets, 3, async (s) => {
    const m = await ccMatch(s).catch(() => null);
    if (!m) return;
    const file = await getJson(`${CC}/sets/${m.id}.json`).catch(() => null);
    if (!file?.cards?.length) return;
    matched++;
    const byNum = new Map();
    for (const x of file.cards) {
      const k = nnum(x.number?.short ?? x.id);
      byNum.set(k, byNum.has(k) ? null : x); // two cards with one number → ambiguous, skip
    }
    const rows = [];
    for (const c of await cardsOf(s.id)) {
      const x = byNum.get(nnum(c.number));
      const en = String(x?.englishName ?? "").trim();
      if (!x || !en) continue;
      if (unorm(x.name) !== unorm(c.name)) { skipped++; continue; } // not the same card
      if (c.names?.en === en) continue;
      rows.push({ id: c.id, en });
    }
    for (let i = 0; i < rows.length; i += 500) {
      const { data, error } = await db.rpc("tcg_set_card_en_names", { p: rows.slice(i, i + 500) });
      if (error) throw new Error(`names: ${error.message}`);
      written += data ?? 0;
    }
  });
  log(`  ${matched} sets matched on CardCorpus, ${written} English names saved, ${skipped} skipped (name differs)`);
  return { sets: matched, cards: written, prices: 0 };
}
