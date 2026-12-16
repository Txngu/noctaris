// PokéWallet queue (hourly, GitHub Actions). Free plan only: every request is reserved through the shared
// manager (pw_reserve), so this job, the picture job and any later job together never exceed 100/hour, 1,000/day.
//
// Each run: 1) check settings + key, 2) add missing tasks (no requests), 3) work the queue by priority until the
// shared budget says stop, 4) remember where each task stopped (cursor) – the next run continues there.
// Only identification data is kept (names, numbers, set codes, ids). Prices in responses are dropped unread.
import { db } from "../lib.mjs";
import { client, extOf, ProviderError } from "../providers/http.mjs";
import { pwGate } from "../providers/gate.mjs";

const BASE = "https://api.pokewallet.io";
// Documented paths (pokewallet.io/llms.txt, openapi.json, Dec 2026): Pokémon "/", One Piece "/op", others "/{code}".
export const PREFIX = { pokemon: "", onepiece: "/op", yugioh: "/ygo", magic: "/mtg", lorcana: "/lor", digimon: "/dgm", riftbound: "/rft" };
// Image endpoints documented for Pokémon (/images/:id) and the "/{code}" games – not for One Piece.
export const HAS_IMAGES = { pokemon: true, onepiece: false, yugioh: true, magic: true, lorcana: true, digimon: true, riftbound: true };
const BUCKET = "card-images";

export const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
// Card number for comparing: "025/165" ≡ "25"; prefixes stay ("TG01" ≠ "01"); "OP01-001" keeps its set part as is.
// the one shared number rule (same as the Excel import, card linking and SQL card_number_key)
import { numberKey } from "../../src/shared/cardNumber.mjs";
export const nnum = (s) => numberKey(s) ?? "";
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
export function pwDate(s) {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(String(s))) return String(s).slice(0, 10);
  const m = String(s).match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})/);
  const mo = m && MONTHS[m[2].toLowerCase()];
  return mo ? `${m[3]}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}
const LANG = { eng: "en", en: "en", jap: "ja", jpn: "ja", ja: "ja", kor: "ko", ko: "ko", chi: "zh", chn: "zh", zh: "zh" };

/** Normalised set row from any game's /sets list (shape documented as the same for all games). */
export function parseSet(game, s) {
  return {
    game, pw_set_id: String(s.set_id ?? s.id ?? s.set_code ?? ""), set_code: s.set_code ?? s.code ?? null,
    name: String(s.name ?? "").replace(/^[A-Za-z0-9.\-]+:\s*/, "").trim() || String(s.name ?? ""),
    language: s.language ?? null, release_date: pwDate(s.release_date),
    card_count: s.card_count ?? s.total_cards ?? null, number_count: s.number_count ?? null, sealed_count: s.sealed_count ?? null,
  };
}
/** Normalised card row (identification only – prices are not read). */
/** "Radiant Charizard - 011/071" → "Radiant Charizard" (number lives in its own field). */
export const cleanCardName = (s) => String(s ?? "").replace(/\s+-\s+[A-Za-z]*\d+[a-z]?(\/[A-Za-z]*\d+)?\s*$/, "").replace(/\s+\((?:Secret|Full Art|Alternate Art|Holo|Reverse Holo)\)\s*$/i, "").trim();
/** "011/071" → "011"; "TG01/TG30" → "TG01"; "SWSH180" stays. */
export const printedNumber = (s) => String(s ?? "").split("/")[0].trim();

export function parseCard(game, pwSetId, c) {
  const i = c.card_info ?? c;
  return {
    game, pw_id: String(c.id ?? i.id), pw_set_id: pwSetId, number: i.card_number != null ? String(i.card_number) : null,
    name: String(i.name ?? "").slice(0, 200), rarity: i.rarity ?? null, card_type: i.card_type ?? null,
    product_type: String(i.product_type ?? "card").toLowerCase() || "card", lang: i.language ?? null,
  };
}

/** Our set ↔ PokéWallet set: same code (or our alias) and compatible language; else exact name. Unsure → ambiguous. */
export function matchSet(pw, ours, aliases) {
  const lang = LANG[String(pw.language ?? "eng").toLowerCase()] ?? "en";
  // Language-strict: Japanese ↔ Japanese, Chinese ↔ Chinese, Korean ↔ Korean, English ↔ our EU sets.
  // (Before: Chinese PokéWallet sets were compared with our English sets.)
  const pool = ours.filter((s) => (pw.game !== "pokemon") ||
    (lang === "ja" ? s.lang === "ja" : lang === "zh" ? s.region === "as" && String(s.lang).startsWith("zh") : lang === "ko" ? s.lang === "ko" : s.region === "eu"));
  const code = norm(pw.set_code);
  let c = code ? pool.filter((s) => [s.code, s.external_id].some((x) => x && norm(x) === code)) : [];
  if (!c.length && code) { const ids = new Set(aliases.filter((a) => a.alias_norm === code).map((a) => a.set_id)); c = pool.filter((s) => ids.has(s.id)); }
  if (!c.length) c = pool.filter((s) => [s.name, s.name_noctaris].some((x) => x && norm(x) === norm(pw.name)));
  if (c.length > 1 && pw.release_date) { const d = c.filter((s) => s.release_date && Math.abs(new Date(s.release_date) - new Date(pw.release_date)) < 46 * 864e5); if (d.length) c = d; }
  if (c.length === 1) return { set_id: c[0].id, match_status: "matched" };
  return { set_id: null, match_status: c.length > 1 ? "ambiguous" : "none" };
}

async function all(table, select, apply = (q) => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await apply(db.from(table).select(select)).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

// ── Tasks (no requests) ───────────────────────────────────────────────────
async function addTask(t) {
  const { error } = await db.from("pw_tasks").insert(t);
  if (error && !/duplicate|unique/i.test(error.message)) throw new Error(`task: ${error.message}`);
}

export async function seed(settings, log) {
  const P = settings.priorities ?? {};
  const pr = (k, d) => Math.min(4, Math.max(1, Number(P[k] ?? d)));
  const games = settings.games ?? [];
  // 1. set lists (one request per game) – when missing or older than the metadata cache time
  const sets = await all("pw_sets", "game,pw_set_id,set_code,set_id,match_status,cards_synced_at,checked_at");
  for (const g of games) {
    const mine = sets.filter((s) => s.game === g);
    const newest = mine.reduce((a, s) => Math.max(a, new Date(s.checked_at).getTime()), 0);
    if (!mine.length || (settings.sync_new_sets && Date.now() - newest > settings.meta_days * 864e5))
      await addTask({ type: "sets", game: g, ref: "", label: `${g}: list of sets`, priority: pr("sets", 2), est_requests: 1 });
  }
  // 2. cards of sets with stocked products (unlinked first), then matched sets, then the rest of the catalogue
  const stock = await all("products", "set_code,set_name,game,card_id", (q) => q.eq("kind", "single").eq("status", "active").gt("stock", 0));
  const unlinkedCodes = new Set(stock.filter((p) => !p.card_id).map((p) => `${p.game}|${norm(p.set_code)}`));
  const stockedCodes = new Set(stock.map((p) => `${p.game}|${norm(p.set_code)}`));
  let added = 0;
  for (const s of sets) {
    if (!games.includes(s.game) || s.cards_synced_at) continue;
    const k = `${s.game}|${norm(s.set_code)}`;
    const priority = unlinkedCodes.has(k) ? pr("stock_unlinked", 1) : stockedCodes.has(k) ? pr("stock_no_image", 1) : s.set_id ? pr("set_cards", 3) : pr("catalogue", 4);
    await addTask({ type: "set_cards", game: s.game, ref: s.pw_set_id, label: `${s.game}: cards of ${s.set_code ?? s.pw_set_id}`, priority, est_requests: 2 });
    added++;
  }
  // 2b. sets whose cards were loaded before the set was mapped to ours: complete from the stored rows (0 requests)
  for (const s of sets) {
    if (!games.includes(s.game) || !s.cards_synced_at || !s.set_id) continue;
    const { count } = await db.from("pw_cards").select("pw_id", { count: "exact", head: true }).eq("game", s.game).eq("pw_set_id", s.pw_set_id).eq("product_type", "card").is("card_id", null).not("number", "is", null);
    if (count) { const n = await completeFromStored(s).catch((e) => { log?.(`complete ${s.set_code}: ${e.message}`); return 0; }); if (n) log?.(`${s.set_code ?? s.pw_set_id}: ${n} cards added from stored PokéWallet data`); }
  }
  // 3. sealed pictures for shop products linked to a PokéWallet sealed product, while the product has no picture
  if (settings.sync_sealed) {
    const sealed = await all("pw_cards", "game,pw_id,product_id,name", (q) => q.neq("product_type", "card").not("product_id", "is", null).neq("image_status", "stored"));
    for (const x of sealed) if (HAS_IMAGES[x.game]) await addTask({ type: "sealed_image", game: x.game, ref: x.pw_id, label: `Picture: ${x.name}`, priority: pr("sealed", 2), est_requests: 1 });
  }
  log(`queue: ${added} set card lists checked`);
}

// ── Workers (requests through the shared gate) ────────────────────────────
function api(key, game) {
  return client({ name: "pokewallet", base: BASE, hosts: ["api.pokewallet.io"], headers: { "X-API-Key": key }, budget: 1e9, gate: pwGate("sync"), game });
}

async function runSets(t, key) {
  const http = api(key, t.game);
  const { data } = await http.request(`${PREFIX[t.game]}/sets`);
  const list = (data?.data ?? data?.sets ?? data ?? []).map((s) => parseSet(t.game, s)).filter((s) => s.pw_set_id);
  if (!Array.isArray(list) || !list.length) throw new ProviderError(404, "no sets returned for this game");
  const ours = await all("tcg_sets", "id,region,lang,code,external_id,name,name_noctaris,release_date", (q) => q.eq("game", t.game));
  const aliases = await all("set_aliases", "alias_norm,set_id", (q) => q.eq("game", t.game));
  const old = new Map((await all("pw_sets", "pw_set_id,match_status,set_id", (q) => q.eq("game", t.game))).map((s) => [s.pw_set_id, s]));
  const rows = list.map((s) => {
    const prev = old.get(s.pw_set_id);
    // manual matches made in the admin are never overwritten
    const m = prev?.match_status === "manual" ? { set_id: prev.set_id, match_status: "manual" } : matchSet(s, ours, aliases);
    return { ...s, ...m, checked_at: new Date().toISOString() };
  });
  // Pokémon sets our card database does not have (e.g. Chinese "Pokemon 151" 151C, Gem Pack CBB2C/CBB3C) but our
  // products use – same set code AND same language group: create the set, the set_cards job then adds its cards + pictures.
  let created = 0;
  if (t.game === "pokemon") {
    const prods = await all("products", "set_code,card_language", (q) => q.eq("game", "pokemon").in("kind", ["single", "graded"]).neq("status", "archived"));
    const grp = (l) => { const v = String(l ?? "").toUpperCase(); return v === "JP" || v === "JA" ? "ja" : v.startsWith("ZH") ? "zh" : v === "KO" ? "ko" : "en"; };
    const used = new Set(prods.filter((p) => p.set_code).map((p) => `${grp(p.card_language)}|${norm(p.set_code)}`));
    for (const r of rows) {
      const lang = LANG[String(r.language ?? "eng").toLowerCase()] ?? "en";
      if (r.set_id || r.match_status === "ambiguous" || !r.set_code || !used.has(`${lang}|${norm(r.set_code)}`)) continue;
      const set = {
        game: "pokemon", region: lang === "en" ? "eu" : "as", lang: lang === "zh" ? "zh-cn" : lang,
        external_id: lang === "en" ? `pw-${r.pw_set_id}` : r.set_code, code: lang === "en" ? r.set_code : null,
        name: r.name || r.set_code, card_count_total: r.card_count ?? null, release_date: r.release_date ?? null,
      };
      const { data: made, error } = await db.from("tcg_sets").upsert(set, { onConflict: "game,region,lang,external_id" }).select("id").single();
      if (error) { console.log(`  could not create set ${r.set_code}: ${error.message}`); continue; }
      r.set_id = made.id; r.match_status = "matched"; created++;
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("pw_sets").upsert(rows.slice(i, i + 500), { onConflict: "game,pw_set_id" });
    if (error) throw new Error(`pw_sets: ${error.message}`);
  }
  return { done: true, note: `${rows.length} sets, ${rows.filter((r) => r.set_id).length} matched${created ? `, ${created} new sets created for your products` : ""}` };
}

// Pokémon of a card name (English names of the Pokédex) – only to CHECK a match, never to find one.
let dexNames = null;
async function speciesOf(name) {
  if (!dexNames) {
    const rows = await all("pokemon_names", "dex,en").catch(() => []);
    dexNames = rows.filter((r) => r.en).map((r) => [` ${String(r.en).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `, Number(r.dex)]).sort((a, b) => b[0].length - a[0].length);
  }
  const t = ` ${String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const hit = dexNames.find(([n]) => t.includes(n));
  return hit ? [hit[1]] : [];
}
/** PokéWallet card ↔ our card with the same number: different Pokémon → no link, "Sources disagree" for the admin. */
async function checkAgree(set, rows, ourCards) {
  const byId = new Map(ourCards.map((c) => [c.id, c]));
  const conflicts = [];
  for (const c of rows) {
    if (!c.card_id || c.product_type !== "card") continue;
    const mine = byId.get(c.card_id);
    const a = new Set((mine?.details?.dex_id ?? []).map(Number));
    const b = await speciesOf(c.name);
    if (a.size && b.length && !b.some((x) => a.has(x))) {
      conflicts.push({ provider: "pokewallet", set_id: set.set_id, number_key: nnum(c.number), card_id: c.card_id, our_name: mine.names?.en ?? mine.name, provider_name: c.name, external_id: c.pw_id });
      c.card_id = null;
    }
  }
  if (conflicts.length) await db.from("source_conflicts").upsert(conflicts, { onConflict: "provider,set_id,number_key", ignoreDuplicates: true }).then(() => null, () => null);
}

/** Cards loaded BEFORE the set was mapped: fill in from what we already stored – no PokéWallet request needed. */
async function completeFromStored(set) {
  const stored = await all("pw_cards", "*", (q) => q.eq("game", set.game).eq("pw_set_id", set.pw_set_id).eq("product_type", "card").is("card_id", null));
  if (!stored.length) return 0;
  return completeSet(set, stored);
}

/** Cards PokéWallet has but our database not: add them (never replacing anything), then link the stored rows. */
async function completeSet(set, rows) {
  const ourCards = await all("tcg_cards", "id,number,name,names,details", (q) => q.eq("set_id", set.set_id));
  const byNum = new Map();
  for (const c of ourCards) { const k = nnum(c.number); byNum.set(k, byNum.has(k) ? null : c.id); }
  for (const c of rows) if (!c.card_id) c.card_id = byNum.get(nnum(c.number)) ?? null;
  await checkAgree(set, rows, ourCards);
  let created = 0;
  if (set.game === "pokemon") {
    const missing = rows.filter((c) => !c.card_id && c.number && !byNum.has(nnum(c.number)));
    if (missing.length) {
      const add = missing.map((c) => ({
        external_id: c.pw_id, number: printedNumber(c.number), number_sort: Number((String(c.number).match(/\d+/) ?? ["0"])[0]) || null,
        name: cleanCardName(c.name), names: { en: cleanCardName(c.name) }, rarity: c.rarity, details: { pokewallet_id: c.pw_id },
      }));
      // same function as the admin and CardCorpus use: one number = one card, nothing replaced
      const { data: n, error } = await db.rpc("catalog_add_cards", { p_set: set.set_id, p_provider: "pw", p_cards: add });
      if (error) throw new Error(`catalog_add_cards: ${error.message}`);
      created = Number(n ?? 0);
      const made = await all("tcg_cards", "id,number", (q) => q.eq("set_id", set.set_id));
      for (const m of made) { const k = nnum(m.number); if (!byNum.has(k) || byNum.get(k) == null) byNum.set(k, m.id); }
      for (const c of missing) c.card_id = byNum.get(nnum(c.number)) ?? null;
      const maps = missing.filter((c) => c.card_id).map((c) => ({ card_id: c.card_id, provider: "pokewallet", image_lang: "", match_status: "matched", external_set_id: set.pw_set_id, external_id: c.pw_id, checked_at: new Date().toISOString() }));
      if (maps.length) await db.from("card_image_map").upsert(maps, { onConflict: "card_id,provider,image_lang", ignoreDuplicates: true });
    }
  }
  const linked = rows.filter((c) => c.card_id);
  for (const c of linked) await db.from("pw_cards").update({ card_id: c.card_id }).eq("game", set.game).eq("pw_id", c.pw_id);
  return created;
}

async function runSetCards(t, key) {
  const http = api(key, t.game);
  const { data: set } = await db.from("pw_sets").select("*").eq("game", t.game).eq("pw_set_id", t.ref).maybeSingle();
  if (!set) throw new ProviderError(404, "set unknown – run the set list first");
  let page = Number(t.cursor?.page ?? 1);
  let pages = Number(t.cursor?.pages ?? 0);
  let used = 0;
  const ourCards = set.set_id ? await all("tcg_cards", "id,number", (q) => q.eq("set_id", set.set_id)) : [];
  const byNum = new Map();
  for (const c of ourCards) { const k = nnum(c.number); byNum.set(k, byNum.has(k) ? null : c.id); } // two cards, one number → no auto link
  for (;;) {
    const r = await http.request(`${PREFIX[t.game]}/sets/${encodeURIComponent(set.pw_set_id)}?page=${page}&limit=200`).catch((e) => ({ err: e }));
    if (r.err) { await save(t, { page, pages }, used, pages ? Math.round(((page - 1) / pages) * 100) : 0); throw r.err; }
    used++;
    const d = r.data ?? {};
    const list = d.cards ?? d.data?.cards ?? d.data ?? [];
    const rows = list.map((c) => parseCard(t.game, set.pw_set_id, c)).filter((c) => c.pw_id);
    // the translation table first: a card we already know keeps its link (ids, not names or numbers, are compared)
    const known = new Map((await all("pw_cards", "pw_id,card_id", (q) => q.eq("game", t.game).eq("pw_set_id", set.pw_set_id).not("card_id", "is", null))).map((x) => [x.pw_id, x.card_id]));
    for (const c of rows) if (c.product_type === "card" && set.set_id) c.card_id = known.get(c.pw_id) ?? byNum.get(nnum(c.number)) ?? null;
    if (set.set_id && t.game === "pokemon") t.created = (t.created ?? 0) + await completeSet(set, rows.filter((c) => c.product_type === "card"));
    if (rows.length) {
      const { error } = await db.from("pw_cards").upsert(rows.map((c) => ({ ...c, synced_at: new Date().toISOString() })), { onConflict: "game,pw_id", ignoreDuplicates: false });
      if (error) throw new Error(`pw_cards: ${error.message}`);
    }
    pages = Number(d.pagination?.total_pages ?? pages ?? 1) || 1;
    if (page >= pages || !list.length) break;
    page++;
    await save(t, { page, pages }, used, Math.round(((page - 1) / pages) * 100));
    used = 0;
  }
  await db.from("pw_sets").update({ cards_synced_at: new Date().toISOString() }).eq("game", t.game).eq("pw_set_id", set.pw_set_id);
  return { done: true, used, note: `${pages} page(s)${t.created ? `, ${t.created} new card(s) added to the catalogue` : ""}` };
}

async function runSealedImage(t, key) {
  const http = api(key, t.game);
  const { data: x } = await db.from("pw_cards").select("*").eq("game", t.game).eq("pw_id", t.ref).maybeSingle();
  if (!x?.product_id) return { done: true, note: "no shop product linked" };
  const { data: p } = await db.from("products").select("id,images").eq("id", x.product_id).maybeSingle();
  if (!p) return { done: true, note: "product deleted" };
  if ((p.images ?? []).length) { await db.from("pw_cards").update({ image_status: "stored" }).eq("game", t.game).eq("pw_id", t.ref); return { done: true, note: "product already has pictures – kept" }; }
  let img;
  try { img = await http.request(`${PREFIX[t.game]}/images/${encodeURIComponent(x.pw_id)}?size=high`, { kind: "image" }); }
  catch (e) { if (e.status === 404) { await db.from("pw_cards").update({ image_status: "missing" }).eq("game", t.game).eq("pw_id", t.ref); return { done: true, note: "PokéWallet has no picture" }; } throw e; }
  const path = `pokewallet/sealed/${t.game}/${x.pw_id}.${extOf(img.type)}`;
  const { error } = await db.storage.from(BUCKET).upload(path, img.data, { contentType: img.type, upsert: true, cacheControl: "31536000" });
  if (error) throw new Error(`storage: ${error.message}`);
  const url = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  // only if the product still has no picture (manual uploads are never replaced)
  await db.from("products").update({ images: [url] }).eq("id", p.id).eq("images", "{}");
  await db.from("pw_cards").update({ image_status: "stored" }).eq("game", t.game).eq("pw_id", t.ref);
  return { done: true, used: 1, note: "picture stored" };
}

async function save(t, cursor, used, progress) {
  t.used_requests += used;
  await db.from("pw_tasks").update({ cursor, used_requests: t.used_requests, progress: Math.min(99, progress) }).eq("id", t.id);
}

const RUNNERS = { sets: runSets, set_cards: runSetCards, sealed_image: runSealedImage };

export async function work(settings, key, log) {
  const now = new Date().toISOString();
  const { data: tasks, error } = await db.from("pw_tasks").select("*")
    .in("status", ["pending", "waiting_limit", "running", "failed"])
    .or(`next_retry.is.null,next_retry.lte.${now}`)
    .order("priority").order("created_at").limit(200);
  if (error) throw new Error(`pw_tasks: ${error.message}`);
  let done = 0, stopped = false;
  for (const t of tasks ?? []) {
    if (t.status === "failed" && t.attempts >= settings.max_attempts) continue;
    if (!settings.games.includes(t.game) || !RUNNERS[t.type]) continue;
    await db.from("pw_tasks").update({ status: "running", last_attempt: new Date().toISOString(), attempts: t.attempts + 1 }).eq("id", t.id);
    try {
      const r = await RUNNERS[t.type](t, key);
      await db.from("pw_tasks").update({ status: "done", progress: 100, used_requests: t.used_requests + (r.used ?? 1), error: r.note ?? null, next_retry: null }).eq("id", t.id);
      done++;
    } catch (e) {
      const limit = e instanceof ProviderError && e.status === 429;
      const keyBad = e instanceof ProviderError && (e.status === 401 || e.status === 403);
      const notThere = e instanceof ProviderError && e.status === 404;
      await db.from("pw_tasks").update({
        status: limit ? "waiting_limit" : notThere ? "review" : "failed",
        error: String(e.message).slice(0, 300),
        next_retry: limit ? null : new Date(Date.now() + settings.retry_hours * 2 ** Math.min(t.attempts, 4) * 36e5).toISOString(),
      }).eq("id", t.id);
      if (keyBad) { await db.from("pw_state").update({ key_status: "invalid" }).eq("id", 1); stopped = true; break; }
      if (limit) { stopped = true; log("budget reached – the next run continues"); break; }
      log(`task ${t.id} (${t.type} ${t.game} ${t.ref}) ${notThere ? "not found at PokéWallet – waiting for review" : `failed: ${e.message}`}`);
    }
  }
  return { done, stopped };
}

export async function sync(log) {
  const { data: settings } = await db.from("pw_settings").select("*").eq("id", 1).maybeSingle();
  if (!settings) { log("run supabase/shop19.sql first"); return { sets: 0, cards: 0, prices: 0 }; }
  const note = async (n) => db.from("pw_state").update({ last_run_at: new Date().toISOString(), last_run_note: n }).eq("id", 1);
  if (!settings.auto_sync || settings.paused) { log("paused in Admin → PokéWallet API"); await note("paused"); return { sets: 0, cards: 0, prices: 0 }; }
  const { data: st } = await db.from("pw_state").select("last_run_at").eq("id", 1).maybeSingle();
  if (st?.last_run_at && Date.now() - new Date(st.last_run_at).getTime() < (settings.interval_min - 5) * 6e4 && !process.env.PW_FORCE) {
    log(`interval ${settings.interval_min} min not over yet`);
    return { sets: 0, cards: 0, prices: 0 };
  }
  const key = process.env.POKEWALLET_API_KEY;
  if (!key) { await db.from("pw_state").update({ key_status: "missing" }).eq("id", 1); await note("no API key secret"); log("No POKEWALLET_API_KEY secret"); return { sets: 0, cards: 0, prices: 0 }; }
  await seed(settings, log);
  const r = await work(settings, key, log);
  await db.rpc("pw_cleanup");
  await note(`${r.done} task(s) done${r.stopped ? ", stopped at the budget" : ""}`);
  log(`${r.done} task(s) done`);
  return { sets: 0, cards: r.done, prices: 0 };
}
