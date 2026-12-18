import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LuCheck, LuExternalLink, LuLink, LuListChecks, LuLoaderCircle, LuRefreshCw } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { navigate, useLocation } from "../../../lib/router";
import { button } from "../../../components/ui/Button";
import { CardImage } from "../../../components/ui/CardImage";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { diagnose, linkProduct, PRODUCT_FIELDS, productName, STATE_LABEL, type Diagnosis, type LinkProduct, type State, loadReferences, usesJapaneseReference } from "../../../data/cardLink";
import { LinkPanel, StateBadge, useLinkContext } from "./LinkPanel";
import { matchesSearch } from "../../../shared/searchText.mjs";

type Report = { id: number; game: string; set_text: string | null; number: string | null; name: string | null; lang: string | null; reason: string | null; note: string | null; status: string; created_at: string; product_id: string | null };

async function loadProducts(all: boolean, linked = false): Promise<LinkProduct[]> {
  if (!supabase) return [];
  const out: LinkProduct[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from("products").select(PRODUCT_FIELDS).in("kind", ["single", "graded"]);
    q = linked ? q.not("card_id", "is", null) : q.is("card_id", null);
    if (!all) q = q.eq("status", "active").gt("stock", 0);
    const { data, error } = await q.order("game").order("set_code").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as LinkProduct[]));
    if ((data ?? []).length < 1000) break;
  }
  // Korean/Chinese/Thai cards with a Japanese reference picture are solved (their own printing is not in the card database).
  if (linked) return out;
  const refs = await loadReferences(supabase, out.filter((p) => usesJapaneseReference(p.card_language)).map((p) => p.id));
  return out.filter((p) => !refs.get(p.id));
}

const MISSING: Record<string, (p: LinkProduct) => boolean> = {
  "no set": (p) => !p.set_name && !p.set_code,
  "no number": (p) => !p.card_number,
  "no card language": (p) => !p.card_language,
  "no rarity": (p) => !p.rarity,
};

/**
 * Admin → Card linking: every single card product without a link to the card database,
 * with the real reason, suggestions and the fix. Same rule as the Card pictures statistic
 * (active, in stock, single, no card) unless "also out of stock" is ticked.
 */
export function CardLinking() {
  const ctx = useLinkContext();
  const loc = useLocation();
  const focus = loc.query.get("product");
  const [all, setAll] = useState(false);
  const [checkLinked, setCheckLinked] = useState(false);
  const [rows, setRows] = useState<LinkProduct[] | null>(null);
  const [diag, setDiag] = useState<Map<string, Diagnosis>>(new Map());
  const [done, setDone] = useState(0);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(focus);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [f, setF] = useState({ state: "", game: "", set: "", lang: "", missing: "", q: "" });
  const [bulk, setBulk] = useState<{ linked: number; unresolved: number; failed: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reports, setReports] = useState<Report[] | null>(null);
  const runId = useRef(0);

  const load = useCallback(async () => {
    setErr(""); setRows(null); setDiag(new Map()); setDone(0); setSel(new Set());
    try {
      const list = [...(await loadProducts(all)), ...(checkLinked ? await loadProducts(all, true) : [])];
      // A product opened from Needs attention / the product form may be linked or out of stock: show it anyway.
      if (focus && !list.some((p) => p.id === focus) && supabase) {
        const { data } = await supabase.from("products").select(PRODUCT_FIELDS).eq("id", focus).maybeSingle();
        if (data) list.unshift(data as LinkProduct);
      }
      setRows(list);
    } catch (e) { setErr((e as Error).message); }
  }, [all, focus, checkLinked]);
  useEffect(() => { void load(); }, [load]);

  // Diagnose everything in the background (4 at a time), so the list can be filtered by problem.
  useEffect(() => {
    if (!ctx || !rows) return;
    const id = ++runId.current;
    const shared = { ...ctx, cache: new Map() };
    let i = 0;
    const out = new Map<string, Diagnosis>();
    const worker = async () => {
      while (i < rows.length && runId.current === id) {
        const p = rows[i++];
        try { out.set(p.id, await diagnose(p, shared)); } catch { /* shown as "checking" */ }
        if (runId.current === id) { setDone(out.size); if (out.size % 10 === 0 || out.size === rows.length) setDiag(new Map(out)); }
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]).then(() => runId.current === id && setDiag(new Map(out)));
    return () => { runId.current++; };
  }, [ctx, rows]);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("catalog_reports").select("*").eq("status", "open").order("created_at", { ascending: false }).limit(200).then(({ data, error }) => setReports(error ? [] : (data as Report[])));
  }, [bulk]);

  const replace = (p: LinkProduct) => {
    setRows((r) => r?.map((x) => (x.id === p.id ? p : x)) ?? r);
    if (ctx) void diagnose(p, { ...ctx, cache: new Map() }).then((d) => setDiag((m) => new Map(m).set(p.id, d)));
  };

  const shown = useMemo(() => (rows ?? []).filter((p) => {
    const d = diag.get(p.id);
    if (p.card_id && (!d || d.state === "linked") && p.id !== focus) return false; // linked correctly (or not checked yet) – nothing to do
    if (f.state && d?.state !== f.state) return false;
    if (f.game && p.game !== f.game) return false;
    if (f.lang && (p.card_language ?? "") !== f.lang) return false;
    if (f.set && `${p.set_code ?? ""} ${p.set_name ?? ""}`.trim() !== f.set) return false;
    if (f.missing && !MISSING[f.missing](p)) return false;
    if (f.q && !matchesSearch(`${p.name_de} ${p.name_en ?? ""} ${p.set_name ?? ""} ${p.set_code ?? ""} ${p.card_number ?? ""}`, f.q)) return false;
    return true;
  }), [rows, diag, f]);
  const opts = (k: (p: LinkProduct) => string) => [...new Set((rows ?? []).map(k).filter(Boolean))].sort();
  const counts = useMemo(() => { const c: Partial<Record<State, number>> = {}; for (const d of diag.values()) c[d.state] = (c[d.state] ?? 0) + 1; return c; }, [diag]);
  const unlinkedNow = (rows ?? []).filter((p) => !p.card_id && p.status === "active" && p.stock > 0).length;

  /** Retry matching for the selection: only products where exactly one card fits set + number + name are linked. */
  const retrySelected = async (linkAuto: boolean) => {
    if (!ctx || !rows) return;
    setBusy(true); setBulk(null);
    let linked = 0, unresolved = 0; const failed: string[] = [];
    for (const p of rows.filter((x) => sel.has(x.id))) {
      try {
        const d = await diagnose(p, { ...ctx, cache: new Map() });
        if (linkAuto && (d.state === "auto" || (d.state === "wrong" && d.suggestions[0]?.level === "exact" && d.suggestions.filter((x) => x.level === "exact").length === 1)) && d.suggestions[0]) {
          await linkProduct(ctx.db, p.id, d.suggestions[0].card.id, true, { price_cents: p.price_cents, stock: p.stock });
          const np = { ...p, card_id: d.suggestions[0].card.id };
          setRows((r) => r?.map((x) => (x.id === p.id ? np : x)) ?? r);
          setDiag((m) => new Map(m).set(p.id, { ...d, state: "linked", product: np, linked: d.suggestions[0].card, summary: `Linked to ${d.suggestions[0].card.name} #${d.suggestions[0].card.number}.` }));
          linked++;
        } else { setDiag((m) => new Map(m).set(p.id, d)); if (d.state !== "linked") unresolved++; }
      } catch (e) { failed.push(`${productName(p)}: ${(e as Error).message}`); }
    }
    setBulk({ linked, unresolved, failed }); setBusy(false); setSel(new Set());
  };

  const sel2 = (id: string, on: boolean) => setSel((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const autoInView = shown.filter((p) => { const d = diag.get(p.id); return d?.state === "auto" || (d?.state === "wrong" && d.suggestions.filter((x) => x.level === "exact").length === 1); });

  return (
    <div className="space-y-4">
      <p className="max-w-[820px] text-[14px] text-muted">
        Single cards without a link to the card database. Each one is checked: set → collector number → name. Only when exactly one card fits all three it can be linked automatically; everything else shows the real reason and what to change.
        Linking never changes price, stock or pictures of the product.
      </p>
      {err && <p className="text-[14px] text-sale">{err}</p>}

      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="rounded-full bg-sale/10 px-3 py-1 font-bold text-sale">{unlinkedNow} in stock, not linked</span>
        {rows && <span className="text-muted">{done < rows.length ? <><LuLoaderCircle className="mr-1 inline size-4 animate-spin" />checking {done} / {rows.length}</> : `${rows.length} checked`}</span>}
        <label className="ml-auto flex items-center gap-1.5"><input type="checkbox" checked={checkLinked} onChange={(e) => setCheckLinked(e.target.checked)} /> Also check linked cards (wrong card, set or language)</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Also out of stock / not active</label>
        <button onClick={() => void load()} className={button({ variant: "ghost", size: "sm" })}><LuRefreshCw className="size-4" /> Reload</button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => setF({ ...f, state: "" })} className={cn("rounded-full border px-3 py-1 text-[12.5px] font-semibold", !f.state ? "border-brand bg-brand text-on-brand" : "border-line bg-surface")}>All {rows?.length ?? ""}</button>
        {(Object.keys(STATE_LABEL) as State[]).filter((s) => counts[s]).map((s) => (
          <button key={s} onClick={() => setF({ ...f, state: f.state === s ? "" : s })} className={cn("rounded-full border px-3 py-1 text-[12.5px] font-semibold", f.state === s ? "border-brand bg-brand text-on-brand" : "border-line bg-surface")}>{STATE_LABEL[s]} {counts[s]}</button>
        ))}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Search name, set, number" aria-label="Search" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]" />
        <select value={f.game} onChange={(e) => setF({ ...f, game: e.target.value })} aria-label="Game" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All games</option>{opts((p) => p.game).map((g) => <option key={g}>{g}</option>)}</select>
        <select value={f.set} onChange={(e) => setF({ ...f, set: e.target.value })} aria-label="Set" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All sets</option>{opts((p) => `${p.set_code ?? ""} ${p.set_name ?? ""}`.trim()).map((g) => <option key={g}>{g}</option>)}</select>
        <select value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })} aria-label="Card language" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All card languages</option>{opts((p) => p.card_language ?? "").map((g) => <option key={g}>{g}</option>)}</select>
        <select value={f.missing} onChange={(e) => setF({ ...f, missing: e.target.value })} aria-label="Missing information" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">Any information</option>{Object.keys(MISSING).map((k) => <option key={k} value={k}>{k}</option>)}</select>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-sunken px-3 py-2 text-[13px]">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={shown.length > 0 && shown.every((p) => sel.has(p.id))} onChange={(e) => setSel(e.target.checked ? new Set(shown.map((p) => p.id)) : new Set())} /> Select all shown ({shown.length})</label>
        <span className="text-muted">{sel.size} selected</span>
        <button disabled={busy || !sel.size} onClick={() => void retrySelected(false)} className={button({ variant: "outline", size: "sm" })}><LuRefreshCw className="size-4" /> Retry matching</button>
        <button disabled={busy || !sel.size} onClick={() => void retrySelected(true)} className={button({ size: "sm" })}><LuLink className="size-4" /> Link verified matches</button>
        <button disabled={busy || !autoInView.length} onClick={() => setSel(new Set(autoInView.map((p) => p.id)))} className={button({ variant: "ghost", size: "sm" })}><LuListChecks className="size-4" /> Select the {autoInView.length} verified</button>
        {busy && <LuLoaderCircle className="size-4 animate-spin" />}
      </div>
      {bulk && (
        <p className="rounded-[10px] border border-line bg-surface px-3 py-2 text-[13px]">
          <LuCheck className="mr-1 inline size-4 text-ok" /> {bulk.linked} linked · {bulk.unresolved} still need a decision (ambiguous or wrong data – never linked automatically) · {bulk.failed.length} failed
          {bulk.failed.length > 0 && <span className="block text-sale">{bulk.failed.slice(0, 5).join(" · ")}</span>}
        </p>
      )}

      {!rows ? <p className="flex items-center gap-2 text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Loading products…</p> : (
        <ul className="divide-y divide-line rounded-[12px] border border-line bg-surface">
          {shown.length === 0 && <li className="p-6 text-center text-[14px] text-muted">{rows.length ? "No product matches these filters." : "Every product in stock is linked to the card database."}</li>}
          {shown.slice(0, 300).map((p) => {
            const d = diag.get(p.id);
            return (
              <li key={p.id} id={`p-${p.id}`} className={cn("p-3", open === p.id && "bg-canvas")}>
                <div className="flex flex-wrap items-start gap-3">
                  <input type="checkbox" checked={sel.has(p.id)} onChange={(e) => sel2(p.id, e.target.checked)} aria-label={`Select ${productName(p)}`} className="mt-1" />
                  <CardImage src={p.images?.[0]} alt={productName(p)} label={p.card_number ?? ""} className="aspect-[63/88] w-[52px] shrink-0 rounded-[5px]" />
                  <div className="min-w-[220px] flex-1 text-[13px]">
                    <b className="block text-[14px]">{productName(p)}</b>
                    <span className="block text-muted">{p.game} · {p.set_name ?? "no set"}{p.set_code ? ` (${p.set_code})` : ""} · #{p.card_number ?? "—"} · {p.card_language ?? "no language"}{p.rarity ? ` · ${p.rarity}` : ""}{p.variant ? ` · ${p.variant}` : ""}</span>
                    <span className="block text-muted">Stock {p.stock} · {formatPrice(p.price_cents, "en")}{p.status !== "active" ? ` · ${p.status}` : ""}</span>
                    {d ? <span className="mt-1 block"><StateBadge s={d.state} /> <span className="ml-1">{d.summary}</span></span> : <span className="mt-1 block text-faint">checking…</span>}
                    {d?.fix && <span className="block text-[12.5px] text-link">→ {d.fix}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button onClick={() => navigate(`/admin?tab=products&open=${p.id}&back=${encodeURIComponent("/admin?tab=linking")}`)} className={button({ variant: "outline", size: "sm" })}><LuExternalLink className="size-4" /> Open product</button>
                    <button onClick={() => setOpen(open === p.id ? null : p.id)} className={button({ size: "sm" })}><LuLink className="size-4" /> {open === p.id ? "Close" : "Fix card link"}</button>
                  </div>
                </div>
                {open === p.id && <div className="mt-3"><LinkPanel product={p} ctx={ctx} mode="live" onChanged={replace} /></div>}
              </li>
            );
          })}
          {shown.length > 300 && <li className="p-3 text-center text-[13px] text-muted">Showing 300 of {shown.length} – use the filters.</li>}
        </ul>
      )}

      <section className="rounded-[12px] border border-line bg-surface p-3">
        <h2 className="text-[15px] font-bold">Reported missing cards</h2>
        <p className="text-[12.5px] text-muted">Cards you reported because the card database does not have them. They link automatically once the data source adds them (run Retry matching after the next sync).</p>
        {reports == null ? null : reports.length === 0 ? <p className="mt-2 text-[13px] text-muted">None.</p> : (
          <ul className="mt-2 divide-y divide-line text-[13px]">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5">
                <b>{r.name}</b><span className="text-muted">{r.game} · {r.set_text} · #{r.number} · {r.lang}</span>
                {r.note && <span className="text-muted">“{r.note}”</span>}
                <button onClick={async () => { await supabase?.from("catalog_reports").update({ status: "done" }).eq("id", r.id); setReports((x) => x?.filter((y) => y.id !== r.id) ?? x); }} className={cn(button({ variant: "ghost", size: "sm" }), "ml-auto")}>Mark done</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
