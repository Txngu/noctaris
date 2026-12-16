// Picture providers (pictures only – never prices). Runs every 3 hours with a small budget (free API limits).
//
// What it does, in this order (most useful first, so the daily budget goes where customers look):
//  1. Matches our Pokémon sets to the provider's sets (one request for all sets) – unsure → "ambiguous" for the admin.
//  2. Set logos that are still missing → downloaded once into our storage, tcg_sets.logo_url filled.
//  3. Cards we have IN STOCK: missing or borrowed (other-language) picture → own picture, low + high.
//  4. Cards we have in stock in German/French/Italian/Spanish/Portuguese → the localized picture, if one exists.
//  5. Other cards still without any picture.
// Never replaced: pictures uploaded in the admin (image_admin / logo_admin), locked mappings, existing correct pictures.
// Ambiguous matches are never used – they wait in Admin → Card pictures for a person to pick the right one.
import { db } from "../lib.mjs";
import { pokewallet } from "../providers/pokewallet.mjs";
import { extOf, ProviderError } from "../providers/http.mjs";
import { pwGate } from "../providers/gate.mjs";

const BUCKET = "card-images";
const RETRY_DAYS = 30; // "not found" is asked again after 30 days, not every run
const BUDGET = Number(process.env.PICTURE_BUDGET ?? 90); // requests per run (free plan: 100/hour)
const STORAGE_MB = Number(process.env.PICTURE_STORAGE_MB ?? 400); // cap for pictures stored by this step
const LOCAL = ["de", "fr", "it", "es", "pt"];

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
const nnum = (s) => String(s ?? "").split("/")[0].toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^([a-z]*)0+(?=\d)/, "$1");
const days = (a, b) => (a && b ? Math.abs(new Date(a) - new Date(b)) / 864e5 : null);
const old = (iso) => !iso || Date.now() - new Date(iso).getTime() > RETRY_DAYS * 864e5;
// "Pikachu - 025/165 (Poke Ball Pattern)" → base name "pikachu"; special printings are recognised by the brackets.
const baseName = (n) => norm(String(n).replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+-\s+[\w/]+\s*$/, ""));
// A printing with something in brackets is a special one (Poké Ball Pattern, Stamp, Staff, …); the base printing has none.
const special = (n) => /\([^)]*\)/.test(n);

async function store(path, buf, type) {
  const { error } = await db.storage.from(BUCKET).upload(path, buf, { contentType: type, upsert: true, cacheControl: "31536000" });
  if (error) throw new Error(`storage: ${error.message}`);
  return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

async function storedMb(provider) {
  const sum = async (table) => {
    let total = 0;
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from(table).select("bytes").eq("provider", provider).gt("bytes", 0).range(from, from + 999);
      total += (data ?? []).reduce((a, r) => a + (r.bytes ?? 0), 0);
      if (!data || data.length < 1000) break;
    }
    return total;
  };
  return ((await sum("card_image_map")) + (await sum("set_image_map"))) / 1048576;
}

/** Our set ↔ provider set: code (+ date nearby), else exact name + date; count decides ties. Unsure → candidates. */
export function matchSet(s, list) {
  const want = s.region === "as" ? "jap" : "eng";
  const pool = list.filter((x) => (x.language ?? "eng") === want);
  const codes = new Set([s.code, s.external_id].filter(Boolean).map(norm));
  const names = new Set([s.name, s.name_noctaris].filter(Boolean).map(norm));
  const near = (x) => { const d = days(x.date, s.release_date); return d == null || d <= 45; };
  const count = (x) => [s.card_count_official, s.card_count_total].filter((v) => v != null).some((v) => v === x.numbers || v === x.printings);
  let c = pool.filter((x) => x.code && codes.has(norm(x.code)) && near(x));
  if (!c.length) c = pool.filter((x) => (names.has(norm(x.name)) || names.has(norm(x.fullName))) && near(x));
  if (c.length > 1) { const a = c.filter((x) => names.has(norm(x.name))); if (a.length) c = a; }
  if (c.length > 1) { const a = c.filter(count); if (a.length) c = a; }
  if (c.length > 1) { const a = c.filter((x) => { const d = days(x.date, s.release_date); return d != null && d <= 3; }); if (a.length) c = a; }
  if (c.length === 1) return { status: "matched", ext: c[0] };
  if (c.length > 1) return { status: "ambiguous", candidates: c.slice(0, 8).map((x) => ({ id: x.extId, name: x.fullName, code: x.code, date: x.date })) };
  return { status: "not_found" };
}

/** Our card ↔ provider card inside the matched set: same number; several printings → the plain one with our name. */
export function matchCard(card, list, region) {
  const n = nnum(card.number);
  if (!n) return { status: "not_found" };
  const same = list.filter((x) => nnum(x.number) === n);
  if (!same.length) return { status: "not_found" };
  if (same.length === 1) {
    const x = same[0];
    // European sets: the name must agree too (Japanese sets: the provider's names are English, ours Japanese).
    if (region === "eu" && baseName(x.name) !== norm(card.name) && !baseName(x.name).includes(norm(card.name))) {
      return { status: "ambiguous", candidates: same.map((y) => ({ id: y.extId, name: y.name, number: y.number })) };
    }
    return { status: "matched", ext: x };
  }
  const plain = same.filter((x) => !special(x.name) && (region !== "eu" || baseName(x.name) === norm(card.name)));
  if (plain.length === 1) return { status: "matched", ext: plain[0] };
  return { status: "ambiguous", candidates: same.slice(0, 10).map((x) => ({ id: x.extId, name: x.name, number: x.number })) };
}

export async function sync(log) {
  const { data: prov } = await db.from("image_providers").select("*").eq("id", "pokewallet").maybeSingle();
  const setStatus = (patch) => db.from("image_providers").update({ ...patch, last_run_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", "pokewallet");
  if (!prov) { log("table image_providers missing – run supabase/shop13.sql first"); return { sets: 0, cards: 0, prices: 0 }; }
  if (!prov.enabled || !prov.commercial_ok) { log("PokéWallet is switched off (Admin → Card pictures)"); await setStatus({ last_status: "off" }); return { sets: 0, cards: 0, prices: 0 }; }
  const { data: pws } = await db.from("pw_settings").select("auto_sync,paused,sync_images").eq("id", 1).maybeSingle();
  if (pws && (!pws.auto_sync || pws.paused || !pws.sync_images)) { log("pictures paused in Admin → PokéWallet API → Settings"); return { sets: 0, cards: 0, prices: 0 }; }
  const key = process.env.POKEWALLET_API_KEY;
  if (!key) {
    log("No POKEWALLET_API_KEY secret in GitHub → nothing to do");
    await setStatus({ last_status: "missing key", last_error: "GitHub secret POKEWALLET_API_KEY is not set" });
    return { sets: 0, cards: 0, prices: 0 };
  }
  const pw = pokewallet({ key, budget: BUDGET, gate: pwGate("sync") });
  let mb = await storedMb("pokewallet");
  const room = () => mb < STORAGE_MB;
  const counts = { setsMatched: 0, logos: 0, cards: 0, localized: 0, ambiguous: 0, notFound: 0, errors: 0 };
  let lastError = null;

  try {
    // ── 1. sets ─────────────────────────────────────────────────────────
    const extSets = await pw.listSets();
    const ours = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("tcg_sets")
        .select("id,region,lang,code,external_id,name,name_noctaris,release_date,card_count_official,card_count_total,logo_url,logo_admin")
        .eq("game", "pokemon").or("region.eq.eu,lang.eq.ja").range(from, from + 999);
      if (error) throw new Error(error.message);
      ours.push(...data);
      if (data.length < 1000) break;
    }
    const { data: setMaps } = await db.from("set_image_map").select("*").eq("provider", "pokewallet");
    const setMap = new Map((setMaps ?? []).map((m) => [m.set_id, m]));
    const rows = [];
    for (const s of ours) {
      const m = setMap.get(s.id);
      if (m && (m.locked || m.match_status === "manual" || m.match_status === "matched")) continue;
      if (m && !old(m.checked_at)) continue;
      const r = matchSet(s, extSets);
      rows.push({ set_id: s.id, provider: "pokewallet", match_status: r.status, external_set_id: r.ext?.extId ?? null, candidates: r.candidates ?? null, checked_at: new Date().toISOString() });
      if (r.status === "matched") counts.setsMatched++;
    }
    for (let i = 0; i < rows.length; i += 500) await db.from("set_image_map").upsert(rows.slice(i, i + 500), { onConflict: "set_id,provider" });
    const { data: maps2 } = await db.from("set_image_map").select("*").eq("provider", "pokewallet");
    const extSetOf = new Map((maps2 ?? []).filter((m) => ["matched", "manual"].includes(m.match_status) && m.external_set_id).map((m) => [m.set_id, m]));
    log(`sets: ${extSetOf.size} matched (${counts.setsMatched} new), ${(maps2 ?? []).filter((m) => m.match_status === "ambiguous").length} need a check`);

    // ── 3–5. cards ───────────────────────────────────────────────────────
    // Work list: stocked single cards first (with their product language), then cards without any picture.
    const stocked = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from("products").select("card_id,card_language").eq("kind", "single").eq("status", "active").gt("stock", 0).not("card_id", "is", null).range(from, from + 999);
      stocked.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const wantLang = new Map(); // card_id → Set(product languages)
    for (const p of stocked) {
      const l = String(p.card_language ?? "").toLowerCase();
      if (!wantLang.has(p.card_id)) wantLang.set(p.card_id, new Set());
      if (LOCAL.includes(l)) wantLang.get(p.card_id).add(l);
    }
    const cardIds = [...wantLang.keys()];
    const cards = [];
    for (let i = 0; i < cardIds.length; i += 300) {
      const { data } = await db.from("tcg_cards").select("id,set_id,number,name,image_small,image_large,image_note,image_admin,game").in("id", cardIds.slice(i, i + 300)).eq("game", "pokemon");
      cards.push(...(data ?? []).map((c) => ({ ...c, stocked: true })));
    }
    // then cards without any picture (only in sets we matched – no point asking otherwise)
    if (extSetOf.size) {
      const released = new Map(ours.map((x) => [x.id, x.release_date ?? ""]));
      const setIds = [...extSetOf.keys()].sort((x, y) => String(released.get(y)).localeCompare(String(released.get(x)))); // newest sets first
      for (let i = 0; i < setIds.length && cards.length < 4000; i += 200) {
        const { data } = await db.from("tcg_cards").select("id,set_id,number,name,image_small,image_large,image_note,image_admin,game")
          .in("set_id", setIds.slice(i, i + 200)).is("image_small", null).is("image_large", null).eq("image_admin", false).limit(1000);
        for (const c of data ?? []) if (!wantLang.has(c.id)) cards.push({ ...c, stocked: false });
      }
    }
    const regionOf = new Map(ours.map((s) => [s.id, s.region]));
    const cmap = new Map();
    for (let i = 0; i < cards.length; i += 300) {
      const { data } = await db.from("card_image_map").select("*").eq("provider", "pokewallet").in("card_id", cards.slice(i, i + 300).map((c) => c.id));
      for (const m of data ?? []) cmap.set(`${m.card_id}|${m.image_lang}`, m);
    }
    const setCache = new Map();
    const extCardsOf = async (extSetId) => {
      if (!setCache.has(extSetId)) setCache.set(extSetId, await pw.setCards(extSetId));
      return setCache.get(extSetId);
    };
    const upsertMap = async (row) => {
      const { data } = await db.from("card_image_map").upsert({ provider: "pokewallet", checked_at: new Date().toISOString(), ...row }, { onConflict: "card_id,provider,image_lang" }).select("*").single();
      if (data) cmap.set(`${data.card_id}|${data.image_lang}`, data);
      return data;
    };

    const pass = async (phase) => {
    for (const c of cards) {
      if (pw.http.state.stop || pw.http.state.used >= BUDGET || !room()) break;
      const needOwn = phase === "own" && !c.image_admin && ((!c.image_small && !c.image_large) || String(c.image_note ?? "").startsWith("lang:"));
      // Picture language rules (Dec 2026): European cards always show the English picture, so localized
      // DE/FR/IT/ES/PT pictures are no longer fetched – saves PokéWallet requests and storage.
      const langs = phase === "local" && process.env.PW_LOCALIZED === "1" ? [...(wantLang.get(c.id) ?? [])] : [];
      const base = cmap.get(`${c.id}|`);
      const pendingLangs = langs.filter((l) => { const m = cmap.get(`${c.id}|${l}`); return !m || (["no_localized", "error"].includes(m.match_status) && old(m.checked_at)); });
      if (!needOwn && !pendingLangs.length) continue;
      if (base?.locked && !base.external_id) continue;

      // a) external id
      let ext = base && ["matched", "manual"].includes(base.match_status) && base.external_id ? { extId: base.external_id, imageLangs: base.candidates?.langs ?? null } : null;
      if (!ext) {
        if (base && ["ambiguous", "not_found", "rejected"].includes(base.match_status) && !old(base.checked_at)) continue;
        if (base?.locked) continue;
        const sm = extSetOf.get(c.set_id);
        if (!sm) continue;
        try {
          // Pictures an admin marked as wrong for this card are never assigned to it again.
          const rejected = new Set(base?.rejected_ids ?? []);
          const list = (await extCardsOf(sm.external_set_id)).filter((x) => !rejected.has(x.extId));
          const r = matchCard(c, list, regionOf.get(c.set_id));
          if (r.status !== "matched") {
            await upsertMap({ card_id: c.id, image_lang: "", match_status: r.status, external_set_id: sm.external_set_id, candidates: r.candidates ?? null, external_id: null });
            if (r.status === "ambiguous") counts.ambiguous++; else counts.notFound++;
            continue;
          }
          ext = r.ext;
          await upsertMap({ card_id: c.id, image_lang: "", match_status: "matched", external_set_id: sm.external_set_id, external_id: ext.extId, candidates: { langs: ext.imageLangs } });
        } catch (e) {
          if (e instanceof ProviderError && e.status === 429) break;
          counts.errors++; lastError = e.message;
          continue;
        }
      }

      // b) own picture (low + high) – only where ours is missing or borrowed from another language
      if (needOwn && !cmap.get(`${c.id}|`)?.low_url) {
        try {
          const low = await pw.cardImage(ext.extId, "low");
          const lowUrl = await store(`pokewallet/cards/${c.id}-low.${extOf(low.type)}`, low.buf, low.type);
          let highUrl = null, hb = 0;
          try {
            const high = await pw.cardImage(ext.extId, "high");
            highUrl = await store(`pokewallet/cards/${c.id}-high.${extOf(high.type)}`, high.buf, high.type);
            hb = high.buf.length;
          } catch (e) { if (e instanceof ProviderError && e.status === 429) { /* keep the low one */ } else throw e; }
          await upsertMap({ card_id: c.id, image_lang: "", low_url: lowUrl, high_url: highUrl, bytes: low.buf.length + hb, error: null });
          mb += (low.buf.length + hb) / 1048576;
          let q = db.from("tcg_cards").update({ image_small: lowUrl, image_large: highUrl ?? lowUrl, image_note: "pokewallet" }).eq("id", c.id).eq("image_admin", false);
          q = c.image_small || c.image_large ? q.like("image_note", "lang:%") : q.is("image_small", null);
          await q;
          counts.cards++;
        } catch (e) {
          if (e instanceof ProviderError && e.status === 429) break;
          await upsertMap({ card_id: c.id, image_lang: "", error: String(e.message).slice(0, 200) });
          counts.errors++; lastError = e.message;
        }
      }

      // c) localized pictures for the languages we sell this card in
      for (const l of pendingLangs) {
        if (pw.http.state.stop || pw.http.state.used >= BUDGET || !room()) break;
        const known = ext.imageLangs ?? cmap.get(`${c.id}|`)?.candidates?.langs;
        if (Array.isArray(known) && !known.includes(l)) {
          await upsertMap({ card_id: c.id, image_lang: l, external_id: ext.extId, match_status: "no_localized", low_url: null, high_url: null });
          continue;
        }
        try {
          const low = await pw.cardImage(ext.extId, "low", l);
          if (String(low.servedLang ?? "").toLowerCase() !== l) {
            // The API fell back to the default (English) picture – never store that as German/French.
            await upsertMap({ card_id: c.id, image_lang: l, external_id: ext.extId, match_status: "no_localized", low_url: null, high_url: null });
            continue;
          }
          const lowUrl = await store(`pokewallet/cards/${c.id}-${l}-low.${extOf(low.type)}`, low.buf, low.type);
          let highUrl = null, hb = 0;
          try {
            const high = await pw.cardImage(ext.extId, "high", l);
            if (String(high.servedLang ?? "").toLowerCase() === l) {
              highUrl = await store(`pokewallet/cards/${c.id}-${l}-high.${extOf(high.type)}`, high.buf, high.type);
              hb = high.buf.length;
            }
          } catch (e) { if (!(e instanceof ProviderError && e.status === 429)) throw e; }
          await upsertMap({ card_id: c.id, image_lang: l, external_id: ext.extId, match_status: "matched", low_url: lowUrl, high_url: highUrl, bytes: low.buf.length + hb, error: null });
          mb += (low.buf.length + hb) / 1048576;
          counts.localized++;
        } catch (e) {
          if (e instanceof ProviderError && e.status === 429) break;
          await upsertMap({ card_id: c.id, image_lang: l, external_id: ext.extId, match_status: "error", error: String(e.message).slice(0, 200) });
          counts.errors++; lastError = e.message;
        }
      }
    }
    };
    const logoPass = async () => {
    // set logos still missing ───────────────────────────────────────
    for (const s of ours) {
      if (pw.http.state.stop || pw.http.state.used >= BUDGET || !room()) break;
      if (s.logo_url || s.logo_admin) continue;
      const m = extSetOf.get(s.id);
      if (!m || m.logo_url || (m.error && !old(m.checked_at))) continue;
      try {
        const img = await pw.setImage(m.external_set_id);
        const url = await store(`pokewallet/sets/${s.id}.${extOf(img.type)}`, img.buf, img.type);
        await db.from("set_image_map").update({ logo_url: url, bytes: img.buf.length, error: null, checked_at: new Date().toISOString() }).eq("id", m.id);
        await db.from("tcg_sets").update({ logo_url: url, logo_note: "pokewallet" }).eq("id", s.id).is("logo_url", null).eq("logo_admin", false);
        mb += img.buf.length / 1048576;
        counts.logos++;
      } catch (e) {
        if (e instanceof ProviderError && e.status === 429) break;
        await db.from("set_image_map").update({ error: String(e.message).slice(0, 200), checked_at: new Date().toISOString() }).eq("id", m.id);
        if (!(e instanceof ProviderError && e.status === 404)) { counts.errors++; lastError = e.message; }
      }
    }
    log(`set logos filled: ${counts.logos}`);

    };
    // Order (most useful first, all within the request budget):
    //   1. missing pictures of cards we have in stock, 2. missing pictures of other catalogue cards (newest sets first),
    //   3. missing set logos, 4. German/French/… pictures of cards we sell.
    await pass("own");
    await logoPass();
    await pass("local");
  } catch (e) {
    lastError = e.message;
    if (!(e instanceof ProviderError && e.status === 429)) {
      await setStatus({ last_status: "error", last_error: String(e.message).slice(0, 300), quota: quota(pw) });
      throw e;
    }
  }
  const st = pw.http.state;
  const summary = `${counts.logos} set logos, ${counts.cards} card pictures, ${counts.localized} localized, ${counts.ambiguous} to check, ${counts.notFound} not found, ${counts.errors} errors · ${st.used} requests · ${mb.toFixed(1)} MB stored`;
  log(summary);
  if (!room()) log(`storage cap reached (${STORAGE_MB} MB) – raise PICTURE_STORAGE_MB if Supabase storage allows`);
  await setStatus({ last_status: st.stop ? "quota reached – continues next run" : "ok", last_error: lastError ? String(lastError).slice(0, 300) : null, quota: quota(pw) });
  return { sets: counts.logos, cards: counts.cards + counts.localized, prices: 0 };
}

const quota = (pw) => ({ hour_left: pw.http.state.hourLeft, day_left: pw.http.state.dayLeft, used_this_run: pw.http.state.used, at: new Date().toISOString() });
