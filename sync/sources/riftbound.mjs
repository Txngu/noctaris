// Riftbound via Riftcodex (free, no key). No prices in the source.
import { getJson, upsertSet, upsertCards } from "../lib.mjs";

const API = "https://api.riftcodex.com";

export function mapCard(c) {
  return {
    external_id: c.riftbound_id ?? c.id,
    number: c.public_code ?? (c.collector_number != null ? String(c.collector_number) : null),
    number_sort: c.collector_number ?? null,
    name: c.name,
    rarity: c.classification?.rarity ?? null,
    category: c.classification?.type ?? null,
    image_small: c.media?.image_url ?? null,
    image_large: c.media?.image_url ?? null,
    details: {
      domain: c.classification?.domain ?? null,
      energy: c.attributes?.energy ?? null,
      might: c.attributes?.might ?? null,
      power: c.attributes?.power ?? null,
      artist: c.media?.artist ?? null,
      alternate_art: c.metadata?.alternate_art || undefined,
      signature: c.metadata?.signature || undefined,
    },
  };
}

export async function sync(log) {
  // Riftcodex refuses GitHub's computers (HTTP 403) → not an error: Admin → All card sources → "Load Riftbound".
  let sets;
  try { sets = (await getJson(`${API}/sets?size=100`, { delay: 200 }))?.items ?? []; }
  catch (e) {
    if (/HTTP 403/.test(String(e))) { log("riftbound: blocked for GitHub (403) – load it in the admin: All card sources → Load Riftbound"); return { sets: 0, cards: 0, prices: 0 }; }
    throw e;
  }
  log(`riftbound: ${sets.length} sets`);
  let cards = 0;
  for (const s of sets) {
    const list = [];
    for (let page = 1; ; page++) {
      const d = await getJson(`${API}/cards?set_id=${encodeURIComponent(s.set_id)}&size=100&page=${page}`, { delay: 200 });
      if (!d?.items?.length) break;
      list.push(...d.items);
      if (page >= (d.pages ?? 1)) break;
    }
    const setId = await upsertSet({
      game: "riftbound",
      region: "global",
      lang: "en",
      external_id: s.set_id,
      code: s.set_id,
      name: s.name,
      release_date: s.published_on ? s.published_on.slice(0, 10) : null,
      card_count_official: s.card_count ?? null,
      card_count_total: s.card_count ?? null,
    });
    if (!list.length) continue;
    await upsertCards(setId, list.map(mapCard));
    cards += list.length;
  }
  return { sets: sets.length, cards, prices: 0 };
}
