import { useSettings } from "../../data/useSettings";
import { SingleTile, SinglesTable } from "../../components/shop/SingleCard";
import { groupCopies } from "../../data/cardGroups";
import { GameTabs } from "../../components/shop/GameTabs";
import { CatalogHeader } from "../../components/shop/CatalogHeader";
import { CONDITION_DOT, languageName, rarityKey, rarityName } from "../../data/cardLabels";
import { LangFlag } from "../../components/ui/LangFlag";
import { makeMatcher, usePokedex } from "../../data/pokedex";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LuLayoutGrid, LuList, LuTrendingUp, LuSearch, LuDatabase, LuSlidersHorizontal, LuX } from "react-icons/lu";
import { useI18n, pick } from "../../lib/i18n";
import { Link, useLocation } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { countBulk, fetchSinglesAll, fetchSinglesMain } from "../../data/shop";
import { productImage, GAMES, CONDITIONS, type Game, type Product } from "../../data/types";
import { StickyPanel } from "../../components/shop/StickyPanel";
import { FilterGroup, CheckList, PriceRange, Pagination } from "../../components/shop/Filters";
import { Select } from "../../components/ui/Field";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";

const PER_PAGE = 30;
type Sort = "best" | "priceDesc" | "priceAsc" | "name" | "new";
const SORTS: Sort[] = ["best", "priceDesc", "priceAsc", "name", "new"];

/** Where "Back to results" on a card page leads (the exact Single cards address with all filters). */
export const SINGLES_RETURN_KEY = "noc-singles-return";
const scrollKey = (hash: string) => `noc-scroll:${hash}`;

/** Filters live in the address (#/singles?q=…&lang=…), so reload, back and shared links keep them. */
function readState(q: URLSearchParams) {
  const num = (v: string | null) => (v && Number.isFinite(Number(v)) ? Number(v) : null);
  const pr = q.get("price")?.split("-").map(Number);
  return {
    name: q.get("q") ?? "",
    set: q.get("set") ?? "",
    langs: q.getAll("lang"),
    conds: q.getAll("cond"),
    rars: q.getAll("rar"),
    sort: (SORTS as string[]).includes(q.get("sort") ?? "") ? (q.get("sort") as Sort) : "best",
    view: q.get("view") === "list" ? ("list" as const) : ("grid" as const),
    page: Math.max(1, num(q.get("page")) ?? 1),
    cheap: q.get("bulk") === "1",
    stockOnly: q.get("stock") === "1",
    vars: q.getAll("var"),
    price: pr && pr.length === 2 && pr.every(Number.isFinite) ? ([pr[0], pr[1]] as [number, number]) : null,
  };
}

/** search: the search results page shows this page with its own header and the search filled in (/search?q=…). */
export function Singles({ search }: { search?: { q: string; header: ReactNode } } = {}) {
  const base = search ? "/search" : "/singles";
  const { t, lang } = useI18n();
  const { query } = useLocation();
  const gameParam = query.get("game");
  const game = gameParam && (GAMES as string[]).includes(gameParam) ? (gameParam as Game) : null;
  const settings = useSettings();
  const minCents = settings.singles_min_cents ?? 100;
  const [init] = useState(() => readState(query));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [name, setName] = useState(init.name);
  const [showCheap, setShowCheap] = useState(init.cheap);
  // Bulk (under the owner's minimum) is only downloaded when it is switched on or a name is searched.
  const needAll = showCheap || !!name.trim();
  const qAll = useQuery(needAll ? "singles-all" : "singles-main", needAll ? fetchSinglesAll : fetchSinglesMain);
  const bulkQ = useQuery(`singles-bulk-${game ?? "all"}`, (db) => countBulk(db, game));
  // While the full list loads after switching bulk on, keep showing the smaller list (no empty page).
  const [lastOk, setLastOk] = useState<typeof qAll | null>(null);
  useEffect(() => { if (qAll.status === "ok") setLastOk(qAll); }, [qAll]);
  const q = qAll.status === "ok" || !lastOk ? qAll : lastOk;
  // sold out = gone from the list (it stays reachable by its own link and in the search)
  const loaded = useMemo(() => (q.status === "ok" ? q.data.filter((p) => p.stock > 0 || p.status === "preorder") : []), [q]);
  // Graded cards have their own page. Bulk (below the owner's minimum price) is left out of normal browsing,
  // but a name search or the switch still finds it – nothing is deleted.
  const raw = loaded.filter((p) => p.kind === "single");
  const cheapCount = needAll && q === qAll ? raw.filter((p) => p.price_cents < minCents && (!game || p.game === game)).length : bulkQ.status === "ok" ? bulkQ.data : 0;
  const all = showCheap || name.trim() ? raw : raw.filter((p) => p.price_cents >= minCents);
  const inGame = game ? all.filter((p) => p.game === game) : all;

  const [setFilter, setSetFilter] = useState(init.set);
  const [langs, setLangs] = useState<string[]>(init.langs);
  const [conds, setConds] = useState<string[]>(init.conds);
  const [rars, setRars] = useState<string[]>(init.rars);
  const [vars, setVars] = useState<string[]>(init.vars);
  const [stockOnly, setStockOnly] = useState(init.stockOnly);
  const maxPrice = useMemo(() => Math.max(10, Math.ceil(Math.max(0, ...inGame.map((p) => p.price_cents)) / 100)), [inGame]);
  // null = no price filter (the slider shows the full range).
  const [priceSel, setPriceSel] = useState<[number, number] | null>(init.price);
  const price: [number, number] = priceSel ?? [0, maxPrice];
  const setPrice = (v: [number, number]) => setPriceSel(v[0] <= 0 && v[1] >= maxPrice ? null : v);
  const [sort, setSort] = useState<Sort>(init.sort);
  const [view, setView] = useState<"grid" | "list">(init.view);
  const [page, setPage] = useState(init.page);

  // Another game chosen in the tabs → start fresh (not on the first render: that state came from the address).
  const prevGame = useRef(game);
  useEffect(() => {
    if (prevGame.current === game) return;
    prevGame.current = game;
    setSetFilter(""); setLangs([]); setConds([]); setRars([]); setVars([]); setName(""); setPriceSel(null); setPage(1);
  }, [game]);
  // A filter changed → back to page 1 (again not on the first render, so a remembered page stays).
  const filterKey = JSON.stringify([name, setFilter, langs, conds, rars, vars, stockOnly, priceSel, sort, game, showCheap]);
  const prevKey = useRef(filterKey);
  useEffect(() => {
    if (prevKey.current === filterKey) return;
    prevKey.current = filterKey;
    setPage(1);
  }, [filterKey]);

  // Write the state into the address without a new history entry and without jumping to the top.
  useEffect(() => {
    const q = new URLSearchParams();
    if (game) q.set("game", game);
    if (name.trim()) q.set("q", name.trim());
    if (search) q.set("type", "singles");
    if (setFilter) q.set("set", setFilter);
    langs.forEach((v) => q.append("lang", v));
    conds.forEach((v) => q.append("cond", v));
    rars.forEach((v) => q.append("rar", v));
    vars.forEach((v) => q.append("var", v));
    if (stockOnly) q.set("stock", "1");
    if (priceSel) q.set("price", `${priceSel[0]}-${priceSel[1]}`);
    if (sort !== "best") q.set("sort", sort);
    if (view === "list") q.set("view", "list");
    if (page > 1) q.set("page", String(page));
    if (showCheap) q.set("bulk", "1");
    const qs = q.toString();
    const hash = `#${base}${qs ? `?${qs}` : ""}`;
    if (window.location.hash !== hash) window.history.replaceState(window.history.state, "", hash);
    try { sessionStorage.setItem(SINGLES_RETURN_KEY, hash.slice(1)); sessionStorage.setItem("noc-return", JSON.stringify({ to: hash.slice(1) })); } catch { /* ignore */ }
  }, [game, name, setFilter, langs, conds, rars, vars, stockOnly, priceSel, sort, view, page, showCheap]);

  // Remember the scroll position for this exact result list; restore it when coming back.
  useEffect(() => {
    let t = 0;
    const save = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const h = window.location.hash;
        if (!h.startsWith(`#${base}`)) return; // already on another page – keep the saved value
        try { sessionStorage.setItem(scrollKey(h), String(Math.round(window.scrollY))); } catch { /* ignore */ }
      }, 120);
    };
    window.addEventListener("scroll", save, { passive: true });
    return () => { window.removeEventListener("scroll", save); window.clearTimeout(t); };
  }, []);
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || q.status !== "ok") return;
    restored.current = true;
    let y = 0;
    try { y = Number(sessionStorage.getItem(scrollKey(window.location.hash)) ?? 0); } catch { /* ignore */ }
    if (y > 0) {
      requestAnimationFrame(() => window.scrollTo({ top: y }));
      window.setTimeout(() => window.scrollTo({ top: y }), 150); // again after images took their space
    }
  }, [q.status]);

  const priceOn = !!priceSel;
  // Name search in the website language: "Glurak" (DE) / "Dracaufeu" (FR) also finds the English "Charizard" cards.
  const dex = usePokedex();
  const nameMatch = useMemo(() => makeMatcher(name, lang, dex), [name, lang, dex]);
  // Set names that only differ in capital letters are one set (first spelling seen is shown).
  const setNames = useMemo(() => { const m = new Map<string, string>(); for (const p of inGame) if (p.set_name) { const k = p.set_name.trim().toLowerCase(); if (!m.has(k)) m.set(k, p.set_name.trim()); } return m; }, [inGame]);
  const setOf = (p: Product) => (p.set_name ? setNames.get(p.set_name.trim().toLowerCase()) ?? p.set_name : null);
  const pass = (p: Product, skip?: string) =>
    (!name.trim() || nameMatch(pick(p, "name", lang), p.name_en, p.name_de, p.name_fr, p.set_name, p.card_number)) &&
    (skip === "set" || !setFilter || setOf(p) === setFilter) &&
    (skip === "lang" || !langs.length || langs.includes(p.card_language ?? "")) &&
    (skip === "cond" || !conds.length || conds.includes(p.condition ?? "")) &&
    (skip === "rar" || !rars.length || rars.includes(rarityKey(p.rarity, p.game) ?? "")) &&
    (skip === "var" || !vars.length || vars.includes(p.variant ?? "")) &&
    (!stockOnly || p.stock > 0) &&
    (!priceOn || (p.price_cents >= price[0] * 100 && p.price_cents <= price[1] * 100));
  // Every option stays in the list (count 0 = greyed), in a fixed order – the filter panel no longer jumps
  // when a price or another filter changes.
  const counts = (skip: string, key: (p: Product) => string | null | undefined) => {
    const m = new Map<string, number>();
    inGame.forEach((p) => { const k = key(p); if (k) m.set(k, (m.get(k) ?? 0) + (pass(p, skip) ? 1 : 0)); });
    return m;
  };
  const rarTotal = useMemo(() => { const m = new Map<string, number>(); inGame.forEach((p) => { const k = rarityKey(p.rarity, p.game); if (k) m.set(k, (m.get(k) ?? 0) + 1); }); return m; }, [inGame]);
  const setCounts = counts("set", setOf);
  const langCounts = counts("lang", (p) => p.card_language);
  const condCounts = counts("cond", (p) => p.condition);
  const rarCounts = counts("rar", (p) => rarityKey(p.rarity, p.game));
  const varCounts = counts("var", (p) => p.variant);
  const toggle = (list: string[], set: (v: string[]) => void) => (v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const reset = () => { setName(""); setSetFilter(""); setLangs([]); setConds([]); setRars([]); setVars([]); setStockOnly(false); setPriceSel(null); setShowCheap(false); setSort("best"); setPage(1); };
  const activeCount = (name.trim() ? 1 : 0) + (setFilter ? 1 : 0) + langs.length + conds.length + rars.length + vars.length + (stockOnly ? 1 : 0) + (priceSel ? 1 : 0) + (showCheap ? 1 : 0);
  const condLabel = (c: string) => (t(`condName.${c}`) !== `condName.${c}` ? t(`condName.${c}`) : c);
  const rarLabel = (k: string) => rarityName(k, game ?? "pokemon", lang) ?? k;
  // Active filters as removable chips above the results.
  const chips: { key: string; label: string; remove: () => void }[] = [
    ...(name.trim() ? [{ key: "q", label: `“${name.trim()}”`, remove: () => setName("") }] : []),
    ...(stockOnly ? [{ key: "stock", label: t("singles.inStockOnly"), remove: () => setStockOnly(false) }] : []),
    ...(showCheap ? [{ key: "bulk", label: t("singles.showCheap", { price: formatPrice(minCents, lang) }), remove: () => setShowCheap(false) }] : []),
    ...langs.map((v) => ({ key: `l-${v}`, label: languageName(v, lang) ?? v, remove: () => setLangs(langs.filter((x) => x !== v)) })),
    ...(setFilter ? [{ key: "set", label: setFilter, remove: () => setSetFilter("") }] : []),
    ...conds.map((v) => ({ key: `c-${v}`, label: condLabel(v), remove: () => setConds(conds.filter((x) => x !== v)) })),
    ...rars.map((v) => ({ key: `r-${v}`, label: rarLabel(v), remove: () => setRars(rars.filter((x) => x !== v)) })),
    ...vars.map((v) => ({ key: `v-${v}`, label: v, remove: () => setVars(vars.filter((x) => x !== v)) })),
    ...(priceSel ? [{ key: "price", label: `${formatPrice(priceSel[0] * 100, lang)} – ${formatPrice(priceSel[1] * 100, lang)}`, remove: () => setPriceSel(null) }] : []),
  ];

  const filtered = useMemo(() => {
    const list = inGame.filter((p) => pass(p));
    const s: Record<Sort, (a: Product, b: Product) => number> = {
      best: (a, b) => b.sold_count - a.sold_count,
      priceDesc: (a, b) => b.price_cents - a.price_cents,
      priceAsc: (a, b) => a.price_cents - b.price_cents,
      name: (a, b) => pick(a, "name", lang).localeCompare(pick(b, "name", lang), lang),
      new: (a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""),
    };
    return list.sort(s[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inGame, nameMatch, setFilter, langs, conds, rars, vars, stockOnly, priceSel, sort, lang, showCheap]);
  // One tile per card – the copies (languages, centering, photos, prices) are listed on the card page.
  const cards = useMemo(() => groupCopies(filtered), [filtered]);
  const pages = Math.max(1, Math.ceil(cards.length / PER_PAGE));
  // A remembered page that no longer exists (stock sold) → last page.
  useEffect(() => { if (q.status === "ok" && page > pages) setPage(pages); }, [q.status, page, pages]);
  const shownGroups = cards.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const shown = shownGroups.map((g) => g.p);
  const groupById = useMemo(() => new Map(shownGroups.map((g) => [g.p.id, g])), [shownGroups]);
  const trending = [...inGame].filter((p) => p.sold_count > 0).sort((a, b) => b.sold_count - a.sold_count).slice(0, 5);
  const condOrder = (a: [string, number], b: [string, number]) => CONDITIONS.indexOf(a[0] as (typeof CONDITIONS)[number]) - CONDITIONS.indexOf(b[0] as (typeof CONDITIONS)[number]);

  // The filters – one panel, shown in the column (wide screens) or in a drawer (phones / tablets).
  const panel = (
    <>
      <label className="relative mb-4 block">
        <span className="sr-only">{t("singles.searchNameNum")}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("singles.searchNameNum")} className="h-11 w-full rounded-[8px] border border-line bg-surface pl-3 pr-10 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10" />
        <LuSearch aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
      </label>
      {/* One filter layout on every list (owner, 30 Dec 2026): price at the top, "under €1" at the very bottom. */}
      {inGame.length > 0 && <FilterGroup title={t("list.price")}><PriceRange min={0} max={maxPrice} value={price} onChange={setPrice} /></FilterGroup>}
      <div className="mb-2 space-y-2 border-b border-line pb-4 text-[13.5px]">
        <label className="flex cursor-pointer items-start gap-2.5">
          <input type="checkbox" checked={stockOnly} onChange={(e) => setStockOnly(e.target.checked)} className="mt-0.5 size-4 accent-brand" />
          <span><span className="block font-semibold">{t("singles.inStockOnly")}</span><span className="text-[12.5px] text-muted">{t("singles.inStockNote")}</span></span>
        </label>
      </div>
      {langCounts.size > 0 && (
        <FilterGroup title={t("singles.language")}>
          <CheckList options={[...langCounts].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ value: v, label: languageName(v, lang) ?? v, icon: <LangFlag code={v} showCode={false} hideName />, count: n }))} selected={langs} onToggle={toggle(langs, setLangs)} />
        </FilterGroup>
      )}
      {setCounts.size > 0 && (
        <FilterGroup title={t("list.set")}>
          <CheckList
            options={[...setCounts].filter(([v, n]) => n > 0 || v === setFilter).sort((a, b) => a[0].localeCompare(b[0], lang)).map(([v, n]) => ({ value: v, label: v, count: n }))}
            selected={setFilter ? [setFilter] : []}
            onToggle={(v) => setSetFilter(setFilter === v ? "" : v)}
            searchPlaceholder={t("singles.searchSet")}
            initial={6}
          />
        </FilterGroup>
      )}
      {condCounts.size > 0 && (
        <FilterGroup title={t("singles.condition")}>
          <CheckList options={[...condCounts].sort(condOrder).map(([v, n]) => ({ value: v, label: condLabel(v), icon: <span aria-hidden="true" className={cn("size-2 rounded-full", CONDITION_DOT[v] ?? "bg-faint")} />, count: n }))} selected={conds} onToggle={toggle(conds, setConds)} />
          <Link to="/conditions" className="mt-2 block text-[12.5px] font-semibold text-link hover:underline">{t("cond.howWeGrade")}</Link>
        </FilterGroup>
      )}
      {rarCounts.size > 0 && (
        <FilterGroup title={t("singles.rarity")}>
          <CheckList options={[...rarCounts].sort((a, b) => (rarTotal.get(b[0]) ?? 0) - (rarTotal.get(a[0]) ?? 0)).map(([v, n]) => ({ value: v, label: rarLabel(v), count: n }))} selected={rars} onToggle={toggle(rars, setRars)} initial={6} />
        </FilterGroup>
      )}
      {varCounts.size > 1 && (
        <FilterGroup title={t("singles.variant")} defaultOpen={false}>
          <CheckList options={[...varCounts].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ value: v, label: v, count: n }))} selected={vars} onToggle={toggle(vars, setVars)} />
        </FilterGroup>
      )}
    {/* Bulk switch at the very bottom (owner, 30 Dec 2026) – bulk stays hidden unless switched on */}
      {cheapCount > 0 && (
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 border-t border-line pt-4 text-[13.5px]">
          <input type="checkbox" checked={showCheap} onChange={(e) => setShowCheap(e.target.checked)} className="mt-0.5 size-4 accent-brand" />
          <span>
            <span className="block font-semibold">{t("singles.showCheap", { price: formatPrice(minCents, lang) })}</span>
            <span className="text-[12.5px] text-muted">{t("singles.showCheapNote", { n: cheapCount })}</span>
          </span>
        </label>
      )}
    </>
  );

  // Phones / tablets: filters in a drawer.
  useEffect(() => {
    if (!filtersOpen) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setFiltersOpen(false);
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [filtersOpen]);

  return (
    <>
      {search ? search.header : (
        <>
          <CatalogHeader game={game} section={t("nav.singles")} sectionTo="/singles" />
          <GameTabs base="/singles" active={game} />
        </>
      )}

      <div className="container-x grid gap-6 py-5 lg:grid-cols-[256px_1fr]">
        <StickyPanel className="hidden rounded-[8px] shadow-none lg:block">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[16px] font-bold">{t("singles.filters")}</h2>
            {activeCount > 0 && <button onClick={reset} className="text-[13px] font-semibold text-link hover:underline">{t("list.reset")} ({activeCount})</button>}
          </div>
          {panel}
        </StickyPanel>

        {filtersOpen && (
          <div role="dialog" aria-modal="true" aria-label={t("singles.filters")} className="fixed inset-0 z-[70] flex lg:hidden">
            <button aria-label={t("header.close")} className="flex-1 bg-night/50" onClick={() => setFiltersOpen(false)} />
            <div className="flex h-full w-[min(360px,88vw)] flex-col bg-surface shadow-pop">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <h2 className="text-[16px] font-bold">{t("singles.filters")}</h2>
                <button onClick={() => setFiltersOpen(false)} aria-label={t("header.close")} className="grid size-9 place-items-center rounded-full hover:bg-sunken"><LuX className="size-5" /></button>
              </div>
              <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">{panel}</div>
              <div className="flex gap-2 border-t border-line p-3">
                {activeCount > 0 && <button onClick={reset} className={button({ variant: "outline" })}>{t("list.reset")}</button>}
                <button onClick={() => setFiltersOpen(false)} className={cn(button(), "flex-1")}>{t("singles.showResults", { n: cards.length })}</button>
              </div>
            </div>
          </div>
        )}

        <div className="min-w-0">
          {/* Toolbar: count, sort, view; active filters below (the card-database link was removed – owner, 30 Dec 2026) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
            <div className="min-w-0">
              <p aria-live="polite" className="text-[15px] font-bold">{q.status === "ok" ? t("singles.inStock", { n: cards.length.toLocaleString(lang) }) : "\u00a0"}</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setFiltersOpen(true)} className="flex h-10 items-center gap-2 rounded-[6px] border border-line bg-surface px-3 text-[13.5px] font-semibold hover:border-brand/40 lg:hidden">
                <LuSlidersHorizontal aria-hidden="true" className="size-4" />{t("singles.filters")}
                {activeCount > 0 && <span className="rounded-full bg-brand px-1.5 text-[11.5px] text-on-brand">{activeCount}</span>}
              </button>
              <Select label={t("list.sortBy")} value={sort} onChange={(v) => setSort(v as Sort)} className="w-44">
                <option value="best">{t("list.sortBest")}</option>
                <option value="priceDesc">{t("list.sortPriceDesc")}</option>
                <option value="priceAsc">{t("list.sortPriceAsc")}</option>
                <option value="name">{t("list.sortName")}</option>
                <option value="new">{t("list.sortNew")}</option>
              </Select>
              <div className="flex overflow-hidden rounded-[6px] border border-line" role="radiogroup" aria-label={t("singles.view")}>
                {([["grid", LuLayoutGrid, t("singles.grid")], ["list", LuList, t("singles.list")]] as const).map(([v, Icon, label]) => (
                  <button key={v} role="radio" aria-checked={view === v} aria-label={label} title={label} onClick={() => setView(v)} className={cn("grid h-10 w-10 place-items-center", view === v ? "bg-brand text-on-brand" : "bg-surface text-muted hover:text-link")}>
                    <Icon className="size-[18px]" />
                  </button>
                ))}
              </div>
            </div>
          </div>
          {chips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-3" aria-label={t("singles.activeFilters")}>
              {chips.map((c) => (
                <button key={c.key} onClick={c.remove} aria-label={t("singles.removeFilter", { f: c.label })} className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-line bg-surface px-2.5 text-[12.5px] font-semibold hover:border-brand/50 hover:text-link">
                  {c.label} <LuX aria-hidden="true" className="size-3.5" />
                </button>
              ))}
              <button onClick={reset} className="h-8 px-1 text-[12.5px] font-semibold text-link hover:underline">{t("singles.clearAll")}</button>
            </div>
          )}

          <div className="mt-4">
            {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
            {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
            {q.status === "loading" && <ul className={GRID}>{Array.from({ length: 10 }, (_, i) => <li key={i} className="aspect-[63/128] animate-pulse rounded-[8px] bg-sunken" />)}</ul>}
            {q.status === "ok" && inGame.length === 0 && (
              <StateNotice kind="empty" title={t("singles.emptyTitle")} text={t("list.emptyText")} action={<ButtonLink to={game ? `/cards/${game}` : "/cards"} variant="outline"><LuDatabase className="size-4" /> {t("singles.toDatabase")}</ButtonLink>} />
            )}
            {q.status === "ok" && inGame.length > 0 && filtered.length === 0 && <StateNotice kind="empty" title={t("list.noResultsTitle")} text={t("list.noResultsText")} action={<button onClick={reset} className={button({ variant: "outline" })}>{t("singles.clearAll")}</button>} />}
            {shown.length > 0 && (view === "grid" ? (
              <ul className={GRID}>{shownGroups.map((g, i) => <li key={g.p.id} className="flex"><SingleTile p={g.p} group={g} eager={i < 5} /></li>)}</ul>
            ) : (
              <SinglesTable items={shown} groups={groupById} />
            ))}
            <Pagination page={page} pages={pages} onChange={(n) => { setPage(n); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          </div>

          {trending.length > 0 && (
            <section className="mt-10 border-t border-line pt-6">
              <h2 className="flex items-center gap-2 text-[16px] font-bold"><LuTrendingUp className="size-5 text-link" /> {t("singles.trending")}</h2>
              <p className="text-[12.5px] text-muted">{t("singles.trendingNote")}</p>
              <ol className="no-scrollbar mt-3 flex gap-3 overflow-x-auto">
                {trending.map((p, i) => (
                  <li key={p.id} className="w-[96px] shrink-0">
                    <Link to={`/product/${p.slug}`} className="group block">
                      <span className="relative block">
                        <CardImage src={productImage(p)} alt="" fit="contain" className="aspect-[63/88] rounded-[4px] bg-sunken" />
                        <span className="absolute -left-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-brand text-[12px] font-bold text-on-brand">{i + 1}</span>
                      </span>
                      <span className="mt-1 block truncate text-[12px] font-semibold group-hover:text-link">{pick(p, "name", lang)}</span>
                      <span className="block text-[12px] font-bold">{formatPrice(p.price_cents, lang)}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

/** Grid: 2 columns on phones, 3 on tablets, 4 on desktops, 5 on large screens. */
const GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5";
