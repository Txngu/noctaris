// PokéWallet adapter (https://pokewallet.io/api-docs) – Pokémon card pictures, set logos, localized pictures.
// Only identification fields are kept from responses (allowlist). Prices that the API sends along are dropped
// right here and never stored, logged or used. No price endpoints are ever called.
import { client } from "./http.mjs";

const BASE = "https://api.pokewallet.io";
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };

/** "3rd August, 2007" → "2007-08-03" */
export function pwDate(s) {
  const m = String(s ?? "").match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  return mo ? `${m[3]}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

export function pokewallet({ key, budget, gate = null }) {
  const http = client({ name: "pokewallet", base: BASE, hosts: ["api.pokewallet.io"], headers: { "X-API-Key": key }, budget, gate, game: "pokemon" });

  /** All Pokémon sets: id, code, name, language, release date, card count. */
  async function listSets() {
    const { data } = await http.request("/sets");
    return (data?.data ?? []).map((s) => ({
      extId: String(s.set_id),
      code: s.set_code ?? null,
      // "SV09: Journey Together" → "Journey Together"
      name: String(s.name ?? "").replace(/^[A-Za-z0-9.\-]+:\s*/, "").trim(),
      fullName: String(s.name ?? ""),
      language: s.language ?? null, // eng, jap, …
      date: pwDate(s.release_date),
      numbers: s.number_count ?? null,
      printings: s.card_count ?? null,
    }));
  }

  /** Every card of one set (identification only). */
  async function setCards(extSetId) {
    const out = [];
    for (let page = 1; page <= 10; page++) {
      const { data } = await http.request(`/sets/${encodeURIComponent(extSetId)}?page=${page}&limit=200`);
      const list = data?.cards ?? data?.data?.cards ?? data?.data ?? data?.results ?? [];
      for (const c of list) {
        const info = c.card_info ?? {};
        if ((info.product_type ?? "card") !== "card") continue; // sealed products are not cards
        out.push({
          extId: String(c.id),
          name: String(info.name ?? ""),
          number: info.card_number != null ? String(info.card_number) : "",
          imageLangs: Array.isArray(c.images?.languages) ? c.images.languages : [],
        });
      }
      const p = data?.pagination;
      if (!p || page >= (p.total_pages ?? 1) || !list.length) break;
    }
    return out;
  }

  /** Card picture: size low (~500 px) or high (~1000 px); lang = it/fr/de/es/pt for localized artwork. */
  async function cardImage(extId, size, lang) {
    const q = new URLSearchParams({ size });
    if (lang) q.set("lang", lang);
    const r = await http.request(`/images/${encodeURIComponent(extId)}?${q}`, { kind: "image" });
    // Without a localized file the API silently sends the default picture – X-Image-Lang tells us which one we got.
    return { buf: r.data, type: r.type, servedLang: r.headers.get("x-image-lang") };
  }

  /** Set logo (PNG). Numeric set id → always unique. */
  async function setImage(extSetId) {
    const r = await http.request(`/sets/${encodeURIComponent(extSetId)}/image`, { kind: "image" });
    return { buf: r.data, type: r.type };
  }

  return { id: "pokewallet", http, listSets, setCards, cardImage, setImage };
}
