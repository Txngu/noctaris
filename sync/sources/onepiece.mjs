// One Piece via OPTCG API (free, no key, small private server → one request at a time, 600 ms apart).
// Prices are TCGplayer market prices in USD → converted to EUR with the ECB rate and marked as converted.
import { getJson, numberSort, upsertSet, upsertCards, upsertPrices, usdToEur, num } from "../lib.mjs";

const API = "https://optcgapi.com/api";
const opts = { delay: 600 };

// A card image file name is unique per printing (parallels end in _p1, promos have their own file).
export const printingId = (c) => (c.card_image ? c.card_image.split("/").pop() : c.card_image_id);

export function mapCard(c) {
  return {
    external_id: printingId(c),
    number: c.card_set_id,
    number_sort: numberSort(c.card_set_id),
    name: c.card_name,
    rarity: c.rarity ?? null,
    category: c.card_type ?? null,
    image_small: c.card_image ?? null,
    image_large: c.card_image ?? null,
    details: {
      color: c.card_color ?? null,
      cost: c.card_cost ?? null,
      power: c.card_power ?? null,
      counter: c.counter_amount ?? null,
      attribute: c.attribute ?? null,
      sub_types: c.sub_types ?? null,
      parallel: /_p\d/.test(c.card_image_id ?? "") || undefined,
    },
  };
}

export function mapPrice(cardId, c, fx) {
  const usd = num(c.market_price);
  if (!fx || usd == null) return null;
  return {
    card_id: cardId,
    source: "tcgplayer",
    eur_market: usd * fx.rate,
    eur_low: num(c.inventory_price) != null ? num(c.inventory_price) * fx.rate : null,
    original_currency: "USD",
    original_market: usd,
    fx_rate: fx.rate,
    converted: true,
    source_updated_at: c.date_scraped ?? null,
  };
}

async function syncGroup(id, name, cards, fx) {
  if (!cards?.length) return { cards: 0, prices: 0 };
  const setId = await upsertSet({ game: "onepiece", region: "global", lang: "en", external_id: id, code: id, name });
  const ids = await upsertCards(setId, cards.map(mapCard));
  const prices = await upsertPrices(cards.map((c) => mapPrice(ids.get(printingId(c)), c, fx)).filter(Boolean));
  return { cards: cards.length, prices };
}

export async function sync(log) {
  const fx = await usdToEur();
  const sets = (await getJson(`${API}/allSets/`, opts)) ?? [];
  const decks = (await getJson(`${API}/allDecks/`, opts)) ?? [];
  log(`onepiece: ${sets.length} sets, ${decks.length} starter decks`);
  const total = { sets: 0, cards: 0, prices: 0 };
  const add = (r) => {
    total.sets += r.cards ? 1 : 0;
    total.cards += r.cards;
    total.prices += r.prices;
  };

  for (const s of sets) {
    const cards = await getJson(`${API}/sets/${encodeURIComponent(s.set_id)}/`, opts);
    add(await syncGroup(s.set_id, s.set_name ?? cards?.[0]?.set_name ?? s.set_id, cards, fx));
  }
  for (const d of decks) {
    const cards = await getJson(`${API}/decks/${encodeURIComponent(d.structure_deck_id)}/`, opts);
    add(await syncGroup(d.structure_deck_id, d.structure_deck_name, cards, fx));
  }
  const promos = await getJson(`${API}/allPromos/`, opts);
  add(await syncGroup("PROMO", "One Piece Promotion Cards", promos, fx));
  return total;
}
