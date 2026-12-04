// Magic: The Gathering via Scryfall (free, no key). Paper sets only.
// Scryfall asks for 50–100 ms between requests; we wait 120 ms.
import { getJson, numberSort, upsertSet, upsertCards, upsertPrices } from "../lib.mjs";

const SKIP_TYPES = new Set(["token", "memorabilia", "minigame", "alchemy", "treasure_chest"]);

export function mapSet(s) {
  return {
    game: "magic",
    region: "global",
    lang: "en",
    external_id: s.id,
    code: s.code?.toUpperCase(),
    name: s.name,
    series: s.block ?? s.set_type?.replace(/_/g, " ") ?? null,
    release_date: s.released_at ?? null,
    card_count_official: s.card_count ?? null,
    card_count_total: s.card_count ?? null,
    symbol_url: s.icon_svg_uri ?? null,
  };
}

export function mapCard(c) {
  const imgs = c.image_uris ?? c.card_faces?.[0]?.image_uris ?? {};
  return {
    external_id: c.id,
    number: c.collector_number,
    number_sort: numberSort(c.collector_number),
    name: c.name,
    rarity: c.rarity ? c.rarity[0].toUpperCase() + c.rarity.slice(1) : null,
    category: c.type_line ?? null,
    image_small: imgs.small ?? null,
    image_large: imgs.normal ?? imgs.large ?? null,
    details: {
      mana_cost: c.mana_cost ?? c.card_faces?.[0]?.mana_cost ?? null,
      artist: c.artist ?? null,
      lang: c.lang ?? null,
      finishes: c.finishes ?? null,
      scryfall_uri: c.scryfall_uri ?? null,
    },
  };
}

export function mapPrice(cardId, c) {
  const p = c.prices ?? {};
  if (p.eur == null && p.eur_foil == null) return null;
  return {
    card_id: cardId,
    source: "cardmarket",
    eur_market: p.eur ?? null,
    eur_foil: p.eur_foil ?? null,
    // Scryfall refreshes prices once a day but gives no timestamp per card.
    source_updated_at: null,
  };
}

export async function sync(log) {
  const sets = (await getJson("https://api.scryfall.com/sets", { delay: 120 }))?.data ?? [];
  const paper = sets.filter((s) => !s.digital && s.card_count > 0 && !SKIP_TYPES.has(s.set_type));
  log(`magic: ${paper.length} paper sets`);
  let cards = 0;
  let prices = 0;

  for (const s of paper) {
    const setId = await upsertSet(mapSet(s));
    const all = [];
    let url = s.search_uri;
    while (url) {
      const page = await getJson(url, { delay: 120 });
      if (!page) break;
      all.push(...page.data);
      url = page.has_more ? page.next_page : null;
    }
    if (!all.length) continue;
    const ids = await upsertCards(setId, all.map(mapCard));
    cards += all.length;
    prices += await upsertPrices(all.map((c) => mapPrice(ids.get(c.id), c)).filter(Boolean));
  }
  return { sets: paper.length, cards, prices };
}
