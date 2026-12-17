// Yu-Gi-Oh! via YGOPRODeck (free, no key, 20 requests/second max).
// Images must NOT be hotlinked: each image is downloaded once and stored in
// our Supabase Storage bucket "card-images".
// EUR price = Cardmarket price per card NAME (same for every printing) – stored with scope 'card_name'.
import { db, getJson, pool, numberSort, upsertSet, upsertCards, upsertPrices, num, sleep } from "../lib.mjs";

const API = "https://db.ygoprodeck.com/api/v7";
const BUCKET = "card-images";

export function mapSet(s, logoUrl = null) {
  return {
    game: "yugioh",
    region: "global",
    lang: "en",
    external_id: s.set_name,
    code: s.set_code ?? null,
    name: s.set_name,
    release_date: s.tcg_date ?? null,
    card_count_official: s.num_of_cards ?? null,
    card_count_total: s.num_of_cards ?? null,
    logo_url: logoUrl, // set_image of YGOPRODeck, downloaded once into our storage (never hotlinked)
  };
}

export function printingId(card, p) {
  return `${card.id}:${p.set_code}:${p.set_rarity_code || p.set_rarity}`;
}

export function mapCard(card, p, imageUrl) {
  return {
    external_id: printingId(card, p),
    number: p.set_code,
    number_sort: numberSort(p.set_code),
    name: card.name,
    rarity: p.set_rarity ?? null,
    category: card.type ?? null,
    image_small: imageUrl,
    image_large: imageUrl,
    details: {
      ygo_id: card.id,
      attribute: card.attribute ?? null,
      race: card.race ?? null,
      atk: card.atk ?? null,
      def: card.def ?? null,
      level: card.level ?? null,
      archetype: card.archetype ?? null,
      frame: card.frameType ?? null,
    },
  };
}

/** Download each card image once into our own storage. Returns public URL map. */
async function rehostImages(cards, log) {
  const urls = new Map();
  const existing = new Set();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(BUCKET).list("yugioh", { limit: 1000, offset });
    if (error) throw error;
    data.forEach((f) => existing.add(f.name));
    if (data.length < 1000) break;
  }
  const pub = (id) => db.storage.from(BUCKET).getPublicUrl(`yugioh/${id}.jpg`).data.publicUrl;
  const missing = cards.filter((c) => !existing.has(`${c.id}.jpg`));
  log(`yugioh: ${existing.size} images stored, ${missing.length} to download`);

  await pool(missing, 4, async (c) => {
    const src = c.card_images?.[0]?.image_url_small;
    if (!src) return;
    try {
      await sleep(80); // stay well under 20 requests/second
      const res = await fetch(src);
      if (!res.ok) return;
      const body = new Uint8Array(await res.arrayBuffer());
      const { error } = await db.storage.from(BUCKET).upload(`yugioh/${c.id}.jpg`, body, {
        contentType: "image/jpeg",
        upsert: true,
        cacheControl: "31536000",
      });
      if (!error) existing.add(`${c.id}.jpg`);
    } catch {
      /* image stays missing → site shows the fallback */
    }
  });
  for (const c of cards) if (existing.has(`${c.id}.jpg`)) urls.set(c.id, pub(c.id));
  return urls;
}

/** Set pictures (booster/box art) – also downloaded once into our storage. Returns set_code → public URL. */
async function rehostSetImages(sets, log) {
  const existing = new Set();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(BUCKET).list("yugioh/sets", { limit: 1000, offset });
    if (error) break;
    data.forEach((f) => existing.add(f.name));
    if (data.length < 1000) break;
  }
  const file = (code) => `${String(code).replace(/[^A-Za-z0-9-]/g, "_")}.jpg`;
  const withImage = sets.filter((s) => s.set_image && s.set_code);
  const missing = withImage.filter((s) => !existing.has(file(s.set_code)));
  log(`yugioh: ${existing.size} set pictures stored, ${missing.length} to download`);
  await pool(missing, 3, async (s) => {
    try {
      await sleep(120);
      const res = await fetch(s.set_image);
      if (!res.ok) return;
      const body = new Uint8Array(await res.arrayBuffer());
      const { error } = await db.storage.from(BUCKET).upload(`yugioh/sets/${file(s.set_code)}`, body, { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" });
      if (!error) existing.add(file(s.set_code));
    } catch { /* stays without logo */ }
  });
  const urls = new Map();
  for (const s of withImage) if (existing.has(file(s.set_code))) urls.set(s.set_code, db.storage.from(BUCKET).getPublicUrl(`yugioh/sets/${file(s.set_code)}`).data.publicUrl);
  return urls;
}

export async function sync(log) {
  const sets = (await getJson(`${API}/cardsets.php`)) ?? [];
  const all = (await getJson(`${API}/cardinfo.php`, { delay: 200 }))?.data ?? [];
  log(`yugioh: ${sets.length} sets, ${all.length} cards`);
  const images = await rehostImages(all, log);
  const setImages = await rehostSetImages(sets, log);

  // Group printings by set name.
  const bySet = new Map();
  for (const card of all) {
    for (const p of card.card_sets ?? []) {
      if (!bySet.has(p.set_name)) bySet.set(p.set_name, []);
      bySet.get(p.set_name).push({ card, p });
    }
  }

  let cards = 0;
  let prices = 0;
  for (const s of sets) {
    const printings = bySet.get(s.set_name);
    if (!printings?.length) continue;
    const setId = await upsertSet(mapSet(s, setImages.get(s.set_code) ?? null));
    const ids = await upsertCards(setId, printings.map(({ card, p }) => mapCard(card, p, images.get(card.id) ?? null)));
    cards += printings.length;
    prices += await upsertPrices(
      printings
        .map(({ card, p }) => {
          const eur = num(card.card_prices?.[0]?.cardmarket_price);
          return eur
            ? { card_id: ids.get(printingId(card, p)), source: "cardmarket", eur_market: eur, scope: "card_name" }
            : null;
        })
        .filter(Boolean),
    );
  }
  return { sets: sets.length, cards, prices };
}
