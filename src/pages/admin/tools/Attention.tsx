import { useCallback, useEffect, useMemo, useState } from "react";
import { LuTriangleAlert, LuCheck, LuLoaderCircle, LuRefreshCw, LuExternalLink, LuUpload } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { navigate } from "../../../lib/router";
import { CONDITIONS, GAMES } from "../../../data/types";
import { CardImage } from "../../../components/ui/CardImage";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import { displayCardName } from "../../../lib/displayName";
import { loadSets, setLabel, suggestSet, type SetRow } from "./SealedSets";
import { diagnose, PRODUCT_FIELDS, type Diagnosis, type LinkProduct } from "../../../data/cardLink";
import { StateBadge, useLinkContext } from "./LinkPanel";
import { RecheckSummary } from "./RecheckSummary";
import { loadRecheckProducts, recheckAfterNewCards, recheckProducts, type RecheckReport } from "../../../data/recheck";

/** Unlinked card: the real reason on demand, and the way to the linking tool. */
function WhyUnlinked({ productId }: { productId: string }) {
  const ctx = useLinkContext();
  const [d, setD] = useState<Diagnosis | null | "loading">(null);
  const why = async () => {
    if (!ctx || !supabase) return;
    setD("loading");
    const { data } = await supabase.from("products").select(PRODUCT_FIELDS).eq("id", productId).maybeSingle();
    setD(data ? await diagnose(data as LinkProduct, ctx).catch(() => null) : null);
  };
  return (<>
    <button onClick={() => navigate(`/admin?tab=linking&product=${productId}`)} className={button({ size: "sm" })}>Fix card link</button>
    {d === null && <button disabled={!ctx} onClick={() => void why()} className={button({ variant: "ghost", size: "sm" })}>Why?</button>}
    <RecheckOne productId={productId} />
    {d === "loading" && <LuLoaderCircle className="size-4 animate-spin" />}
    {d && d !== "loading" && <span className="basis-full text-[12.5px]"><StateBadge s={d.state} /> {d.summary} {d.fix && <span className="text-link">→ {d.fix}</span>}</span>}
  </>);
}

/** "Recheck": diagnose this product again and fix the link when the right card is sure. */
function RecheckOne({ productId, onDone }: { productId: string; onDone?: () => void }) {
  const ctx = useLinkContext();
  const [r, setR] = useState<RecheckReport | { error: string } | { progress: [number, number] } | null>(null);
  const go = async () => {
    if (!ctx || !supabase) return;
    setR({ progress: [0, 1] });
    try {
      setR(await recheckProducts(ctx, await loadRecheckProducts(supabase, [productId]), { source: "manual" }));
      onDone?.();
    } catch (e) { setR({ error: e instanceof Error ? e.message : String(e) }); }
  };
  if (r && !("progress" in r)) return <span className="basis-full">{"error" in r ? <span className="text-sale">{r.error}</span> : <span className="text-[12.5px]">{r.items[0] ? r.items[0].summary : "Correct – reload to update the list."}</span>}</span>;
  return <button disabled={!ctx || !!r} onClick={() => void go()} className={button({ variant: "ghost", size: "sm" })}>{r ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuRefreshCw className="size-4" />}Recheck</button>;
}

/** Old condition codes from before the MT · NM · EX · GD · LP · PL · PO scale. */
export const LEGACY_CONDITIONS = ["MP", "HP", "DMG"];

/**
 * Needs attention: every actionable data problem in one list (database function admin_issues, admins only).
 * Issues are calculated from the data each time, so one disappears only when the problem itself is fixed –
 * nothing can be "marked done" without fixing it.
 */
type LastRun = { source: string; checked: number; linked: number; relinked: number; unlinked: number; attention: number; failed: number; finished_at: string | null };
export type Issue = { issue: string; game: string | null; category: string; item_id: string; name: string; set_name: string | null; detail: string | null; provider: string | null; detected_at: string; image: string | null };

export const ISSUES: Record<string, string> = {
  legacy_condition: "Old condition code",
  missing_product_image: "Missing product image",
  unlinked_card: "Card not linked to the card database",
  wrong_card_link: "Linked to the wrong card (wrong picture)",
  reference_picture_only: "Own printing not in card database – Japanese picture shown",
  missing_set: "Sealed product without set",
  missing_info: "Missing product information",
  missing_set_logo: "Missing set logo",
  unresolved_mapping: "Unresolved picture match",
  incorrect_image: "Picture marked incorrect",
  failed_sync: "Failed synchronisation",
  missing_location: "Storage location missing",
};
const CATEGORIES: Record<string, string> = { single: "Single cards", sealed: "Sealed products", graded: "Graded cards", set: "Sets", accessory: "Accessories" };

// One shared request: the admin menu badge, the start-page banner and the list don't each run the (heavy) check.
let shared: { at: number; p: Promise<Issue[]> } | null = null;
export function fetchIssues(fresh = false): Promise<Issue[]> {
  if (!fresh && shared && Date.now() - shared.at < 60_000) return shared.p;
  const p = fetchIssuesRaw();
  shared = { at: Date.now(), p };
  p.catch(() => { shared = null; });
  return p;
}
async function fetchIssuesRaw(): Promise<Issue[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("admin_issues");
  if (error) {
    // Before shop15.sql: only the old-condition check exists.
    if (/admin_issues|schema cache/.test(error.message)) {
      const r = await supabase.from("products").select("id,game,kind,name_de,set_name,condition,images,updated_at").in("condition", LEGACY_CONDITIONS).limit(2000);
      return ((r.data ?? []) as { id: string; game: string; kind: string; name_de: string; set_name: string | null; condition: string; images: string[] | null; updated_at: string }[])
        .map((p) => ({ issue: "legacy_condition", game: p.game, category: p.kind === "single" ? "single" : p.kind === "graded" ? "graded" : "sealed", item_id: p.id, name: p.name_de, set_name: p.set_name, detail: `Condition ${p.condition}`, provider: null, detected_at: p.updated_at, image: p.images?.[0] ?? null }));
    }
    throw new Error(error.message);
  }
  return [...((data ?? []) as Issue[]), ...(await locationIssues())];
}

/** Products in stock whose Lagerplatz / Batch / Scan No is unknown (shop35.sql; before that: none). */
async function locationIssues(): Promise<Issue[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("admin_location_issues");
  if (error) return [];
  const now = new Date().toISOString();
  return ((data ?? []) as { product_id: string; name: string; sku: string | null; kind: string; stock: number; placed: number; issue: string }[]).map((x) => ({
    issue: "missing_location", game: null, category: x.kind === "single" ? "single" : x.kind === "graded" ? "graded" : "sealed",
    item_id: x.product_id, name: x.name, set_name: null, detail: `${x.issue} · ${x.placed} of ${x.stock} in stock placed${x.sku ? ` · ${x.sku}` : ""}`,
    provider: null, detected_at: now, image: null,
  }));
}

/** Number of open issues (badge in the admin menu). */
export function useAttentionCount() {
  const [n, setN] = useState(0);
  useEffect(() => {
    // count products/sets, not issues; refresh whenever the Needs Attention list reloads (after a recheck, a fix …)
    const count = (x: Issue[]) => setN(new Set(x.map((r) => `${r.category}:${r.item_id}`)).size);
    fetchIssues().then(count).catch(() => setN(0));
    // the list just reloaded → reuse its result, no second request
    const on = () => { shared?.p.then(count).catch(() => undefined); };
    window.addEventListener("attention-changed", on);
    return () => window.removeEventListener("attention-changed", on);
  }, []);
  return n;
}

/** Banner on the admin start page while something needs attention. */
export function AttentionBanner() {
  const n = useAttentionCount();
  if (!n) return null;
  return (
    <button onClick={() => navigate("/admin?tab=attention")} className="flex w-full items-center gap-3 rounded-tile border border-sale/30 bg-sale/8 px-4 py-3 text-left text-[14px] font-semibold text-sale hover:bg-sale/12">
      <LuTriangleAlert className="size-5 shrink-0" />
      <span>{n} thing{n === 1 ? "" : "s"} need{n === 1 ? "s" : ""} attention (pictures, sets, product data …). Click to review.</span>
    </button>
  );
}

export function Attention() {
  const { t } = useI18n();
  const [rows, setRows] = useState<Issue[] | null>(null);
  const [err, setErr] = useState("");
  const [game, setGame] = useState("");
  const [cat, setCat] = useState("");
  const [type, setType] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [sets, setSets] = useState<SetRow[]>([]);
  const [products, setProducts] = useState<Record<string, { name_en: string | null; name_de: string; game: string; set_code: string | null }>>({});

  const load = useCallback((fresh = true) => {
    setErr("");
    fetchIssues(fresh).then((x) => { setRows(x); window.dispatchEvent(new Event("attention-changed")); }).catch((e: Error) => setErr(e.message));
    supabase?.from("recheck_runs").select("source,checked,linked,relinked,unlinked,attention,failed,finished_at").order("id", { ascending: false }).limit(1)
      .then(({ data }) => setLastRun(((data ?? []) as LastRun[])[0] ?? null));
  }, []);
  useEffect(() => { load(false); }, [load]);

  // Recheck all: every card product of the games with a card database (only one run at a time).
  const linkCtx = useLinkContext();
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [all, setAll] = useState<RecheckReport | { error: string } | { progress: [number, number] } | null>(null);
  const recheckAll = async () => {
    if (!linkCtx || !supabase || (all && "progress" in all)) return;
    setAll({ progress: [0, 0] });
    try {
      const list = await loadRecheckProducts(supabase);
      setAll(await recheckProducts(linkCtx, list, { source: "manual", onProgress: (a, b) => setAll({ progress: [a, b] }) }));
      load();
    } catch (e) { setAll({ error: e instanceof Error ? e.message : String(e) }); }
  };

  // New cards arrived (CardCorpus / PokéWallet)? Recheck the unlinked products by itself – no click needed.
  useEffect(() => {
    if (!linkCtx) return;
    let busy = false;
    const run = async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await recheckAfterNewCards(linkCtx, (a, b) => setAll({ progress: [a, b] }));
        if (r) { setAll(r); load(); }
      } catch { /* shown on the next manual recheck */ } finally { busy = false; }
    };
    void run();
    window.addEventListener("catalog-cards-added", run);
    return () => window.removeEventListener("catalog-cards-added", run);
  }, [linkCtx]); // eslint-disable-line react-hooks/exhaustive-deps

  // Set suggestions for sealed products without set (loaded once, only when such issues exist).
  const sealedIds = useMemo(() => (rows ?? []).filter((r) => r.issue === "missing_set").map((r) => r.item_id), [rows]);
  useEffect(() => {
    if (!supabase || !sealedIds.length) return;
    supabase.from("products").select("id,name_en,name_de,game,set_code").in("id", sealedIds.slice(0, 500)).then(({ data }) =>
      setProducts(Object.fromEntries(((data ?? []) as { id: string; name_en: string | null; name_de: string; game: string; set_code: string | null }[]).map((p) => [p.id, p]))));
    loadSets([...new Set((rows ?? []).filter((r) => r.issue === "missing_set").map((r) => r.game ?? ""))].filter(Boolean)).then(setSets).catch(() => undefined);
  }, [sealedIds, rows]);

  const shown = useMemo(() => (rows ?? []).filter((r) => (!game || r.game === game) && (!cat || r.category === cat) && (!type || r.issue === type)), [rows, game, cat, type]);
  const countBy = (k: keyof Issue, v: string) => (rows ?? []).filter((r) => r[k] === v && (k === "game" || !game || r.game === game) && (k === "category" || !cat || r.category === cat) && (k === "issue" || !type || r.issue === type)).length;

  const act = async (key: string, fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(key);
    const { error } = await fn();
    setBusy(null);
    if (error) return setErr(error.message);
    load(); // the issue disappears only if the data is now right
  };
  const openProduct = (id: string) => navigate(`/admin?tab=products&open=${encodeURIComponent(id)}&back=${encodeURIComponent("/admin?tab=attention")}`);

  const actions = (r: Issue) => {
    const k = `${r.issue}-${r.item_id}`;
    switch (r.issue) {
      case "legacy_condition":
        return (<>
          <select value={pick[k] ?? ""} onChange={(e) => setPick((p) => ({ ...p, [k]: e.target.value }))} aria-label={`New condition for ${r.name}`} className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]">
            <option value="">New condition …</option>{CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button disabled={!pick[k] || busy === k} onClick={() => act(k, () => supabase!.from("products").update({ condition: pick[k], updated_at: new Date().toISOString() }).eq("id", r.item_id))} className={button({ size: "sm" })}>
            {busy === k ? <LuLoaderCircle className="size-4 animate-spin" /> : "Save"}</button>
        </>);
      case "missing_set": {
        const p = products[r.item_id];
        const sug = p ? suggestSet(p, sets) : null;
        const own = sets.filter((s) => s.game === r.game);
        return (<>
          <select value={pick[k] ?? sug?.name ?? ""} onChange={(e) => setPick((x) => ({ ...x, [k]: e.target.value }))} aria-label={`Set for ${r.name}`} className="h-9 max-w-[260px] rounded-[8px] border border-line bg-surface px-2 text-[13px]">
            <option value="">Choose set …</option>{own.map((s) => <option key={s.id} value={s.region === "as" ? s.name_noctaris || s.name : s.name}>{setLabel(s)}</option>)}
          </select>
          {sug && !pick[k] && <span className={cn("text-[12px]", sug.sure ? "text-ok" : "text-low")}>Suggested: {sug.why}</span>}
          <button disabled={!(pick[k] ?? sug?.name) || busy === k} onClick={() => act(k, () => supabase!.from("products").update({ set_name: pick[k] ?? sug!.name, updated_at: new Date().toISOString() }).eq("id", r.item_id))} className={button({ size: "sm" })}>
            {busy === k ? <LuLoaderCircle className="size-4 animate-spin" /> : "Save"}</button>
        </>);
      }
      case "reference_picture_only":
        return <button onClick={() => navigate(`/admin?tab=linking&product=${r.item_id}`)} className={button({ variant: "outline", size: "sm" })}>Check picture</button>;
      case "wrong_card_link":
        return (<>
          <button onClick={() => navigate(`/admin?tab=linking&product=${r.item_id}`)} className={button({ size: "sm" })}>Fix card link</button>
          <RecheckOne productId={r.item_id} onDone={load} />
        </>);
      case "missing_product_image": case "unlinked_card": case "missing_info": case "missing_location":
        return (<>
          <button onClick={() => openProduct(r.item_id)} className={button({ variant: "outline", size: "sm" })}><LuExternalLink className="size-4" />Open product</button>
          {r.issue === "missing_product_image" && <button onClick={() => navigate("/admin?tab=images")} className={button({ variant: "ghost", size: "sm" })}><LuUpload className="size-4" />Upload picture</button>}
          {r.issue === "unlinked_card" && <WhyUnlinked productId={r.item_id} />}
        </>);
      case "missing_set_logo":
        return <button onClick={() => navigate("/admin?tab=setimages")} className={button({ variant: "outline", size: "sm" })}><LuUpload className="size-4" />Upload logo</button>;
      case "unresolved_mapping": case "incorrect_image":
        return (<>
          <button onClick={() => navigate("/admin?tab=pictures")} className={button({ variant: "outline", size: "sm" })}><LuExternalLink className="size-4" />Review</button>
          <button disabled={busy === k} onClick={() => act(k, () => supabase!.rpc("image_retry", { p_map: Number(r.item_id) }))} className={button({ variant: "ghost", size: "sm" })}>
            {busy === k ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuRefreshCw className="size-4" />}Retry next run</button>
          <button onClick={() => navigate("/admin?tab=images")} className={button({ variant: "ghost", size: "sm" })}><LuUpload className="size-4" />Upload</button>
        </>);
      case "failed_sync":
        return <a href="https://github.com/txngu/noctaris/actions" target="_blank" rel="noopener noreferrer" className={button({ variant: "outline", size: "sm" })}><LuExternalLink className="size-4" />Open GitHub Actions</a>;
      default:
        return null;
    }
  };

  const sel = (label: string, value: string, set: (v: string) => void, opts: [string, string][], key: keyof Issue) => (
    <label className="block text-[12.5px] font-semibold text-muted">{label}
      <select value={value} onChange={(e) => set(e.target.value)} className="mt-1 block h-10 w-full rounded-[8px] border border-line bg-surface px-2 text-[13.5px] font-normal text-ink">
        <option value="">All ({(rows ?? []).filter((r) => (key === "game" || !game || r.game === game) && (key === "category" || !cat || r.category === cat) && (key === "issue" || !type || r.issue === type)).length})</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l} ({countBy(key, v)})</option>)}
      </select>
    </label>
  );

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuTriangleAlert className="size-6 text-sale" /> Needs attention</h1>
        <p className="mt-1 text-[14px] text-muted">Everything that needs an admin decision: pictures, sets, product data and failed runs. Combine the filters (e.g. Pokémon → Sealed products → Missing product image). The list is calculated from the current data each time, so an issue disappears as soon as it is really fixed – nothing has to be dismissed by hand.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
          <button disabled={!linkCtx || (!!all && "progress" in all)} onClick={() => void recheckAll()} className={button({ variant: "outline", size: "sm" })}>
            {all && "progress" in all ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuRefreshCw className="size-4" />}Recheck all card links</button>
          <span className="text-muted">
            {lastRun?.finished_at ? `Last check ${new Date(lastRun.finished_at).toLocaleString()} (${lastRun.source === "import" ? "after Excel import" : "manual"}): ${lastRun.checked} checked, ${lastRun.linked + lastRun.relinked} fixed, ${lastRun.unlinked} wrong pictures removed, ${lastRun.attention} open.` : "Checks set code, language, number and name of every card product; fixes only sure cases. Stock and prices are never changed."}
          </span>
        </div>
        {all && <RecheckSummary r={all} />}
      </header>
      <div className="grid gap-3 sm:grid-cols-3">
        {sel("Game", game, setGame, GAMES.map((g) => [g, t(`games.${g}`)]), "game")}
        {sel("Category", cat, setCat, Object.entries(CATEGORIES), "category")}
        {sel("Issue", type, setType, Object.entries(ISSUES), "issue")}
      </div>
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}
      {rows && shown.length > 0 && (
        <p className="text-[13px] text-muted">
          {shown.length} issue{shown.length === 1 ? "" : "s"} on <b className="text-ink">{new Set(shown.map((r) => r.item_id)).size}</b> different products/sets
          {" "}– one product can have two issues (e.g. “not linked” and “no picture”, which a link usually fixes together).
        </p>
      )}
      {!rows ? <div className="h-40 animate-pulse rounded-tile bg-sunken" /> : !shown.length ? (
        <p className="flex items-center gap-2 rounded-tile border border-line bg-surface p-5 text-[15px] font-semibold text-ok shadow-tile"><LuCheck className="size-5" /> Nothing to do{game || cat || type ? " for these filters" : ""}.</p>
      ) : (
        <ul className="divide-y divide-line rounded-tile border border-line bg-surface shadow-tile">
          {shown.slice(0, 500).map((r) => (
            <li key={`${r.issue}-${r.item_id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13.5px]">
              <CardImage src={r.image} alt="" fit="cover" className="h-14 w-10 shrink-0 rounded" />
              <span className="min-w-[200px] flex-1">
                <span className="block font-bold">{displayCardName(r.name)}</span>
                <span className="block text-[12px] text-muted">
                  {[ISSUES[r.issue] ?? r.issue, r.game ? t(`games.${r.game}`) : null, CATEGORIES[r.category], r.set_name, r.detail, r.provider, new Date(r.detected_at).toLocaleDateString()].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2">{actions(r)}</span>
            </li>
          ))}
          {shown.length > 500 && <li className="px-4 py-3 text-[13px] text-muted">… {shown.length - 500} more – narrow the filters.</li>}
        </ul>
      )}
    </div>
  );
}
