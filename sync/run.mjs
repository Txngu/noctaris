// Card sync runner.  Usage: node sync/run.mjs [pokemon magic yugioh onepiece lorcana digimon riftbound]
// No arguments = all sources. One failing source never stops the others.
import { db } from "./lib.mjs";

const ALL = ["pokemon", "yugioh", "onepiece", "magic", "riftbound"]; // Lorcana and Digimon removed (Dec 2026)
const EXTRA = ["images", "names", "pokedex", "pictures", "pwqueue", "cardcorpus"];
// Sources that are not PokéWallet – they stop when "legacy sources" is switched off in Admin → PokéWallet API → Settings.
const LEGACY = [...ALL, "images", "names", "pokedex"];
const wanted = process.argv.slice(2).filter((s) => ALL.includes(s) || EXTRA.includes(s));
// Full run: every game + the small Pokédex name list (for searching in German/French).
const sources = wanted.length ? wanted : [...ALL, "pokedex"];
// Second image sources for Pokémon cards without image – always right after a Pokémon sync.
if (sources.includes("pokemon") && !sources.includes("images")) sources.push("images");
// CardCorpus (2nd Pokémon source): compare + fill approved gaps – right after a Pokémon sync.
if (sources.includes("pokemon") && !sources.includes("cardcorpus")) sources.push("cardcorpus");
// Official English names for Japanese/Asian cards – also right after a Pokémon sync.
if (sources.includes("pokemon") && !sources.includes("names")) sources.push("names");
const { data: pws } = await db.from("pw_settings").select("legacy_sources").eq("id", 1).maybeSingle();
if (pws && pws.legacy_sources === false) {
  const skipped = sources.filter((s) => LEGACY.includes(s));
  if (skipped.length) console.log(`Legacy sources switched off – skipping: ${skipped.join(", ")}`);
  for (const s of skipped) sources.splice(sources.indexOf(s), 1);
}
let failed = 0;

for (const name of sources) {
  const started = Date.now();
  const { data: run } = await db.from("tcg_sync_runs").insert({ source: name }).select("id").single();
  const log = (msg) => console.log(`[${name}] ${msg}`);
  try {
    const mod = await import(`./sources/${name}.mjs`);
    const r = await mod.sync(log);
    const msg = `${r.sets ?? "?"} sets, ${r.cards} cards, ${r.prices} prices in ${Math.round((Date.now() - started) / 1000)} s`;
    log(`done – ${msg}`);
    await db.from("tcg_sync_runs").update({ finished_at: new Date().toISOString(), ok: true, message: msg }).eq("id", run?.id);
  } catch (e) {
    failed++;
    console.error(`[${name}] FAILED: ${e.stack || e}`);
    await db
      .from("tcg_sync_runs")
      .update({ finished_at: new Date().toISOString(), ok: false, message: String(e.message || e).slice(0, 500) })
      .eq("id", run?.id);
  }
}

if (sources.some((s) => ALL.includes(s) || s === "images" || s === "names")) {
  const { error } = await db.rpc("tcg_after_sync");
  if (error) console.error("after_sync failed:", error.message);
  // English names for Asian sets (checked list from shop6.sql) – also for newly synced sets/languages.
  const { error: e2 } = await db.rpc("apply_as_set_names");
  if (e2) console.error("apply_as_set_names failed:", e2.message);
}
process.exit(sources.length && failed === sources.length ? 1 : 0);
