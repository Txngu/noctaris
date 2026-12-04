// Digimon via digimoncard.io (free, no key). No prices, no set dates or set codes in the source.
// One request returns every card; each card lists the products ("sets") it appears in.
import { getJson, numberSort, upsertSet, upsertCards } from "../lib.mjs";

const IMG = (id) => `https://images.digimoncard.io/images/cards/${encodeURIComponent(id)}.jpg`;

export function mapCard(c) {
  return {
    external_id: c.id,
    number: c.id,
    number_sort: numberSort(c.id),
    name: c.name,
    rarity: c.rarity && c.rarity !== "Unknown" ? c.rarity.toUpperCase() : null,
    category: c.type ?? null,
    image_small: IMG(c.id),
    image_large: IMG(c.id),
    details: {
      color: c.color ?? null,
      level: c.level ?? null,
      dp: c.dp ?? null,
      play_cost: c.play_cost ?? null,
      stage: c.stage ?? null,
      attribute: c.attribute ?? null,
      digi_type: c.digi_type ?? null,
    },
  };
}

export async function sync(log) {
  const all =
    (await getJson("https://digimoncard.io/api-public/search?series=Digimon%20Card%20Game&sort=card_number")) ?? [];
  const bySet = new Map();
  for (const c of all) for (const s of c.set_name ?? []) {
    if (!bySet.has(s)) bySet.set(s, []);
    bySet.get(s).push(c);
  }
  log(`digimon: ${all.length} cards in ${bySet.size} products`);
  let cards = 0;
  for (const [name, list] of bySet) {
    const code = name.match(/^([A-Z]{1,4}\d?-?\d{1,2}(?:\s*&\s*[A-Z]{1,4}-?\d{1,2})?):/)?.[1] ?? null;
    const setId = await upsertSet({ game: "digimon", region: "global", lang: "en", external_id: name, code, name });
    await upsertCards(setId, list.map(mapCard));
    cards += list.length;
  }
  return { sets: bySet.size, cards, prices: 0 };
}
