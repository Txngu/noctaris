// Pokémon via TCGdex (free, no key). EU and AS are stored as separate sets.
//   EU: English data + localized names (de, fr, it, es) on the same set/cards.
//   AS: one set list per language (ja, zh-tw, zh-cn, ko, id, th) – own set ids.
import { getJson, pool, numberSort, upsertSet, upsertCards, upsertPrices, existingCards } from "../lib.mjs";
import { loadSpecies, translateCardName } from "../species.mjs";

const API = "https://api.tcgdex.net/v2";
const EU_EXTRA_LANGS = ["de", "fr", "it", "es"];
const AS_LANGS = ["ja", "zh-tw", "zh-cn", "ko", "id", "th"];
const PRICED_LANGS = new Set(["en", "ja"]); // languages where TCGdex returns Cardmarket prices

/** True for Pokémon TCG Pocket sets (series id from TCGdex metadata, not the name). */
export const isPocket = (set) => String(set?.serie?.id ?? "").toLowerCase() === "tcgp";

const img = (base, q) => (base ? `${base}/${q}.webp` : null);

export function mapSet(set, region, lang) {
  return {
    game: "pokemon",
    region,
    lang,
    external_id: set.id,
    code: set.abbreviation?.official ?? null,
    name: set.name,
    series: set.serie?.name ?? null,
    release_date: set.releaseDate ?? null,
    card_count_official: set.cardCount?.official ?? null,
    card_count_total: set.cardCount?.total ?? null,
    logo_url: set.logo ? `${set.logo}.webp` : null,
    symbol_url: set.symbol ? `${set.symbol}.webp` : null,
  };
}

export function mapCard(brief, detail) {
  return {
    external_id: brief.id,
    number: brief.localId,
    number_sort: numberSort(brief.localId),
    name: brief.name,
    rarity: detail?.rarity ?? null,
    category: detail?.category ?? null,
    image_small: img(brief.image, "low"),
    image_large: img(brief.image, "high"),
    details: detail
      ? {
          hp: detail.hp ?? null,
          types: detail.types ?? null,
          stage: detail.stage ?? null,
          illustrator: detail.illustrator ?? null,
          variants: detail.variants ?? null,
          suffix: detail.suffix ?? null,
          dex_id: detail.dexId ?? null,
        }
      : undefined,
  };
}

export function mapPrice(cardId, detail) {
  const cm = detail?.pricing?.cardmarket;
  if (!cm) return null;
  return {
    card_id: cardId,
    source: "cardmarket",
    eur_market: cm.trend ?? cm.avg ?? null,
    eur_low: cm.low ?? null,
    eur_avg: cm.avg30 ?? cm.avg ?? null,
    eur_foil: cm["trend-holo"] || cm["avg-holo"] || null,
    source_updated_at: cm.updated ?? null,
  };
}

async function syncLanguage(region, lang, log) {
  const sets = (await getJson(`${API}/${lang}/sets`)) ?? [];
  log(`${region}/${lang}: ${sets.length} sets`);
  let cardsTotal = 0;
  let pricesTotal = 0;

  for (const s of sets) {
    const set = await getJson(`${API}/${lang}/sets/${encodeURIComponent(s.id)}`);
    if (!set) continue;
    // Pokémon TCG Pocket is digital-only: TCGdex files all its sets under the series id "tcgp".
    if (isPocket(set)) {
      log(`${region}/${lang}: skipped Pocket set ${s.id}`);
      continue;
    }
    const setRow = mapSet({ ...s, ...set }, region, lang);

    // EU: add localized set + card names from the other European languages.
    const names = {};
    const cardNames = new Map();
    if (region === "eu") {
      for (const l of EU_EXTRA_LANGS) {
        const loc = await getJson(`${API}/${l}/sets/${encodeURIComponent(s.id)}`);
        if (!loc) continue;
        names[l] = loc.name;
        for (const c of loc.cards ?? []) {
          if (!cardNames.has(c.id)) cardNames.set(c.id, {});
          cardNames.get(c.id)[l] = c.name;
        }
      }
    }
    const setId = await upsertSet({ ...setRow, names });

    const briefs = set.cards ?? [];
    if (!briefs.length) continue; // set listed without cards → stays "0 of N available"

    // Card details (rarity, category, prices). Skip known cards in unpriced languages.
    const known = await existingCards(setId);
    const needDetail = briefs.filter((b) => PRICED_LANGS.has(lang) || !known.get(b.id)?.rarity);
    const details = new Map();
    await pool(needDetail, 6, async (b) => {
      const d = await getJson(`${API}/${lang}/cards/${encodeURIComponent(b.id)}`);
      if (d) details.set(b.id, d);
    });

    // AS: keep the original name; add the official species name in en/de/fr where it matches exactly.
    const species = region === "as" ? await loadSpecies() : null;
    const rows = briefs.map((b) => {
      const row = { ...mapCard(b, details.get(b.id)), names: cardNames.get(b.id) };
      if (region === "as") {
        const k = known.get(b.id);
        const category = row.category ?? k?.category ?? null;
        const dex = details.get(b.id)?.dexId ?? k?.details?.dex_id ?? null;
        const tr = translateCardName(species, lang, b.name, category, dex);
        if (tr) row.names = tr;
        row.details = { ...(row.details ?? {}), orig_lang: lang };
      }
      return row;
    });
    const ids = await upsertCards(setId, rows);
    cardsTotal += rows.length;

    const prices = briefs.map((b) => mapPrice(ids.get(b.id), details.get(b.id))).filter(Boolean);
    pricesTotal += await upsertPrices(prices);
  }
  return { cardsTotal, pricesTotal };
}

export async function sync(log) {
  const result = { sets: 0, cards: 0, prices: 0 };
  for (const [region, lang] of [["eu", "en"], ...AS_LANGS.map((l) => ["as", l])]) {
    const r = await syncLanguage(region, lang, log);
    result.cards += r.cardsTotal;
    result.prices += r.pricesTotal;
  }
  return result;
}
