// Prepared adapters for providers that are NOT active – kept here so they can be switched on later without
// rebuilding the system, once their licence for a commercial shop is confirmed (image_providers.commercial_ok).
// They only use documented endpoints and only return picture/identification fields – never prices.
import { client } from "./http.mjs";

/**
 * APITCG (https://docs.apitcg.com) – GET /api/products?tcg=…&code=…|name=… with header x-api-key.
 * Each product has images[] with small / medium / large URLs (mostly TCGplayer's CDN).
 * Status 9 Dec 2026: no written commercial / image-rights terms → disabled.
 */
export function apitcg({ key, budget }) {
  const http = client({ name: "apitcg", base: "https://api.apitcg.com", hosts: ["api.apitcg.com"], headers: { "x-api-key": key }, budget });
  async function findCards({ tcg, name, code }) {
    const q = new URLSearchParams({ tcg, type: "card", limit: "25" });
    if (code) q.set("code", code); else if (name) q.set("name", name);
    const { data } = await http.request(`/api/products?${q}`);
    return (data?.data ?? []).map((p) => ({
      extId: String(p._id),
      name: String(p.name ?? ""),
      number: String(p.attributes?.number ?? p.code ?? ""),
      setId: p.set?._id ?? null,
      // picture URLs only – markets / prices are dropped here
      images: (p.images ?? []).map((i) => ({ low: i.medium ?? i.small ?? null, high: i.large ?? null }))[0] ?? null,
    }));
  }
  return { id: "apitcg", http, findCards };
}

/**
 * TCGAPI.dev (https://tcgapi.dev) – GET /v1/search?q=…&game=… with header X-API-Key; card objects carry image_url.
 * Status 9 Dec 2026: Free/Hobby/Starter are non-commercial; a shop needs Pro ($49.99/month) → disabled.
 */
export function tcgapi({ key, budget }) {
  const http = client({ name: "tcgapi", base: "https://api.tcgapi.dev", hosts: ["api.tcgapi.dev"], headers: { "X-API-Key": key }, budget });
  async function findCards({ game, name }) {
    const q = new URLSearchParams({ q: name, game, per_page: "25" });
    const { data } = await http.request(`/v1/search?${q}`);
    return (data?.data ?? []).map((c) => ({ extId: String(c.id), name: String(c.name ?? ""), number: String(c.number ?? ""), setName: c.set_name ?? null, image: c.image_url ?? null }));
  }
  return { id: "tcgapi", http, findCards };
}
