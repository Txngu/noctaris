// Shared helpers for the card sync job (runs in GitHub Actions, Node 22).
import { createClient } from "@supabase/supabase-js";

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SECRET_KEY; // sb_secret_… — only ever set as a GitHub secret
if (!URL || !KEY) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set");

export const db = createClient(URL, KEY, { auth: { persistSession: false } });
const UA = "NoctarisCardSync/1.0 (+https://github.com)";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * GET JSON with polite retries: backs off on 429/5xx, gives up on other 4xx.
 * Returns null for 404 so a missing page never crashes a whole source.
 */
export async function getJson(url, { delay = 0, tries = 4 } = {}) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    if (delay) await sleep(delay);
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
    } catch (e) {
      if (attempt === tries) throw e;
      await sleep(1000 * attempt * attempt);
      continue;
    }
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 2000 * attempt * attempt;
      console.warn(`  ${res.status} on ${url} – waiting ${wait} ms`);
      await sleep(wait);
      continue;
    }
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  throw new Error(`Gave up on ${url}`);
}

/** Plain-text download (CSV). Returns null if it fails, so callers can skip instead of guessing. */
export async function getText(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (res.ok) return res.text();
      if (res.status === 404) return null;
    } catch {
      /* retry */
    }
    await sleep(1500 * attempt);
  }
  console.warn(`  could not download ${url}`);
  return null;
}

/** Run fn over items with at most `n` in flight. */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

export function numberSort(num) {
  if (num == null) return null;
  const m = String(num).match(/(\d+)(?!.*\d)/); // last group of digits: "LOB-EN001" → 1, "199" → 199
  return m ? Number(m[1]) : null;
}

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));
const round2 = (n) => (n == null || Number.isNaN(Number(n)) ? null : Math.round(Number(n) * 100) / 100);
export const num = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

export async function upsertSet(set) {
  const { data, error } = await db.rpc("tcg_upsert_set", { p: clean(set) });
  if (error) throw new Error(`set ${set.external_id}: ${error.message}`);
  return data;
}

/** Upsert cards of one set in batches. Returns Map external_id → card id. */
export async function upsertCards(setId, input) {
  // Same printing listed twice by a source → keep one (Postgres can't update a row twice in one statement).
  const cards = [...new Map(input.map((c) => [c.external_id, c])).values()];
  const ids = new Map();
  for (let i = 0; i < cards.length; i += 400) {
    const batch = cards.slice(i, i + 400).map(clean);
    const { data, error } = await db.rpc("tcg_upsert_cards", { p_set: setId, p: batch });
    if (error) throw new Error(`cards of set ${setId}: ${error.message}`);
    for (const r of data) ids.set(r.external_id, r.id);
  }
  return ids;
}

/** Price rows: { card_id, source, eur_market, … }. Values are rounded to cents. */
export async function upsertPrices(input) {
  // Owner decision (10 Dec 2026): no external market prices are stored or shown. Nothing is sent.
  if (input) return 0;
  const rows = [...new Map(input.filter((r) => r && r.card_id).map((r) => [r.card_id, r])).values()];
  let n = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500).map((r) =>
      clean({
        ...r,
        eur_market: round2(r.eur_market),
        eur_low: round2(r.eur_low),
        eur_avg: round2(r.eur_avg),
        eur_foil: round2(r.eur_foil),
        original_market: round2(r.original_market),
      }),
    );
    const { data, error } = await db.rpc("tcg_upsert_prices", { p: batch });
    if (error) throw new Error(`prices: ${error.message}`);
    n += data ?? 0;
  }
  return n;
}

/** Existing cards of a set (to skip detail requests for cards we already know). */
export async function existingCards(setId) {
  const known = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("tcg_cards").select("external_id,rarity,category,details").eq("set_id", setId).range(from, from + 999);
    if (error) throw error;
    for (const r of data) known.set(r.external_id, r);
    if (data.length < 1000) break;
  }
  return known;
}

/**
 * USD → EUR from the European Central Bank (via Frankfurter, free, no key).
 * Returns null if unavailable – then converted prices are skipped, never guessed.
 */
let fxCache;
export async function usdToEur() {
  if (fxCache !== undefined) return fxCache;
  for (const url of ["https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR", "https://api.frankfurter.app/latest?from=USD&to=EUR"]) {
    try {
      const d = await getJson(url, { tries: 2 });
      if (d?.rates?.EUR) return (fxCache = { rate: d.rates.EUR, date: d.date });
    } catch {
      /* try next */
    }
  }
  console.warn("  No USD→EUR rate available – converted prices skipped this run");
  return (fxCache = null);
}
