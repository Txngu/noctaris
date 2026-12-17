// Riftbound via Riftcodex (free, no key, no prices). Used by the admin page (button "Load Riftbound") –
// the Riftcodex server refuses GitHub's computers (HTTP 403), but answers normal browsers.
export const RB_API = "https://api.riftcodex.com";

export function rbCard(c) {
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
      domain: c.classification?.domain ?? null, energy: c.attributes?.energy ?? null, might: c.attributes?.might ?? null,
      power: c.attributes?.power ?? null, artist: c.media?.artist ?? null,
      alternate_art: c.metadata?.alternate_art || undefined, signature: c.metadata?.signature || undefined,
    },
  };
}

/** All Riftbound sets and cards → our card database (catalog_import_set, shop31.sql). */
export async function importRiftbound({ db, getJson, onProgress = () => {} }) {
  const sets = (await getJson(`${RB_API}/sets?size=100`))?.items ?? [];
  let cards = 0, done = 0;
  for (const s of sets) {
    onProgress(++done, sets.length, s.name);
    const list = [];
    for (let page = 1; ; page++) {
      const d = await getJson(`${RB_API}/cards?set_id=${encodeURIComponent(s.set_id)}&size=100&page=${page}`);
      if (!d?.items?.length) break;
      list.push(...d.items);
      if (page >= (d.pages ?? 1)) break;
      await new Promise((r) => setTimeout(r, 150)); // polite
    }
    const { error } = await db.rpc("catalog_import_set", {
      p_game: "riftbound",
      p_set: { external_id: s.set_id, code: s.set_id, name: s.name, release_date: s.published_on ? s.published_on.slice(0, 10) : null, card_count: s.card_count ?? null },
      p_cards: list.map(rbCard),
    });
    if (error) throw new Error(/function|does not exist/i.test(error.message) ? "Run supabase/shop31.sql first" : error.message);
    cards += list.length;
  }
  return { sets: sets.length, cards };
}
