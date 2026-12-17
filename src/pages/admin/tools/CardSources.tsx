import { useCallback, useEffect, useMemo, useState } from "react";
import { LuCheck, LuLoaderCircle, LuRefreshCw, LuX } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { importRiftbound } from "../../../shared/riftbound.mjs";
import { CC_API, ccImage, discover, fillMissingLogos, fillMissingPictures, fillSet } from "../../../shared/cardcorpus.mjs";

// All Pokémon card sources on one page: PokéWallet (1st), CardCorpus (2nd), TCGdex (3rd).
// None of them talks to another – each only maps into OUR card database (set_xref / card_xref / pw_cards),
// with one number rule and a Pokédex check. New sets always need your approval here.

type Source = { id: string; name: string; priority: number; licence: string | null; licence_note: string | null; auto_add_cards: boolean; use_images: boolean; sets_total: number | null; cards_total: number | null; last_run_at: string | null; last_note: string | null; failed_requests: number };
type Cand = { id: number; provider: string; kind: "set" | "cards"; external_id: string; set_id: number | null; payload: Record<string, any>; status: string; note: string | null; created_at: string };
type Conflict = { id: number; provider: string; set_id: number | null; number_key: string; card_id: number | null; our_name: string | null; provider_name: string | null; created_at: string };
type Stats = Record<string, number | null>;

const LANG_LABEL: Record<string, string> = { japanese: "Japanese", "zh-hans": "Chinese (simplified)", "zh-hant": "Chinese (traditional)", korean: "Korean", thai: "Thai", indonesian: "Indonesian", english: "English" };
const getJson = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`); return r.json(); };
const fmt = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("en-GB"));
const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }) : "never");
// show the real database message too, so a missing right is not mistaken for a missing table
const NEED_SQL = (m: string) => (/permission denied/i.test(m) ? `Run supabase/shop27b.sql in Supabase (access rights). (${m})` : /does not exist|PGRST20[25]|schema cache/i.test(m) ? `Run supabase/shop27.sql in Supabase first. (${m})` : m);

async function count(table: string, apply: (q: any) => any = (q) => q): Promise<number | null> {
  const { count: n, error } = await apply(supabase!.from(table).select("*", { count: "exact", head: true }));
  return error ? null : n ?? 0;
}

export function CardSources() {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [stats, setStats] = useState<Stats>({});
  const [cands, setCands] = useState<Cand[]>([]);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [manifest, setManifest] = useState<{ catalogs: { id: string; setCount: number; cardCount: number }[] } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [show, setShow] = useState<"needed" | "all" | "cards">("needed");
  const [lang, setLang] = useState("");
  const [preview, setPreview] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setErr("");
    const s = await supabase.from("catalog_sources").select("*").order("priority");
    if (s.error) { setErr(NEED_SQL(s.error.message)); setSources([]); return; }
    setSources(s.data as Source[]);
    const c: Cand[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("catalog_candidates").select("*").eq("provider", "cardcorpus").in("status", ["pending", "approved"]).range(from, from + 999);
      c.push(...((data ?? []) as Cand[]));
      if ((data ?? []).length < 1000) break;
    }
    setCands(c);
    setConflicts(((await supabase.from("source_conflicts").select("*").eq("resolved", false).order("created_at", { ascending: false }).limit(200)).data ?? []) as Conflict[]);
    const pk = (q: any) => q.eq("game", "pokemon");
    setStats({
      pw_sets: await count("pw_sets", pk), pw_cards: await count("pw_cards", (q) => pk(q).eq("product_type", "card")), pw_added: await count("tcg_cards", (q) => q.like("external_id", "pw:%")),
      pw_img: await count("tcg_cards", (q) => pk(q).eq("image_note", "pokewallet")), pw_conf: await count("source_conflicts", (q) => q.eq("provider", "pokewallet").eq("resolved", false)),
      cc_added: await count("tcg_cards", (q) => q.like("external_id", "cardcorpus:%")), cc_img: await count("tcg_cards", (q) => pk(q).eq("image_note", "cardcorpus")),
      cc_xref: await count("card_xref", (q) => q.eq("provider", "cardcorpus")), cc_conf: await count("source_conflicts", (q) => q.eq("provider", "cardcorpus").eq("resolved", false)),
      td_sets: await count("tcg_sets", pk), td_cards: await count("tcg_cards", (q) => pk(q).not("external_id", "like", "pw:%").not("external_id", "like", "cardcorpus:%")),
      no_img: await count("tcg_cards", (q) => pk(q).is("image_small", null)), no_logo: await count("tcg_sets", (q) => pk(q).is("logo_url", null)), no_symbol: await count("tcg_sets", (q) => pk(q).is("symbol_url", null)),
    });
  }, []);
  useEffect(() => { void load(); getJson(`${CC_API}/index.json`).then(setManifest).catch(() => setManifest(null)); }, [load]);

  const cc = sources?.find((s) => s.id === "cardcorpus");
  const newSets = useMemo(() => cands.filter((c) => c.kind === "set" && ["pending", "approved"].includes(c.status) && (!lang || c.payload.language === lang) && (show !== "needed" || (c.payload.used_by_products ?? 0) > 0))
    .sort((a, b) => (b.payload.used_by_products ?? 0) - (a.payload.used_by_products ?? 0) || String(b.payload.release_date ?? "").localeCompare(String(a.payload.release_date ?? ""))), [cands, lang, show]);
  const gaps = useMemo(() => cands.filter((c) => c.kind === "cards" && c.status === "pending" && (!lang || c.payload.language === lang)).sort((a, b) => (b.payload.missing ?? 0) - (a.payload.missing ?? 0)), [cands, lang]);
  const ccStats = (cat: string) => manifest?.catalogs.find((x) => x.id === cat);
  const ccTotals = manifest ? manifest.catalogs.filter((x) => LANG_LABEL[x.id]).reduce((a, x) => ({ sets: a.sets + x.setCount, cards: a.cards + x.cardCount }), { sets: 0, cards: 0 }) : null;

  const setOpt = async (key: "auto_add_cards" | "use_images", v: boolean) => {
    const text = key === "use_images"
      ? "Show CardCorpus card pictures in the shop?\n\nThe CardCorpus licence (CC BY 4.0) covers its DATA only – the card pictures belong to The Pokémon Company / Nintendo. Commercial use of the pictures is NOT verified. Only switch this on if you accept that."
      : "Add missing cards of sets we already have automatically every week (no approval per set)? Nothing existing is replaced; new SETS still need your approval.";
    if (v && !confirm(text)) return;
    const { error } = await supabase!.from("catalog_sources").update({ [key]: v, updated_at: new Date().toISOString() }).eq("id", "cardcorpus");
    if (error) setErr(error.message); else void load();
  };

  const runCompare = async () => {
    if (!supabase) return;
    setBusy("compare"); setErr(""); setMsg("");
    try {
      const ourSets: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("tcg_sets").select("id,game,lang,region,external_id,code,name,name_noctaris,names,release_date,card_count_total,cards_available").eq("game", "pokemon").range(from, from + 999);
        if (error) throw new Error(error.message);
        ourSets.push(...(data ?? []));
        if ((data ?? []).length < 1000) break;
      }
      const products: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data } = await supabase.from("products").select("set_code,set_name,card_language").in("kind", ["single", "graded"]).neq("status", "draft").range(from, from + 999);
        products.push(...(data ?? []));
        if ((data ?? []).length < 1000) break;
      }
      const r = await discover({ db: supabase, getJson, ourSets, products, log: (m) => setMsg(m) });
      await supabase.from("catalog_sources").update({ sets_total: ccTotals?.sets ?? null, cards_total: ccTotals?.cards ?? null, last_run_at: new Date().toISOString(), last_note: `${r.newSets} new sets found, ${r.gapSets} sets missing ${r.gapCards} cards (compare only – nothing imported)` }).eq("id", "cardcorpus");
      setMsg(`Compared: ${r.newSets} sets we don't have, ${r.gapSets} of our sets are missing ${r.gapCards} cards. Nothing was imported – approve below.`);
      await load();
    } catch (e) { setErr(NEED_SQL((e as Error).message)); } finally { setBusy(""); }
  };

  const fillOne = async (c: Cand) => {
    if (!supabase || !c.set_id) return;
    const { data: set } = await supabase.from("tcg_sets").select("id,game,lang,region,external_id,code,name,name_noctaris,names,release_date,card_count_total").eq("id", c.set_id).maybeSingle();
    if (!set) throw new Error("Our set no longer exists");
    const r = await fillSet({ db: supabase, set, getJson, useImages: !!cc?.use_images });
    await supabase.from("catalog_candidates").update({ status: "done", note: r.note, decided_at: new Date().toISOString() }).eq("id", c.id);
    return r;
  };
  const approveGap = async (list: Cand[]) => {
    setBusy("gap"); setErr(""); let added = 0, conf = 0, i = 0;
    try {
      for (const c of list) { i++; setMsg(`Loading missing cards ${i} / ${list.length}: ${c.payload.name} …`); const r = await fillOne(c); added += r?.added ?? 0; conf += r?.conflicts ?? 0; }
      setMsg(`${added} cards added${conf ? `, ${conf} numbers where the sources disagree (not changed – see below)` : ""}. Unlinked products are checked again automatically.`);
      window.dispatchEvent(new Event("catalog-cards-added"));
    } catch (e) { setErr(NEED_SQL((e as Error).message)); } finally { setBusy(""); void load(); }
  };
  const approveSet = async (c: Cand) => {
    const p = c.payload;
    if (!confirm(`Add the set “${p.name}” (${p.code ?? "no code"}, ${LANG_LABEL[p.language] ?? p.language}, ${p.cards ?? "?"} cards) to the card database?`)) return;
    setBusy(`set${c.id}`); setErr("");
    try { const note = await addSet(c); setMsg(`Set added: ${note}`); window.dispatchEvent(new Event("catalog-cards-added")); }
    catch (e) { setErr(NEED_SQL((e as Error).message)); } finally { setBusy(""); void load(); }
  };
  // all new sets your products need, in one go
  const approveNeeded = async () => {
    const list = cands.filter((c) => c.kind === "set" && ["pending", "approved"].includes(c.status) && (c.payload.used_by_products ?? 0) > 0);
    if (!list.length || !confirm(`Add the ${list.length} new sets your products need (with their cards and pictures)? Nothing existing is changed.`)) return;
    setBusy("needed"); setErr("");
    let ok = 0; const failed: string[] = [];
    for (const [i, c] of list.entries()) {
      setMsg(`Adding set ${i + 1} / ${list.length}: ${c.payload.name} …`);
      try { await addSet(c); ok++; } catch (e) { failed.push(`${c.payload.name}: ${(e as Error).message}`); }
    }
    setMsg(`${ok} sets added.${failed.length ? ` Failed: ${failed.join("; ")}` : ""} Unlinked products are checked again automatically.`);
    window.dispatchEvent(new Event("catalog-cards-added"));
    setBusy(""); void load();
  };
  const addSet = async (c: Cand): Promise<string> => {
    if (!supabase) return "";
    const p = c.payload;
    {
      const { data: sid, error } = await supabase.rpc("catalog_create_set", { p: {
        provider: "cardcorpus", external_id: c.external_id, code: p.code, lang: p.lang, region: p.region, name: p.lang === "en" ? p.name : p.local_name || p.name,
        names: { en: p.name }, series: p.series, release_date: p.release_date, printed_total: p.printed_total, cards: p.cards,
        // set logos/symbols are third-party artwork too – only with your picture permission
        logo_url: cc?.use_images ? ccImage(p.logo, 480) : null, symbol_url: cc?.use_images ? ccImage(p.symbol, 240) : null,
      } });
      if (error) throw new Error(error.message);
      const { data: set } = await supabase.from("tcg_sets").select("id,game,lang,region,external_id,code,name,name_noctaris,names,release_date,card_count_total").eq("id", sid).maybeSingle();
      const r = await fillSet({ db: supabase, set, getJson, useImages: !!cc?.use_images });
      await supabase.from("catalog_candidates").update({ status: "done", note: r.note }).eq("id", c.id);
      return r.note;
    }
  };
  // Only cards WITHOUT a picture get the CardCorpus picture of exactly that card. Existing pictures are never changed.
  const fillPictures = async () => {
    if (!supabase) return;
    if (!confirm(`Add CardCorpus pictures to the ${fmt(stats.no_img)} cards without picture and logos/symbols to the sets without one? Existing pictures and logos are not changed.`)) return;
    setBusy("pics"); setErr("");
    try {
      const r = await fillMissingPictures({ db: supabase, getJson, onProgress: (a, b, n) => setMsg(`Pictures: set ${a} / ${b} – ${n} …`) });
      const l = await fillMissingLogos({ db: supabase, getJson, onProgress: (a, b, n) => setMsg(`Set logos: ${a} / ${b} – ${n} …`) });
      setMsg(`${r.filled} of ${r.cards} cards without picture now have one (not possible: ${r.noSet} set not in CardCorpus, ${r.noCard} card not in CardCorpus, ${r.noPicture} no picture there yet, ${r.disagree} different Pokémon – not changed). Sets: ${l.logos} logos and ${l.symbols} symbols added.`);
      await supabase.from("catalog_sources").update({ last_run_at: new Date().toISOString(), last_note: `Pictures: ${r.filled} of ${r.cards} cards without picture filled` }).eq("id", "cardcorpus");
      void load();
    } catch (e) { setErr(NEED_SQL((e as Error).message)); } finally { setBusy(""); }
  };
  // Riftbound: loaded from the browser (Riftcodex blocks GitHub). Cards and their official pictures; no prices.
  const loadRiftbound = async () => {
    if (!supabase || !confirm("Load all Riftbound sets and cards (with pictures) from Riftcodex? Existing pictures are kept.")) return;
    setBusy("rb"); setErr("");
    try {
      const r = await importRiftbound({ db: supabase, getJson, onProgress: (a, b, n) => setMsg(`Riftbound: set ${a} / ${b} – ${n} …`) });
      setMsg(`Riftbound: ${r.sets} sets, ${r.cards} cards loaded.${r.failed.length ? ` Not loaded: ${r.failed.join("; ")}` : ""} Unlinked Riftbound products are checked again automatically.`);
      window.dispatchEvent(new Event("catalog-cards-added"));
    } catch (e) { setErr(NEED_SQL((e as Error).message)); } finally { setBusy(""); }
  };
  const reject = async (c: Cand) => {
    await supabase!.from("catalog_candidates").update({ status: "rejected", decided_at: new Date().toISOString() }).eq("id", c.id);
    setCands((x) => x.filter((y) => y.id !== c.id));
  };
  const resolve = async (x: Conflict) => {
    await supabase!.from("source_conflicts").update({ resolved: true }).eq("id", x.id);
    setConflicts((l) => l.filter((y) => y.id !== x.id));
  };

  if (!sources) return <p className="flex items-center gap-2 text-[13px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Loading …</p>;
  const pw = sources.find((s) => s.id === "pokewallet");
  const td = sources.find((s) => s.id === "tcgdex");
  const rows: { s?: Source; sets: number | null; cards: number | null; added: number | null; img: number | null; conf: number | null; last: string; note: string }[] = [
    { s: pw, sets: stats.pw_sets, cards: stats.pw_cards, added: stats.pw_added, img: stats.pw_img, conf: stats.pw_conf, last: "hourly (see Overview)", note: "Primary. 100 requests/hour, 1,000/day – fills gaps and pictures, stocked cards first." },
    { s: cc, sets: ccTotals?.sets ?? cc?.sets_total ?? null, cards: ccTotals?.cards ?? cc?.cards_total ?? null, added: stats.cc_added, img: stats.cc_img, conf: stats.cc_conf, last: when(cc?.last_run_at ?? null), note: cc?.last_note ?? "Static JSON files – no request limit. Weekly after the Pokémon sync, or “Compare now”." },
    { s: td, sets: stats.td_sets, cards: stats.td_cards, added: null, img: null, conf: null, last: "weekly (Monday night)", note: "Base of our card database (names in many languages)." },
  ];

  return (
    <div className="space-y-5">
      <p className="text-[13px] text-muted">One card database in the middle: every source only maps into it (set ↔ our set, card ↔ our card, stored once). Numbers are compared with one rule (“322”, “322/190”, “S4a-322” are the same), Pokémon through their Pokédex number. If two sources disagree, nothing is changed and it shows up below. No prices are used from any source.</p>
      {err && <p className="rounded-[10px] bg-sale/10 px-3 py-2 text-[13px] text-sale">{err}</p>}
      {msg && <p className="rounded-[10px] bg-sunken px-3 py-2 text-[13px]">{msg}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="text-[11.5px] uppercase tracking-wide text-muted"><tr>{["Source", "Sets", "Cards", "Cards added to our DB", "Pictures used", "Disagree", "Last run", "Licence"].map((h) => <th key={h} className="border-b border-line py-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.s?.id ?? Math.random()} className="align-top">
                <td className="border-b border-line py-2 pr-3"><b>{r.s?.priority}. {r.s?.name}</b><p className="max-w-[260px] text-[12px] text-muted">{r.note}</p></td>
                <td className="border-b border-line py-2 pr-3">{fmt(r.sets)}</td>
                <td className="border-b border-line py-2 pr-3">{fmt(r.cards)}</td>
                <td className="border-b border-line py-2 pr-3">{fmt(r.added)}</td>
                <td className="border-b border-line py-2 pr-3">{fmt(r.img)}</td>
                <td className="border-b border-line py-2 pr-3">{fmt(r.conf)}</td>
                <td className="border-b border-line py-2 pr-3">{r.last}{r.s?.failed_requests ? <p className="text-sale">{r.s.failed_requests} failed</p> : null}</td>
                <td className="border-b border-line py-2 pr-3"><p>{r.s?.licence}</p><p className="max-w-[280px] text-[12px] text-muted">{r.s?.licence_note}</p></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[13px]">Our Pokémon card database now: <b>{fmt(stats.no_img)}</b> cards without picture · <b>{fmt(stats.no_logo)}</b> sets without logo · <b>{fmt(stats.no_symbol)}</b> sets without symbol · <b>{fmt(stats.cc_xref)}</b> CardCorpus cards translated to ours (a second copy is never created).</p>

      <section className="rounded-[12px] border border-line p-3">
        <h3 className="font-bold">CardCorpus – your approvals</h3>
        <label className="mt-2 flex items-start gap-2 text-[13px]"><input type="checkbox" checked={!!cc?.auto_add_cards} onChange={(e) => void setOpt("auto_add_cards", e.target.checked)} className="mt-0.5" /><span><b>Add missing cards of our sets automatically</b> (weekly). Off = you approve each set below. New sets always need your approval.</span></label>
        <label className="mt-2 flex items-start gap-2 text-[13px]"><input type="checkbox" checked={!!cc?.use_images} onChange={(e) => void setOpt("use_images", e.target.checked)} className="mt-0.5" /><span><b>Use CardCorpus card pictures and set logos in the shop.</b> Off = cards are added without picture (your own photos and other sources still work). The licence covers data only – picture rights are not verified.</span></label>
        <p className="mt-2 text-[12px] text-muted">Credit shown in the footer: “Card data from CardCorpus (cardcorpus.com), CC BY 4.0” and “TCGdex (MIT)”.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button disabled={!!busy} onClick={() => void fillPictures()} className={button({ size: "sm" })}>{busy === "pics" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCheck className="size-4" />} Add missing pictures and set logos</button>
          <button disabled={!!busy} onClick={() => void loadRiftbound()} className={button({ variant: "outline", size: "sm" })}>{busy === "rb" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuRefreshCw className="size-4" />} Load Riftbound</button>
          <button disabled={!!busy} onClick={() => void runCompare()} className={button({ variant: "outline", size: "sm" })}>{busy === "compare" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuRefreshCw className="size-4" />} Compare with CardCorpus now</button>
          <select value={lang} onChange={(e) => setLang(e.target.value)} className="rounded-[8px] border border-line bg-surface px-2 py-1 text-[13px]"><option value="">All languages</option>{Object.entries(LANG_LABEL).map(([k, v]) => <option key={k} value={k}>{v}{ccStats(k) ? ` (${ccStats(k)!.setCount} sets)` : ""}</option>)}</select>
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold">Our sets with missing cards ({gaps.length})</h3>
          {gaps.length > 0 && <button disabled={!!busy} onClick={() => confirm(`Load the missing cards of ${gaps.length} sets from CardCorpus? Nothing existing is replaced.`) && void approveGap(gaps)} className={button({ size: "sm" })}>{busy === "gap" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCheck className="size-4" />} Approve all</button>}
        </div>
        <ul className="mt-2 max-h-[340px] space-y-1 overflow-auto text-[13px]">
          {gaps.slice(0, 300).map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 border-b border-line py-1">
              <span className="min-w-[260px] flex-1"><b>{c.payload.name}</b> <span className="text-muted">{c.payload.code} · {LANG_LABEL[c.payload.language] ?? c.payload.language}</span> – ours {c.payload.ours}, CardCorpus {c.payload.theirs} (<b>{c.payload.missing}</b> missing)</span>
              <button disabled={!!busy} onClick={() => void approveGap([c])} className={button({ variant: "outline", size: "sm" })}>Load cards</button>
              <button disabled={!!busy} onClick={() => void reject(c)} className={button({ variant: "ghost", size: "sm" })}><LuX className="size-4" /></button>
            </li>
          ))}
          {!gaps.length && <li className="text-muted">Nothing waiting. Click “Compare with CardCorpus now”.</li>}
        </ul>
      </section>

      <section>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold">New sets found ({newSets.length})</h3>
          {cands.some((c) => c.kind === "set" && ["pending", "approved"].includes(c.status) && (c.payload.used_by_products ?? 0) > 0) && (
            <button disabled={!!busy} onClick={() => void approveNeeded()} className={button({ size: "sm" })}>{busy === "needed" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCheck className="size-4" />} Add all sets my products need ({cands.filter((c) => c.kind === "set" && ["pending", "approved"].includes(c.status) && (c.payload.used_by_products ?? 0) > 0).length})</button>
          )}
          <select value={show} onChange={(e) => setShow(e.target.value as typeof show)} className="rounded-[8px] border border-line bg-surface px-2 py-1 text-[13px]"><option value="needed">Only sets your products need</option><option value="all">All new sets</option></select>
        </div>
        <p className="text-[12px] text-muted">Each language is its own physical release. Translations and duplicates are not listed twice; Pokémon TCG Pocket is never listed. Nothing is added before you click “Add set”.</p>
        <ul className="mt-2 max-h-[420px] space-y-1 overflow-auto text-[13px]">
          {newSets.slice(0, 300).map((c) => {
            const p = c.payload;
            return (
              <li key={c.id} className="border-b border-line py-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-[260px] flex-1"><b>{p.name}</b>{p.local_name && p.local_name !== p.name ? <span className="text-muted"> · {p.local_name}</span> : null} <span className="text-muted">{p.code ?? "no code"} · {LANG_LABEL[p.language] ?? p.language} · {p.cards ?? "?"} cards · {p.type} · {p.release_date ?? ""}</span>{p.used_by_products > 0 && <b className="ml-1 text-sale">{p.used_by_products} of your products</b>}</span>
                  <button onClick={() => setPreview(preview === c.id ? null : c.id)} className={button({ variant: "ghost", size: "sm" })}>Preview</button>
                  <button disabled={!!busy} onClick={() => void approveSet(c)} className={button({ size: "sm" })}>{busy === `set${c.id}` ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCheck className="size-4" />} Add set</button>
                  <button disabled={!!busy} onClick={() => void reject(c)} className={button({ variant: "ghost", size: "sm" })}><LuX className="size-4" /></button>
                </div>
                {preview === c.id && (
                  <div className={cn("mt-1 flex flex-wrap items-center gap-4 rounded-[8px] bg-sunken p-2 text-[12.5px]")}>
                    {p.logo ? <img src={ccImage(p.logo, 240) ?? ""} alt="" className="h-10 object-contain" /> : <span className="text-muted">no logo</span>}
                    {p.symbol ? <img src={ccImage(p.symbol, 240) ?? ""} alt="" className="h-8 object-contain" /> : <span className="text-muted">no symbol</span>}
                    <span>Series: {p.series ?? "—"} · printed total {p.printed_total ?? "—"} · source id {c.external_id}</span>
                    <span className="text-muted">Logo/symbol are only saved if you allowed CardCorpus pictures.</span>
                  </div>
                )}
              </li>
            );
          })}
          {!newSets.length && <li className="text-muted">{show === "needed" ? "None of your products needs a new set." : "Nothing waiting."}</li>}
        </ul>
      </section>

      <section>
        <h3 className="font-bold">Sources disagree ({conflicts.length})</h3>
        <p className="text-[12px] text-muted">Same set and number, but a different Pokémon. Nothing was changed. Check the card; “Keep ours” closes it.</p>
        <ul className="mt-2 space-y-1 text-[13px]">
          {conflicts.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2 border-b border-line py-1">
              <span className="flex-1">#{x.number_key}: our database “{x.our_name}”, {x.provider} “{x.provider_name}”</span>
              <button onClick={() => void resolve(x)} className={button({ variant: "outline", size: "sm" })}>Keep ours</button>
            </li>
          ))}
          {!conflicts.length && <li className="text-muted">No disagreements.</li>}
        </ul>
      </section>
    </div>
  );
}
