// Safe HTTP for image providers: only approved hosts, no redirects to other hosts, size + type limits,
// rate-limit headers read, bounded retries. Keys are passed in by the caller from environment variables
// (GitHub Secrets) and are never logged.

const MAX_JSON = 15 * 1024 * 1024;
const MAX_IMAGE = 4 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export class ProviderError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

/**
 * One provider client with its own host allowlist, budget and quota tracking.
 * `gate` (optional): the shared PokéWallet request manager – every request is reserved in the database first
 * (pw_reserve) and its result logged (pw_finish), so all jobs together stay inside the free plan.
 */
export function client({ name, base, hosts, headers, budget, gate = null, game = null }) {
  const state = { used: 0, budget, hourLeft: null, dayLeft: null, reset: null, stop: false, lastStatus: null };

  const readQuota = (res) => {
    const h = (k) => res.headers.get(k);
    const n = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
    state.hourLeft = n(h("x-ratelimit-remaining-hour")) ?? state.hourLeft;
    state.dayLeft = n(h("x-ratelimit-remaining-day")) ?? n(h("x-ratelimit-remaining")) ?? state.dayLeft;
    state.reset = h("x-ratelimit-reset") ?? h("retry-after") ?? state.reset;
    // Leave a small reserve; never push a provider to its limit.
    if ((state.hourLeft != null && state.hourLeft <= 2) || (state.dayLeft != null && state.dayLeft <= 5)) state.stop = true;
  };

  async function request(path, { kind = "json", tries = 3, game: g = game } = {}) {
    if (state.stop) throw new ProviderError(429, "quota reserve reached – stopping for now");
    if (state.used >= state.budget) throw new ProviderError(429, "run budget used up – stopping for now");
    const url = new URL(path, base);
    if (!hosts.includes(url.host) || url.protocol !== "https:") throw new ProviderError(400, `host not allowed: ${url.host}`);
    for (let attempt = 1; ; attempt++) {
      // Shared budget: no reservation → stop (the next hourly run continues).
      const ticket = gate ? await gate.reserve(url.pathname, kind, g) : null;
      if (gate && ticket == null) { state.stop = true; throw new ProviderError(429, "shared PokéWallet budget used up – waiting for the next hour"); }
      state.used++;
      let res;
      const t0 = Date.now();
      try {
        res = await fetch(url, { headers: { "User-Agent": "NoctarisImageSync/1.0", ...headers }, redirect: "manual", signal: AbortSignal.timeout(30_000) });
      } catch (e) {
        if (gate) await gate.finish(ticket, 0, Date.now() - t0, null, null, `network: ${e.message}`);
        if (attempt < tries) { await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt)); continue; }
        throw new ProviderError(0, `network: ${e.message}`);
      }
      readQuota(res);
      if (gate) await gate.finish(ticket, res.status, Date.now() - t0, state.hourLeft, state.dayLeft, res.ok ? null : `HTTP ${res.status}`);
      if (res.status === 503 && res.headers.get("retry-after") && Number(res.headers.get("retry-after")) <= 30 && attempt < tries) { await new Promise((r) => setTimeout(r, Number(res.headers.get("retry-after")) * 1000)); continue; }
      if (res.status === 401 || res.status === 403) { state.stop = true; throw new ProviderError(res.status, "API key missing or invalid"); }
      state.lastStatus = res.status;
      if (res.status >= 300 && res.status < 400) throw new ProviderError(res.status, "redirect refused");
      if (res.status === 429) { state.stop = true; throw new ProviderError(429, "rate limit reached"); }
      if (res.status >= 500 && attempt < tries) { await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt)); continue; }
      if (!res.ok) {
        let msg = `${res.status}`;
        let body = null;
        try { body = await res.json(); msg = `${res.status} ${String(body?.error ?? body?.message ?? "").slice(0, 120)}`; } catch { /* not json */ }
        throw new ProviderError(res.status, msg, { body });
      }
      const len = Number(res.headers.get("content-length") ?? 0);
      if (kind === "json") {
        if (len > MAX_JSON) throw new ProviderError(413, "response too large");
        return { data: await res.json(), headers: res.headers };
      }
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!IMAGE_TYPES.includes(type)) throw new ProviderError(415, `not an image (${type || "no type"})`);
      if (len > MAX_IMAGE) throw new ProviderError(413, "image too large");
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_IMAGE) throw new ProviderError(413, "image too large");
      if (buf.length < 200) throw new ProviderError(422, "image empty");
      return { data: buf, type, headers: res.headers };
    }
  }
  return { request, state, name };
}

export const extOf = (type) => (type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg");
