// "Add cards" window: Single cards (search, filters, 12 suggestions), Sets (by series, placement, variants,
// capacity review) and the Tray. English and Japanese printings only (decided 7 Dec 2026).
import { useEffect, useRef, useMemo, useState } from "react";
import { LuX, LuSearch, LuPlus, LuMinus, LuInbox, LuLayers, LuSquareStack, LuChevronDown, LuLoaderCircle, LuTrash2, LuCheck, LuRotateCcw, LuArrowLeft } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { formatPrice } from "../../lib/format";
import { cn } from "../../lib/cn";
import { CardImage } from "../../components/ui/CardImage";
import { button } from "../../components/ui/Button";
import {
  SUBTYPES, VARIANTS, fetchPrices, maxCapacity, fetchSetCards3, fetchSets3, priceKey, searchCards3, suggestCards, variantsOf,
  type CardInfo, type Draft, type Limits, type PriceRow, type SearchParams, type SetRow3, type Variant,
} from "../../data/binder3";
import * as Ops from "../../data/binderOps";
import type { Tray } from "./useTray";
import { Switch } from "./ui";
import { eraLabel, eraShort, rarityLabel } from "../../data/jpEras";
import { usePokedex } from "../../data/pokedex";
import { langCode } from "../../components/db/games";
import { displaySetName, displayCardName } from "../../lib/displayName";
import { matchesSearch } from "../../shared/searchText.mjs";

export type AddTab = "single" | "sets" | "tray";
/** What happened after "Add": saved in the database, failed (nothing changed, selection kept) or a question dialog took over. */
export type PlaceResult = { status: "saved"; n: number } | { status: "failed" } | { status: "asked" };
type Lang = "en" | "ja";
type Pick = { card: CardInfo; variant: Variant; qty: number };
const pickKey = (id: number, v: Variant) => `${id}|${v}`;
const FILTER_KEY = "noc-binder-filters";
type Filters = Omit<SearchParams, "page" | "lang">;
const NO_FILTERS: Filters = { q: "", set_id: null, rarity: "", artist: "", category: "", subtype: "", sort: "release_desc", stock: false };
const SORTS = ["release_desc", "release_asc", "name_asc", "name_desc", "number_asc", "rarity_asc", "rarity_desc", "dex_asc", "dex_desc"] as const;

export function AddCards3(p: {
  tab: AddTab; setTab: (t: AddTab) => void; onClose: () => void; tray: Tray; draft: Draft; limits: Limits; curPage: number;
  addCurrentPage: boolean; setAddCurrentPage: (v: boolean) => void;
  onPlace: (list: Ops.NewCard[]) => Promise<PlaceResult>; onApplySet: (plan: Ops.SetPlan, placement: Ops.Placement, buffer: number, setName: string, lang: string) => Promise<PlaceResult>;
}) {
  const { t } = useI18n();
  const [lng, setLng] = useState<Lang>(() => (localStorage.getItem("noc-binder-lang") === "ja" ? "ja" : "en"));
  useEffect(() => { try { localStorage.setItem("noc-binder-lang", lng); } catch { /* ignore */ } }, [lng]);
  // Registered once (see Dialog): re-registering on every render could drop the Escape key.
  const closeRef = useRef(p.onClose);
  closeRef.current = p.onClose;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);
  const nav = (k: AddTab, icon: React.ReactNode, label: string, badge?: number) => (
    <button role="tab" aria-selected={p.tab === k} onClick={() => p.setTab(k)}
      className={cn("flex items-center gap-2 rounded-[8px] px-3 py-2 text-left text-[13.5px] font-semibold", p.tab === k ? "bg-tint text-tint-ink" : "text-muted hover:bg-sunken hover:text-ink")}>
      {icon}<span className="flex-1">{label}</span>{badge ? <span className="rounded-full bg-brand px-1.5 text-[11px] text-white">{badge}</span> : null}
    </button>
  );
  return (
    <div role="dialog" aria-modal="true" aria-label={t("bnd.addCards")} className="fixed inset-0 z-[78] grid place-items-center bg-night/70 p-0 text-ink backdrop-blur-[2px] sm:p-4" onClick={p.onClose}>
      <div className="anim-pop flex h-[100dvh] w-full max-w-[1240px] flex-col overflow-hidden bg-surface shadow-pop sm:h-[94dvh] sm:rounded-[16px]" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-5">
          <h2 className="flex-1 text-[17px] font-extrabold">{t("bnd.addCards")}</h2>
          {p.tab !== "tray" && (
            <div role="tablist" aria-label={t("bnd.cardLanguage")} className="flex rounded-[9px] border border-line p-0.5 text-[13px] font-semibold">
              {(["en", "ja"] as Lang[]).map((l) => (
                <button key={l} role="tab" aria-selected={lng === l} onClick={() => setLng(l)} className={cn("rounded-[7px] px-3 py-1", lng === l ? "bg-brand text-white" : "text-muted hover:text-ink")}>{t(`bnd.lang.${l}`)}</button>
              ))}
            </div>
          )}
          <button onClick={p.onClose} aria-label={t("bnd.close")} className="grid size-9 place-items-center rounded-full hover:bg-sunken"><LuX className="size-5" /></button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div role="tablist" aria-label={t("bnd.addCards")} className="flex shrink-0 gap-1 border-b border-line p-2 md:w-[190px] md:flex-col md:border-b-0 md:border-r">
            {nav("single", <LuSquareStack className="size-4" />, t("bnd.singleCards"))}
            {nav("sets", <LuLayers className="size-4" />, t("bnd.sets"))}
            {nav("tray", <LuInbox className="size-4" />, t("bnd.tray"), p.tray.count)}
          </div>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {p.tab === "single" && <SingleCards {...p} lng={lng} />}
            {p.tab === "sets" && <SetsTab {...p} lng={lng} setLng={setLng} />}
            {p.tab === "tray" && <TrayTab {...p} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function usePrices(cards: CardInfo[], lng: Lang) {
  const [prices, setPrices] = useState<Map<string, PriceRow>>(new Map());
  const sig = cards.map((c) => c.id).join(",");
  useEffect(() => {
    if (!supabase || !cards.length) return;
    fetchPrices(supabase, cards.flatMap((c) => variantsOf(c).map((v) => ({ card_id: c.id, lang: lng, variant: v })))).then((m) => setPrices((o) => new Map([...o, ...m]))).catch(() => undefined);
  }, [sig, lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return prices;
}

function SingleCards(p: Parameters<typeof AddCards3>[0] & { lng: Lang }) {
  const { t, lang } = useI18n();
  const dex = usePokedex();
  const { lng } = p;
  const [persist, setPersist] = useState(() => !!localStorage.getItem(FILTER_KEY));
  const [f, setF] = useState<Filters>(() => { try { return { ...NO_FILTERS, ...(JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null") ?? {}) }; } catch { return NO_FILTERS; } });
  const [qInput, setQInput] = useState(f.q);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<CardInfo[] | null>(null);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<Map<string, Pick>>(new Map());
  const [variantOf, setVariantOf] = useState<Map<number, Variant>>(new Map());
  const [sets, setSets] = useState<SetRow3[]>([]);
  const [vals, setVals] = useState<{ rarities: string[]; categories: string[] }>({ rarities: [], categories: [] });
  const [showFilters, setShowFilters] = useState(false);
  const [msg, setMsg] = useState("");
  const filtered = JSON.stringify({ ...f, sort: "" }) !== JSON.stringify({ ...NO_FILTERS, sort: "" });

  useEffect(() => { const id = window.setTimeout(() => setF((x) => ({ ...x, q: qInput.trim() })), 300); return () => window.clearTimeout(id); }, [qInput]);
  useEffect(() => { try { if (persist) localStorage.setItem(FILTER_KEY, JSON.stringify(f)); else localStorage.removeItem(FILTER_KEY); } catch { /* ignore */ } }, [persist, f]);
  useEffect(() => {
    if (!supabase) return;
    fetchSets3(supabase, lng).then(setSets).catch(() => setSets([]));
    supabase.rpc("binder_filter_values", { p_lang: lng }).then(({ data }) => setVals((data as typeof vals) ?? { rarities: [], categories: [] }));
    setF((x) => ({ ...x, set_id: null, rarity: "" }));
  }, [lng]);
  useEffect(() => { setPage(0); }, [f, lng]);
  useEffect(() => {
    if (!supabase) return;
    let stop = false;
    setLoading(true);
    setErr(false);
    const job = filtered ? searchCards3(supabase, { ...f, lang: lng, page }) : suggestCards(supabase, lng).then((r) => ({ rows: r, total: r.length }));
    job.then((r) => { if (stop) return; setRows((cur) => (page > 0 && cur ? [...cur, ...r.rows] : r.rows)); setTotal(r.total); })
      .catch(() => { if (!stop) setErr(true); })
      .finally(() => { if (!stop) setLoading(false); });
    return () => { stop = true; };
  }, [f, lng, page, filtered]);
  const prices = usePrices(rows ?? [], lng);

  const vOf = (c: CardInfo) => variantOf.get(c.id) ?? variantsOf(c)[0];
  const toggle = (c: CardInfo) => setSel((m) => { const n = new Map(m); const k = pickKey(c.id, vOf(c)); if (n.has(k)) n.delete(k); else n.set(k, { card: c, variant: vOf(c), qty: 1 }); return n; });
  const setQty = (k: string, q: number) => setSel((m) => { const n = new Map(m); const x = n.get(k); if (!x) return m; if (q <= 0) n.delete(k); else n.set(k, { ...x, qty: Math.min(99, q) }); return n; });
  const picks = [...sel.values()];
  const count = picks.reduce((a, x) => a + x.qty, 0);
  const flash = (s: string) => { setMsg(s); window.setTimeout(() => setMsg(""), 2500); };
  const [adding, setAdding] = useState(false);
  // Only the button at the bottom puts cards into the binder – after the database confirmed it, the window closes
  // and the binder shows "N cards added". If saving fails, nothing changes and the selection stays.
  const addNow = async (list: Pick[]) => {
    if (adding || !list.length) return;
    setAdding(true);
    const r = await p.onPlace(list.map((x) => ({ ...x, lang: lng })));
    setAdding(false);
    if (r.status === "saved" || r.status === "asked") { setSel(new Map()); p.onClose(); }
    else flash(t("bnd.addFailedKept"));
  };
  const toTray = () => { p.tray.add(picks.map((x) => ({ ...x, lang: lng }))); setSel(new Map()); flash(t("bnd.toTrayDone", { n: count })); };

  const field = "h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[13px]";
  const filtersUi = (
    <div className="space-y-3 text-[13px]">
      <label className="block font-semibold">{t("bnd.sortBy")}<select value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} className={cn(field, "mt-1 font-normal")}>{SORTS.map((s) => <option key={s} value={s}>{t(`bnd.sort.${s}`)}</option>)}</select></label>
      <label className="block font-semibold">{t("bnd.subtype")}<select value={f.subtype} onChange={(e) => setF({ ...f, subtype: e.target.value })} className={cn(field, "mt-1 font-normal")}><option value="">{t("bnd.all")}</option>{SUBTYPES.map((s) => <option key={s} value={s}>{s === "LvX" ? "Level-Up (LV.X)" : s}</option>)}</select></label>
      <label className="block font-semibold">{t("bnd.supertype")}<select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={cn(field, "mt-1 font-normal")}><option value="">{t("bnd.all")}</option>{vals.categories.map((c) => <option key={c} value={c}>{t(`bnd.cat.${c}`) === `bnd.cat.${c}` ? c : t(`bnd.cat.${c}`)}</option>)}</select></label>
      <label className="block font-semibold">{t("bnd.f.rarity")}<select value={f.rarity} onChange={(e) => setF({ ...f, rarity: e.target.value })} className={cn(field, "mt-1 font-normal")}><option value="">{t("bnd.all")}</option>{vals.rarities.map((r) => <option key={r} value={r}>{rarityLabel(r)}</option>)}</select></label>
      <label className="block font-semibold">{t("bnd.f.artist")}<input value={f.artist} onChange={(e) => setF({ ...f, artist: e.target.value })} placeholder={t("bnd.artistPh")} className={cn(field, "mt-1 font-normal")} /></label>
      <label className="block font-semibold">{t("bnd.f.set")}<select value={f.set_id ?? ""} onChange={(e) => setF({ ...f, set_id: e.target.value ? Number(e.target.value) : null })} className={cn(field, "mt-1 font-normal")}><option value="">{t("bnd.all")}</option>{sets.map((s) => <option key={s.id} value={s.id}>{s.name_noctaris ?? s.name}</option>)}</select></label>
      <Switch checked={persist} onChange={setPersist} label={t("bnd.keepFilters")} />
      <button onClick={() => { setF(NO_FILTERS); setQInput(""); }} className="flex items-center gap-1.5 font-semibold text-link hover:underline"><LuRotateCcw className="size-3.5" />{t("bnd.resetFilters")}</button>
    </div>
  );

  return (
    <>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[220px] shrink-0 overflow-y-auto border-r border-line p-4 lg:block">{filtersUi}</aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-line p-3">
            <label className="relative flex-1">
              <span className="sr-only">{t("bnd.searchCards")}</span>
              <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <input autoFocus value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder={t("bnd.searchCardsPh")} className="h-10 w-full rounded-[9px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
            </label>
            <button onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} className={cn(button({ variant: "outline", size: "sm" }), "lg:hidden")}>{t("bnd.filters")}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
            <button
              role="switch"
              aria-checked={f.stock}
              onClick={() => setF({ ...f, stock: !f.stock })}
              className={cn("inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[13px] font-semibold transition", f.stock ? "border-ok bg-ok/12 text-ok" : "border-line text-muted hover:border-ok/50 hover:text-ink")}
            >
              <span className={cn("grid size-4 place-items-center rounded-full border", f.stock ? "border-ok bg-ok text-white" : "border-line")}>{f.stock && <LuCheck className="size-3" />}</span>
              {t("bnd.onlyStock")}
            </button>
            <span className="text-[12px] text-faint">{f.stock ? t("bnd.onlyStockOn", { lang: t(`bnd.lang.${lng}`) }) : t("bnd.onlyStockOff")}</span>
          </div>
          {showFilters && <div className="border-b border-line p-4 lg:hidden">{filtersUi}</div>}
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            <p className="mb-3 text-[12.5px] text-muted">{filtered ? t(f.stock ? "bnd.resultsStock" : "bnd.results", { n: total }) : t("bnd.suggestions")}</p>
            {err && <p className="rounded-[10px] bg-sale/10 p-3 text-[13px] text-sale">{t("bnd.searchError")}</p>}
            {!rows && !err && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-[63/100] animate-pulse rounded-[10px] bg-sunken" />)}</div>}
            {rows && !rows.length && !loading && <p className="py-10 text-center text-[14px] text-muted">{t(f.stock ? "bnd.noCardsStock" : "bnd.noCards")}</p>}
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {(rows ?? []).map((c) => {
                const v = vOf(c);
                const k = pickKey(c.id, v);
                const s = sel.get(k);
                const price = prices.get(priceKey(c.id, lng, v));
                const vs = variantsOf(c);
                const name = displayCardName(c.names?.[lang] ?? c.name, dex, c.names);
                return (
                  <li key={c.id} className={cn("flex flex-col rounded-[12px] border bg-surface p-2 transition", s ? "border-accent ring-2 ring-accent/35" : "border-line")}>
                    <button onClick={() => toggle(c)} aria-pressed={!!s} aria-label={t(s ? "bnd.unselect" : "bnd.select", { name })} className="relative">
                      <CardImage src={c.image_small ?? c.image_large} alt="" label={name} className="aspect-[63/88] w-full rounded-[7px]" />
                      {s && <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-accent text-on-accent shadow"><LuCheck className="size-4" /></span>}
                      {c.in_stock && <span className="absolute bottom-1.5 left-1.5 rounded-[5px] bg-ok px-1.5 py-0.5 text-[10.5px] font-bold text-white shadow">{t("bnd.inStock")}</span>}
                    </button>
                    <p className="mt-2 line-clamp-1 text-[13.5px] font-bold" title={name}>{name}</p>
                    <p className="line-clamp-1 text-[12px] text-muted">{c.set_name}</p>
                    <p className="flex items-center justify-between gap-2 text-[12px] text-muted"><span>#{c.number}{c.set_total ? `/${c.set_total}` : ""}</span><span className="truncate">{c.rarity}</span></p>
                    <p className="mt-0.5 h-5 text-[13px] font-bold text-ok">{price ? formatPrice(price.price_cents, lang) : ""}</p>
                    {vs.length > 1 && (
                      <select value={v} onChange={(e) => setVariantOf((m) => new Map(m).set(c.id, e.target.value as Variant))} aria-label={t("bnd.f.variant")} className="mt-1 h-8 rounded-[7px] border border-line bg-surface px-1.5 text-[12.5px]">
                        {vs.map((x) => <option key={x} value={x}>{t(`bnd.var.${x}`)}</option>)}
                      </select>
                    )}
                    <div className="mt-auto flex items-center gap-1.5 pt-2">
                      {s ? (
                        <span className="flex flex-1 items-center justify-between rounded-[8px] border border-line">
                          <button onClick={() => setQty(k, s.qty - 1)} aria-label={t("bnd.less")} className="grid size-8 place-items-center"><LuMinus className="size-3.5" /></button>
                          <b className="text-[13px] tabular-nums">{s.qty}</b>
                          <button onClick={() => setQty(k, s.qty + 1)} aria-label={t("bnd.more")} className="grid size-8 place-items-center"><LuPlus className="size-3.5" /></button>
                        </span>
                      ) : (
                        <button onClick={() => toggle(c)} aria-pressed={false} aria-label={t("bnd.select", { name })} className="flex h-8 flex-1 items-center justify-center gap-1 rounded-[8px] bg-accent text-[12.5px] font-semibold text-on-accent transition hover:bg-accent-hover active:translate-y-px"><LuPlus className="size-3.5" />{t("bnd.selectOne")}</button>
                      )}
                      {s && (
                        <button onClick={() => toggle(c)} aria-pressed aria-label={t("bnd.unselect", { name })} title={t("bnd.unselect", { name })} className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-accent text-on-accent hover:bg-accent-hover"><LuCheck className="size-4" /></button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {filtered && rows && rows.length < total && (
              <div className="mt-4 text-center"><button disabled={loading} onClick={() => setPage(page + 1)} className={button({ variant: "outline", size: "sm" })}>{loading ? <LuLoaderCircle className="size-4 animate-spin" /> : null}{t("bnd.loadMore")}</button></div>
            )}
          </div>
        </div>
      </div>
      <footer className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
        <div className="w-full sm:w-auto sm:min-w-[260px]"><Switch checked={p.addCurrentPage} onChange={p.setAddCurrentPage} label={t("bnd.addCurrentPage", { page: p.curPage + 1 })} /></div>
        {msg && <span role="status" className="text-[13px] font-semibold text-ok">{msg}</span>}
        <span className="ml-auto text-[13px] text-muted">{t("bnd.selected", { n: count })}</span>
        <button disabled={!count || adding} onClick={() => setSel(new Map())} className={button({ variant: "ghost", size: "sm" })}>{t("bnd.clearSel")}</button>
        <button disabled={!count || adding} onClick={toTray} className={button({ variant: "outline", size: "sm" })}><LuInbox className="size-4" />{t("bnd.toTray")}</button>
        <button disabled={!count || adding} onClick={() => addNow(picks)} className={cn(button({ variant: "accent", size: "sm" }), "min-w-36")}>
          {adding ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuPlus className="size-4" />}{adding ? t("bnd.adding") : t(count === 1 ? "bnd.addOneCard" : "bnd.addN", { n: count })}
        </button>
      </footer>
    </>
  );
}

function SetsTab(p: Parameters<typeof AddCards3>[0] & { lng: Lang; setLng: (l: Lang) => void }) {
  const { t } = useI18n();
  const [sets, setSets] = useState<SetRow3[] | null>(null);
  // The other catalogue (English ↔ Japanese) – so a search can say "found in the English sets" instead of "no sets".
  const [other, setOther] = useState<SetRow3[] | null>(null);
  useEffect(() => { setOther(null); if (supabase) fetchSets3(supabase, p.lng === "ja" ? "en" : "ja").then(setOther).catch(() => setOther([])); }, [p.lng]);
  const [q, setQ] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [chosen, setChosen] = useState<SetRow3 | null>(null);
  useEffect(() => { setSets(null); if (supabase) fetchSets3(supabase, p.lng).then(setSets).catch(() => setSets([])); }, [p.lng]);
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const m = new Map<string, SetRow3[]>();
    for (const x of sets ?? []) {
      if (s && !matchesSearch([x.name, x.name_noctaris ?? "", x.code ?? "", x.series ?? "", eraShort(x.series)], s)) continue;
      const k = eraLabel(x.series) || t("bnd.otherSeries");
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(x);
    }
    return [...m.entries()]; // sets come newest first, so series are in release order (newest era first)
  }, [sets, q, t]);
  if (chosen) return <SetConfig set={chosen} back={() => setChosen(null)} {...p} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line p-3">
        <label className="relative block">
          <span className="sr-only">{t("bnd.searchSets")}</span>
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("bnd.searchSetsPh")} className="h-10 w-full rounded-[9px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        {!sets && <div className="h-40 animate-pulse rounded-[12px] bg-sunken" />}
        {sets && !groups.length && (() => {
          const s = q.trim().toLowerCase();
          const elsewhere = s ? (other ?? []).filter((x) => matchesSearch([x.name, x.name_noctaris ?? "", x.code ?? ""], s)).length : 0;
          return (
            <div className="py-10 text-center text-muted">
              <p>{t("bnd.noSets")}</p>
              {elsewhere > 0 && (
                <button onClick={() => p.setLng(p.lng === "ja" ? "en" : "ja")} className={cn(button({ variant: "outline", size: "sm" }), "mt-3")}>
                  {t("bnd.foundInOther", { n: elsewhere, lang: t(`bnd.lang.${p.lng === "ja" ? "en" : "ja"}`) })}
                </button>
              )}
            </div>
          );
        })()}
        {groups.map(([series, list]) => {
          const isClosed = closed.has(series);
          return (
            <section key={series} className="mb-4">
              <button onClick={() => setClosed((c) => { const n = new Set(c); if (n.has(series)) n.delete(series); else n.add(series); return n; })} aria-expanded={!isClosed}
                className="mb-2 flex w-full items-center gap-2 text-left text-[12.5px] font-extrabold tracking-wide text-muted">
                <LuChevronDown className={cn("size-4 transition", isClosed && "-rotate-90")} />{series}<span className="font-semibold text-faint">{list.length}</span>
              </button>
              {!isClosed && (
                <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {list.map((s) => (
                    <li key={s.id}>
                      <button onClick={() => setChosen(s)} className="flex w-full items-center gap-3 rounded-[10px] border border-line bg-surface p-2.5 text-left hover:border-brand">
                        <span className="grid h-10 w-16 shrink-0 place-items-center">{s.logo_url || s.symbol_url ? <img src={(s.logo_url ?? s.symbol_url)!} alt="" loading="lazy" className="max-h-10 max-w-16 object-contain" /> : <span className="text-[11px] font-bold text-faint">{s.code}</span>}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-bold">{displaySetName(s)}</span>
                          <span className="block truncate text-[12px] text-muted">{t("bnd.nCards", { n: s.card_count_official ?? s.card_count_total ?? s.cards_available })} · {s.release_date?.slice(0, 4) ?? "–"} · {eraShort(s.series)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function SetConfig(p: Parameters<typeof AddCards3>[0] & { lng: Lang; set: SetRow3; back: () => void }) {
  const { t } = useI18n();
  const [cards, setCards] = useState<CardInfo[] | null>(null);
  const [err, setErr] = useState(false);
  const [variants, setVariants] = useState<Variant[]>(["normal"]);
  const [placement, setPlacement] = useState<Ops.Placement>(p.draft.items.length ? "end" : "replace");
  const [buffer, setBuffer] = useState(0);
  const [review, setReview] = useState(false);
  const [sure, setSure] = useState(false);
  useEffect(() => { if (supabase) fetchSetCards3(supabase, p.set.id).then(setCards).catch(() => setErr(true)); }, [p.set.id]);
  const counts = useMemo(() => Object.fromEntries(VARIANTS.map((v) => [v, (cards ?? []).filter((c) => variantsOf(c).includes(v)).length])) as Record<Variant, number>, [cards]);
  const plan = useMemo(() => Ops.planSet(cards ?? [], variants), [cards, variants]);
  const imp = Ops.setImpact(p.draft, plan.copies.length, placement, placement === "replace" ? 0 : buffer);
  const over = (placement === "replace" ? 0 : p.draft.items.length) + plan.copies.length > maxCapacity(p.limits, p.draft.slots) || imp.pagesAfter > p.limits.binder_max_pages;
  const name = displaySetName(p.set);
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    if (busy) return;
    setBusy(true);
    const r = await p.onApplySet(plan, placement, placement === "replace" ? 0 : buffer, name, p.lng);
    setBusy(false);
    if (r.status !== "failed") p.onClose();
  };
  const radio = (k: Ops.Placement) => (
    <label key={k} className={cn("flex cursor-pointer gap-3 rounded-[10px] border p-3", placement === k ? "border-brand bg-tint/40" : "border-line")}>
      <input type="radio" name="placement" checked={placement === k} onChange={() => { setPlacement(k); setSure(false); }} className="mt-1 accent-brand" />
      <span><b className="block text-[14px]">{t(`bnd.place.${k}`)}</b><span className="text-[12.5px] text-muted">{t(`bnd.place.${k}Hint`)}</span></span>
    </label>
  );
  const line = (k: string, v: string | number, strong?: boolean) => <div className="flex justify-between border-b border-line py-1.5 last:border-0"><span className="text-muted">{k}</span><span className={strong ? "font-bold" : ""}>{v}</span></div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <button onClick={review ? () => setReview(false) : p.back} className={button({ variant: "ghost", size: "sm" })}><LuArrowLeft className="size-4" />{t("bnd.back")}</button>
        <h3 className="min-w-0 truncate text-[15px] font-extrabold">{name}</h3>
        <span className="text-[12.5px] text-muted">{eraLabel(p.set.series)} · {p.set.release_date?.slice(0, 4)}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {err && <p className="text-sale">{t("bnd.searchError")}</p>}
        {!cards && !err && <p className="flex items-center gap-2 text-muted"><LuLoaderCircle className="size-4 animate-spin" />{t("bnd.loading")}</p>}
        {cards && !review && (
          <div className="mx-auto grid max-w-[820px] gap-6 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-[13px] font-extrabold uppercase tracking-wide text-muted">{t("bnd.variants")}</h4>
              <div className="space-y-1.5">
                {VARIANTS.filter((v) => counts[v] > 0).map((v) => (
                  <label key={v} className="flex cursor-pointer items-center gap-3 rounded-[9px] border border-line px-3 py-2">
                    <input type="checkbox" checked={variants.includes(v)} onChange={(e) => setVariants((cur) => (e.target.checked ? [...cur, v] : cur.filter((x) => x !== v)))} className="size-4 accent-brand" />
                    <span className="flex-1 text-[14px] font-semibold">{t(`bnd.var.${v}`)}</span><span className="text-[12.5px] text-muted">{t("bnd.nCards", { n: counts[v] })}</span>
                  </label>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-muted">{t("bnd.variantsHint")}</p>
              {plan.noData > 0 && <p className="mt-1 text-[12px] text-low">{t("bnd.variantsNoData", { n: plan.noData })}</p>}
            </div>
            <div>
              <h4 className="mb-2 text-[13px] font-extrabold uppercase tracking-wide text-muted">{t("bnd.placement")}</h4>
              <div className="space-y-2">{(["replace", "start", "end"] as Ops.Placement[]).map(radio)}</div>
              {placement !== "replace" && (
                <label className="mt-3 flex items-center justify-between gap-3 text-[13.5px]">{t("bnd.bufferPages")}
                  <select value={buffer} onChange={(e) => setBuffer(Number(e.target.value))} className="h-9 rounded-[8px] border border-line bg-surface px-2">{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</select>
                </label>
              )}
            </div>
          </div>
        )}
        {cards && review && (
          <div className="mx-auto max-w-[520px] text-[14px]">
            <h4 className="mb-2 text-[13px] font-extrabold uppercase tracking-wide text-muted">{t("bnd.review")}</h4>
            {line(t("bnd.f.set"), name, true)}
            {line(t("bnd.variants"), variants.map((v) => t(`bnd.var.${v}`)).join(", "))}
            {line(t("bnd.placement"), t(`bnd.place.${placement}`))}
            {line(t("bnd.cardsSelected"), plan.copies.length, true)}
            {line(t("bnd.capBefore"), `${imp.capacityBefore} (${t("bnd.pagesN", { n: p.draft.pages })})`)}
            {line(t("bnd.occupied"), imp.occupied)}
            {line(t("bnd.addPositions"), imp.addPositions)}
            {line(t("bnd.pagesNeeded"), `+${imp.pagesAdded}`)}
            {line(t("bnd.capAfter"), `${imp.capacityAfter} (${t("bnd.pagesN", { n: imp.pagesAfter })})`, true)}
            {over && <p className="mt-3 rounded-[9px] bg-sale/10 p-3 text-[13px] text-sale">{t("bnd.overLimit", { cards: maxCapacity(p.limits, p.draft.slots), pages: p.limits.binder_max_pages })}</p>}
            {placement === "replace" && p.draft.items.length > 0 && (
              <label className="mt-3 flex items-start gap-2 rounded-[9px] border border-sale-soft bg-sale/10 p-3 text-[13px] text-sale dark:bg-sale/20 dark:text-sale-soft">
                <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5 size-4" />{t("bnd.replaceWarn", { n: p.draft.items.length })}
              </label>
            )}
            <p className="mt-3 text-[12.5px] text-muted">{t("bnd.reviewSaveHint")}</p>
          </div>
        )}
      </div>
      <footer className="flex justify-end gap-2 border-t border-line px-4 py-3">
        {!review ? (
          <button disabled={!cards || !plan.copies.length} onClick={() => setReview(true)} className={button({ size: "sm" })}>{t("bnd.continueReview", { n: plan.copies.length })}</button>
        ) : (
          <button disabled={busy || over || !plan.copies.length || (placement === "replace" && p.draft.items.length > 0 && !sure)} onClick={apply} className={button({ variant: "accent", size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCheck className="size-4" />}{busy ? t("bnd.adding") : t("bnd.confirmAdd")}</button>
        )}
      </footer>
    </div>
  );
}

function TrayTab(p: Parameters<typeof AddCards3>[0]) {
  const { t, lang } = useI18n();
  const dex = usePokedex();
  const [preview, setPreview] = useState<CardInfo | null>(null);
  const { tray } = p;
  const [busy, setBusy] = useState(false);
  const placeAll = async () => {
    if (busy) return;
    setBusy(true);
    const r = await p.onPlace(tray.items.map((x) => ({ card: x.card, variant: x.variant, lang: x.lang, qty: x.qty })));
    setBusy(false);
    if (r.status !== "failed") { tray.clear(); p.onClose(); }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="mb-3 text-[13px] text-muted">{t("bnd.trayHint")}</p>
        {!tray.items.length && <p className="py-10 text-center text-muted">{t("bnd.trayEmpty")}</p>}
        <ul className="space-y-2">
          {tray.items.map((x) => (
            <li key={`${x.card.id}|${x.variant}|${x.lang}`} className="flex items-center gap-3 rounded-[10px] border border-line p-2">
              <button onClick={() => setPreview(x.card)} aria-label={t("bnd.preview")}><CardImage src={x.card.image_small} alt="" fit="cover" className="h-[70px] w-[50px] rounded-[4px]" /></button>
              <span className="min-w-0 flex-1 text-[13px]">
                <b className="block truncate text-[14px]">{displayCardName(x.card.names?.[lang] ?? x.card.name, dex, x.card.names)}</b>
                <span className="block truncate text-muted">{x.card.set_name} · #{x.card.number}{x.card.set_total ? `/${x.card.set_total}` : ""}</span>
                <span className="block truncate text-muted">{x.card.rarity}{x.variant !== "normal" ? ` · ${t(`bnd.var.${x.variant}`)}` : ""} · {langCode(x.lang)}</span>
              </span>
              <span className="flex items-center rounded-[8px] border border-line">
                <button onClick={() => tray.setQty(x, x.qty - 1)} aria-label={t("bnd.less")} className="grid size-8 place-items-center"><LuMinus className="size-3.5" /></button>
                <b className="w-6 text-center text-[13px]">{x.qty}</b>
                <button onClick={() => tray.setQty(x, x.qty + 1)} aria-label={t("bnd.more")} className="grid size-8 place-items-center"><LuPlus className="size-3.5" /></button>
              </span>
              <button onClick={() => tray.setQty(x, 0)} aria-label={t("bnd.remove")} className="grid size-8 place-items-center rounded-full text-sale hover:bg-sale/10"><LuTrash2 className="size-4" /></button>
            </li>
          ))}
        </ul>
      </div>
      <footer className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
        <div className="w-full sm:w-auto sm:min-w-[260px]"><Switch checked={p.addCurrentPage} onChange={p.setAddCurrentPage} label={t("bnd.addCurrentPage", { page: p.curPage + 1 })} /></div>
        <button disabled={!tray.items.length} onClick={tray.clear} className={cn(button({ variant: "ghost", size: "sm" }), "ml-auto")}>{t("bnd.clearTray")}</button>
        <button disabled={!tray.items.length || busy} onClick={placeAll} className={button({ variant: "accent", size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuPlus className="size-4" />}{busy ? t("bnd.adding") : t("bnd.placeTray", { n: tray.count })}</button>
      </footer>
      {preview && (
        <div className="fixed inset-0 z-[85] grid place-items-center bg-black/70 p-4" onClick={() => setPreview(null)}>
          <CardImage src={preview.image_large ?? preview.image_small} alt={preview.name} className="aspect-[63/88] w-[360px] max-w-[80vw] rounded-[12px]" />
        </div>
      )}
    </div>
  );
}
