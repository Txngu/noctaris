// One-off export: GET https://api.pokewallet.io/sets → pokewallet_pokemon_sets.json (the response body byte for byte).
// Free plan, 1 request, counted in the shared PokéWallet budget when shop19.sql is installed.
// Writes nothing to the catalogue – only the usual request log line. The key comes from GitHub Secrets and is never printed.
import { writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const key = process.env.POKEWALLET_API_KEY;
if (!key) { console.error("GitHub secret POKEWALLET_API_KEY is missing."); process.exit(1); }
const db = process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } }) : null;

let ticket = null;
if (db) {
  const { data, error } = await db.rpc("pw_reserve", { p_purpose: "sync", p_endpoint: "/sets", p_game: "pokemon", p_kind: "json" });
  if (error && !/pw_reserve|does not exist|PGRST202/.test(error.message)) { console.error(`Budget check failed: ${error.message}`); process.exit(1); }
  if (!error && data == null) { console.error("Shared PokéWallet budget is used up for now – try again in an hour."); process.exit(1); }
  ticket = data ?? null;
}

const t0 = Date.now();
const res = await fetch("https://api.pokewallet.io/sets", { headers: { "X-API-Key": key, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(60_000) });
const body = Buffer.from(await res.arrayBuffer());
const n = (h) => (res.headers.get(h) == null ? null : Number(res.headers.get(h)));
if (db && ticket != null) await db.rpc("pw_finish", { p_id: ticket, p_status: res.status, p_ms: Date.now() - t0, p_hour_left: n("x-ratelimit-remaining-hour"), p_day_left: n("x-ratelimit-remaining-day"), p_error: res.ok ? null : `HTTP ${res.status}` });
if (!res.ok) { console.error(`PokéWallet answered HTTP ${res.status}`); process.exit(1); }

await writeFile("pokewallet_pokemon_sets.json", body); // unmodified response
const j = JSON.parse(body.toString("utf8"));
const list = Array.isArray(j) ? j : j.data ?? j.sets ?? [];
const langs = {};
for (const s of list) langs[s.language ?? "?"] = (langs[s.language ?? "?"] ?? 0) + 1;
console.log(`Saved ${body.length} bytes, ${list.length} sets. Languages: ${JSON.stringify(langs)}. Requests left this hour/day: ${n("x-ratelimit-remaining-hour")}/${n("x-ratelimit-remaining-day")}`);
