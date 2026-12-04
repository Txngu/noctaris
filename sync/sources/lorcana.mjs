// Disney Lorcana via Lorcast (free, no key; ~10 requests/second max, cache ≥ 24 h).
// Prices are USD → converted to EUR with the ECB rate and marked as converted.
import { getJson, numberSort, upsertSet, upsertCards, upsertPrices, usdToEur, num } from "../lib.mjs";

const API = "https://api.lorcast.com/v0";

export function mapCard(c) {
  const img = c.image_uris?.digital ?? {};
  return {
    external_id: c.id,
    number: c.collector_number,
    number_sort: numberSort(c.collector_number),
    name: c.version ? `${c.name} – ${c.version}` : c.name,
    rarity: c.rarity ? c.rarity.replace(/_/g, " ") : null,
    category: Array.isArray(c.type) ? c.type.join(" · ") : c.type ?? null,
    image_small: img.small ?? null,
    image_large: img.large ?? img.normal ?? null,
    details: {
      ink: c.ink ?? null,
      cost: c.cost ?? null,
      strength: c.strength ?? null,
      willpower: c.willpower ?? null,
      lore: c.lore ?? null,
      illustrators: c.illustrators ?? null,
      lang: c.lang ?? null,
    },
  };
}

export function mapPrice(cardId, c, fx) {
  const usd = num(c.prices?.usd);
  const foil = num(c.prices?.usd_foil);
  if (!fx || (usd == null && foil == null)) return null;
  return {
    card_id: cardId,
    source: "lorcast",
    eur_market: usd != null ? usd * fx.rate : null,
    eur_foil: foil != null ? foil * fx.rate : null,
    original_currency: "USD",
    original_market: usd ?? foil,
    fx_rate: fx.rate,
    converted: true,
    source_updated_at: null, // Lorcast updates daily; no per-card timestamp
  };
}

export async function sync(log) {
  const fx = await usdToEur();
  const sets = (await getJson(`${API}/sets`, { delay: 150 }))?.results ?? [];
  log(`lorcana: ${sets.length} sets`);
  let cards = 0;
  let prices = 0;
  for (const s of sets) {
    const list = (await getJson(`${API}/sets/${s.id}/cards`, { delay: 150 })) ?? [];
    const setId = await upsertSet({
      game: "lorcana",
      region: "global",
      lang: "en",
      external_id: s.id,
      code: s.code,
      name: s.name,
      release_date: s.released_at ?? null,
    });
    if (!list.length) continue;
    const ids = await upsertCards(setId, list.map(mapCard));
    cards += list.length;
    prices += await upsertPrices(list.map((c) => mapPrice(ids.get(c.id), c, fx)).filter(Boolean));
  }
  return { sets: sets.length, cards, prices };
}
