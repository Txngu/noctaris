import { useSettings } from "../../data/useSettings";
import { SinglesTabs } from "../../components/shop/SinglesTabs";
import { LangFlag, langKey } from "../../components/ui/LangFlag";
import { langCode, langLabel } from "../../components/db/games";
import { FinishBadge, FinishSheen, finishOf } from "../../components/ui/Finish";
import { term } from "../../data/terms";
import { makeMatcher, usePokedex } from "../../data/pokedex";
import { useEffect, useMemo, useRef, useState } from "react";
import { LuLayoutGrid, LuList, LuShoppingCart, LuHeart, LuCheck, LuTrendingUp, LuArrowRight, LuSearch, LuDatabase, LuSlidersHorizontal, LuChevronDown } from "react-icons/lu";
import { useI18n, pick } from "../../lib/i18n";
import { Link, useLocation } from "../../lib/router";
import { useStore } from "../../lib/store";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { fetchSinglesAll } from "../../data/shop";
import { productImage, GAMES, CONDITIONS, canBuy, type Game, type Product } from "../../data/types";
import { GAME_ART } from "../../data/art";
import { PageHero } from "../../components/layout/PageHero";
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

/** Filters live in the address (#/einzelkarten?q=…&lang=…), so reload, back and shared links keep them. */
function readState(q: URLSearchParams) {
  const num = (v: string | null) => (v && Number.isFinite(Number(v)) ? Number(v) : null);
  const pr = q.get("preis")?.split("-").map(Number);
  return {
    name: q.get("q") ?? "",
    set: q.get("set") ?? "",
    langs: q.getAll("sprache"),
    conds: q.getAll("zustand"),
    rars: q.getAll("rar"),
    sort: (SORTS as string[]).includes(q.get("sort") ?? "") ? (q.get("sort") as Sort) : "best",
    view: q.get("ansicht") === "liste" ? ("list" as const) : ("grid" as const),
    page: Math.max(1, num(q.get("seite")) ?? 1),
    cheap: q.get("bulk") === "1",
    price: pr && pr.length === 2 && pr.every(Number.isFinite) ? ([pr[0], pr[1]] as [number, number]) : null,
  };
}

function useSingleActions(p: Product) {
  const { addToCart, toggleWish, isWished, cart } = useStore();
  const [added, setAdded] = useState(false);
  const inCart = cart.find((l) => l.productId === p.id)?.qty ?? 0;
  const ok = canBuy(p) && inCart < p.stock;
  return {
    added, ok, wished: isWished(p.id), toggleWish: () => toggleWish(p.id),
    add: () => { addToCart(p.id); setAdded(true); window.setTimeout(() => setAdded(false), 1500); },
  };
}

function Chips({ p }: { p: Product }) {
  return (
    <span className="flex flex-wrap gap-1">
      {p.condition && <span className="rounded-[5px] bg-ok/12 px-1.5 py-0.5 text-[11px] font-bold text-ok">{p.condition}</span>}
      {p.card_language && <LangFlag code={p.card_language} className="rounded-[5px] bg-sunken px-1.5 py-0.5 text-[11px] text-muted" />}
      {p.grader && <span className="rounded-[5px] bg-tint px-1.5 py-0.5 text-[11px] font-bold text-tint-ink">{p.grader} {p.grade}</span>}
      {p.variant && <FinishBadge finish={finishOf(p.variant)} label={finishOf(p.variant) ? null : p.variant} />}
    </span>
  );
}

function SingleTile({ p }: { p: Product }) {
  const { t, lang } = useI18n();
  const a = useSingleActions(p);
  const name = pick(p, "name", lang);
  return (
    <article className="group relative flex w-full min-w-0 flex-col rounded-tile border border-line bg-surface p-2.5 shadow-tile transition hover:shadow-pop">
      <button onClick={a.toggleWish} aria-pressed={a.wished} aria-label={a.wished ? t("product.wishRemove") : t("product.wishAdd")} className="absolute right-2 top-2 z-10 grid size-8 place-items-center rounded-full bg-surface/90 hover:bg-surface">
        <LuHeart className={cn("size-[17px]", a.wished && "fill-brand text-link")} />
      </button>
      <Link to={`/produkt/${p.slug}`} tabIndex={-1} aria-hidden="true">
        <span className="relative block overflow-hidden rounded-[4.5%/3.2%] transition-transform duration-300 group-hover:-translate-y-0.5">
          <CardImage src={productImage(p)} alt="" fit="cover" className="aspect-[63/88]" />
          <FinishSheen finish={finishOf(p.variant)} />
        </span>
      </Link>
      <div className="mt-2.5 flex flex-1 flex-col px-0.5">
        <h3 className="line-clamp-1 text-[13.5px] font-bold"><Link to={`/produkt/${p.slug}`} className="after:absolute after:inset-0 hover:text-link">{name}{p.card_number ? ` (${p.card_number})` : ""}</Link></h3>
        <p className="line-clamp-1 text-[12px] text-muted">{p.set_name ?? " "}</p>
        <p className="line-clamp-1 text-[12px] text-faint">{term("rarity", p.rarity, lang, p.game) ?? " "}</p>
        <div className="mt-1.5"><Chips p={p} /></div>
        <div className="mt-auto flex items-end justify-between pt-2">
          <span className="min-w-0 truncate text-[16px] font-extrabold tracking-tight">{formatPrice(p.price_cents, lang)}</span>
          <button onClick={a.add} disabled={!a.ok} aria-label={`${t("product.addToCart")}: ${name}`} className={cn("relative z-10 grid size-9 place-items-center rounded-[8px] transition disabled:bg-line disabled:text-faint", a.added ? "bg-ok text-white" : "bg-accent text-on-accent hover:bg-accent-hover")}>
            {a.added ? <LuCheck className="size-[18px]" /> : <LuShoppingCart className="size-[18px]" />}
          </button>
        </div>
      </div>
    </article>
  );
}

function SingleRow({ p }: { p: Product }) {
  const { t, lang } = useI18n();
  const a = useSingleActions(p);
  const name = pick(p, "name", lang);
  return (
    <article className="relative grid grid-cols-[56px_1fr_auto] items-center gap-3 rounded-[12px] border border-line bg-surface p-2.5 sm:grid-cols-[56px_2fr_1fr_1fr_auto_auto]">
      <CardImage src={productImage(p)} alt="" fit="cover" className="aspect-[63/88] w-14 rounded-[4px]" />
      <div className="min-w-0">
        <Link to={`/produkt/${p.slug}`} className="line-clamp-1 text-[14px] font-bold hover:text-link">{name}{p.card_number ? ` (${p.card_number})` : ""}</Link>
        <p className="line-clamp-1 text-[12.5px] text-muted">{p.set_name}</p>
      </div>
      <p className="hidden text-[13px] text-muted sm:block">{term("rarity", p.rarity, lang, p.game)}</p>
      <div className="hidden sm:block"><Chips p={p} /></div>
      <span className="text-[15px] font-extrabold">{formatPrice(p.price_cents, lang)}</span>
      <button onClick={a.add} disabled={!a.ok} aria-label={`${t("product.addToCart")}: ${name}`} className={cn("hidden size-9 place-items-center rounded-[8px] disabled:bg-line sm:grid", a.added ? "bg-ok text-white" : "bg-accent text-on-accent hover:bg-accent-hover")}>
        {a.added ? <LuCheck className="size-[18px]" /> : <LuShoppingCart className="size-[18px]" />}
      </button>
    </article>
  );
}

export function Singles() {
  const { t, lang } = useI18n();
  const { query } = useLocation();
  const spiel = query.get("spiel");
  const game = spiel && (GAMES as string[]).includes(spiel) ? (spiel as Game) : null;
  const q = useQuery("singles-all", fetchSinglesAll);
  // sold out = gone from the list (it stays reachable by its own link and in the search)
  const loaded = useMemo(() => (q.status === "ok" ? q.data.filter((p) => p.stock > 0 || p.status === "preorder") : []), [q]);
  const settings = useSettings();
  const minCents = settings.singles_min_cents ?? 100;
  const [init] = useState(() => readState(query));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [name, setName] = useState(init.name);
  const [showCheap, setShowCheap] = useState(init.cheap);
  // Graded cards have their own page. Bulk (below the owner's minimum price) is left out of normal browsing,
  // but a name search or the switch still finds it – nothing is deleted.
  const graded = loaded.filter((p) => p.kind === "graded");
  const raw = loaded.filter((p) => p.kind === "single");
  const cheapCount = raw.filter((p) => p.price_cents < minCents).length;
  const all = showCheap || name.trim() ? raw : raw.filter((p) => p.price_cents >= minCents);
  const inGame = game ? all.filter((p) => p.game === game) : all;

  const [setFilter, setSetFilter] = useState(init.set);
  const [langs, setLangs] = useState<string[]>(init.langs);
  const [conds, setConds] = useState<string[]>(init.conds);
  const [rars, setRars] = useState<string[]>(init.rars);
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
    setSetFilter(""); setLangs([]); setConds([]); setRars([]); setName(""); setPriceSel(null); setPage(1);
  }, [game]);
  // A filter changed → back to page 1 (again not on the first render, so a remembered page stays).
  const filterKey = JSON.stringify([name, setFilter, langs, conds, rars, priceSel, sort, game, showCheap]);
  const prevKey = useRef(filterKey);
  useEffect(() => {
    if (prevKey.current === filterKey) return;
    prevKey.current = filterKey;
    setPage(1);
  }, [filterKey]);

  // Write the state into the address without a new history entry and without jumping to the top.
  useEffect(() => {
    const q = new URLSearchParams();
    if (game) q.set("spiel", game);
    if (name.trim()) q.set("q", name.trim());
    if (setFilter) q.set("set", setFilter);
    langs.forEach((v) => q.append("sprache", v));
    conds.forEach((v) => q.append("zustand", v));
    rars.forEach((v) => q.append("rar", v));
    if (priceSel) q.set("preis", `${priceSel[0]}-${priceSel[1]}`);
    if (sort !== "best") q.set("sort", sort);
    if (view === "list") q.set("ansicht", "liste");
    if (page > 1) q.set("seite", String(page));
    if (showCheap) q.set("bulk", "1");
    const qs = q.toString();
    const hash = `#/einzelkarten${qs ? `?${qs}` : ""}`;
    if (window.location.hash !== hash) window.history.replaceState(window.history.state, "", hash);
    try { sessionStorage.setItem(SINGLES_RETURN_KEY, hash.slice(1)); sessionStorage.setItem("noc-return", JSON.stringify({ to: hash.slice(1) })); } catch { /* ignore */ }
  }, [game, name, setFilter, langs, conds, rars, priceSel, sort, view, page, showCheap]);

  // Remember the scroll position for this exact result list; restore it when coming back.
  useEffect(() => {
    let t = 0;
    const save = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const h = window.location.hash;
        if (!h.startsWith("#/einzelkarten")) return; // already on another page – keep the saved value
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
  const pass = (p: Product, skip?: string) =>
    (!name.trim() || nameMatch(pick(p, "name", lang), p.name_en, p.name_de, p.name_fr, p.set_name, p.card_number)) &&
    (skip === "set" || !setFilter || p.set_name === setFilter) &&
    (skip === "lang" || !langs.length || langs.includes(p.card_language ?? "")) &&
    (skip === "cond" || !conds.length || conds.includes(p.condition ?? "")) &&
    (skip === "rar" || !rars.length || rars.includes(p.rarity ?? "")) &&
    (!priceOn || (p.price_cents >= price[0] * 100 && p.price_cents <= price[1] * 100));
  // Every option stays in the list (count 0 = greyed), in a fixed order – the filter panel no longer jumps
  // when a price or another filter changes.
  const counts = (skip: string, key: (p: Product) => string | null | undefined) => {
    const m = new Map<string, number>();
    inGame.forEach((p) => { const k = key(p); if (k) m.set(k, (m.get(k) ?? 0) + (pass(p, skip) ? 1 : 0)); });
    return m;
  };
  const rarTotal = useMemo(() => { const m = new Map<string, number>(); inGame.forEach((p) => p.rarity && m.set(p.rarity, (m.get(p.rarity) ?? 0) + 1)); return m; }, [inGame]);
  const setCounts = counts("set", (p) => p.set_name);
  const langCounts = counts("lang", (p) => p.card_language);
  const condCounts = counts("cond", (p) => p.condition);
  const rarCounts = counts("rar", (p) => p.rarity);
  const toggle = (list: string[], set: (v: string[]) => void) => (v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const reset = () => { setName(""); setSetFilter(""); setLangs([]); setConds([]); setRars([]); setPriceSel(null); setShowCheap(false); setSort("best"); setPage(1); };
  const activeCount = (name.trim() ? 1 : 0) + (setFilter ? 1 : 0) + langs.length + conds.length + rars.length + (priceSel ? 1 : 0) + (showCheap ? 1 : 0);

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
  }, [inGame, nameMatch, setFilter, langs, conds, rars, priceSel, sort, lang, showCheap]);
  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  // A remembered page that no longer exists (stock sold) → last page.
  useEffect(() => { if (q.status === "ok" && page > pages) setPage(pages); }, [q.status, page, pages]);
  const shown = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const trending = [...inGame].filter((p) => p.sold_count > 0).sort((a, b) => b.sold_count - a.sold_count).slice(0, 5);
  const perGame = (g: Game) => all.filter((p) => p.game === g).length;
  const condOrder = (a: [string, number], b: [string, number]) => CONDITIONS.indexOf(a[0] as (typeof CONDITIONS)[number]) - CONDITIONS.indexOf(b[0] as (typeof CONDITIONS)[number]);

  return (
    <>
      <PageHero crumbs={[{ label: t("nav.singles") }]} titleA={t("singles.titleA")} titleB={t("singles.titleB")} text={t("singles.text")} art={GAME_ART.singles} />

      <SinglesTabs active={game} counts={q.status === "ok" ? { all: all.length, per: perGame, graded: graded.length } : undefined} />

      <div className="container-x grid gap-6 py-6 lg:grid-cols-[260px_1fr]">
        <aside className="self-start rounded-tile border border-line bg-surface p-5 shadow-tile lg:sticky lg:top-[130px]">
          <div className="mb-4 flex items-center justify-between">
            {/* Phones: filters folded away, so the cards are visible right away */}
            <button onClick={() => setFiltersOpen((o) => !o)} aria-expanded={filtersOpen} className="flex items-center gap-2 text-[17px] font-bold lg:pointer-events-none">
              <LuSlidersHorizontal className="size-4 lg:hidden" />{t("list.filter")}{activeCount > 0 && <span className="rounded-full bg-tint px-2 text-[12px] text-tint-ink lg:hidden">{activeCount}</span>}
              <LuChevronDown className={cn("size-4 transition-transform lg:hidden", filtersOpen && "rotate-180")} />
            </button>
            {activeCount > 0 && <button onClick={reset} className="text-[13px] font-semibold text-link hover:underline">{t("list.reset")} ({activeCount})</button>}
          </div>
          <label className="relative mb-4 block">
            <span className="sr-only">{t("singles.searchName")}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("singles.searchName")} className="h-11 w-full rounded-[8px] border border-line bg-surface pl-3 pr-10 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10" />
            <LuSearch className="pointer-events-none absolute right-3 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
          </label>
          <div className={cn(!filtersOpen && "hidden lg:block")}>
          {/* Price right under the search – no scrolling to the bottom (owner, 17 Dec 2026) */}
          {inGame.length > 0 && <FilterGroup title={t("list.price")}><PriceRange min={0} max={maxPrice} value={price} onChange={setPrice} /></FilterGroup>}
          {langCounts.size > 0 && <FilterGroup title={t("singles.language")}><CheckList options={[...langCounts].map(([v, n]) => ({ value: v, label: `${langCode(v)} – ${langLabel(langKey(v), lang)}`, count: n }))} selected={langs} onToggle={toggle(langs, setLangs)} /></FilterGroup>}
          {condCounts.size > 0 && <FilterGroup title={t("singles.condition")}><Link to="/zustaende" className="mb-2 block text-[12.5px] font-semibold text-link hover:underline">{t("cond.howWeGrade")}</Link><CheckList options={[...condCounts].sort(condOrder).map(([v, n]) => ({ value: v, label: t(`condName.${v}`) !== `condName.${v}` ? `${v} – ${t(`condName.${v}`)}` : v, count: n }))} selected={conds} onToggle={toggle(conds, setConds)} /></FilterGroup>}
          <FilterGroup title={t("list.set")}>
            <Select label={t("singles.chooseSet")} value={setFilter} onChange={setSetFilter}>
              <option value="">{t("singles.chooseSet")}</option>
              {[...setCounts].filter(([s, n]) => n > 0 || s === setFilter).sort((a, b) => a[0].localeCompare(b[0])).map(([s, n]) => <option key={s} value={s}>{s} ({n})</option>)}
            </Select>
          </FilterGroup>
          {rarCounts.size > 0 && <FilterGroup title={t("singles.rarity")}><CheckList options={[...rarCounts].sort((a, b) => (rarTotal.get(b[0]) ?? 0) - (rarTotal.get(a[0]) ?? 0)).map(([v, n]) => ({ value: v, label: v, count: n }))} selected={rars} onToggle={toggle(rars, setRars)} initial={5} /></FilterGroup>}
          {/* Bulk switch at the very bottom of the filters (owner, 7 Dec 2026) */}
          {cheapCount > 0 && (
            <label className="mt-5 flex cursor-pointer items-start gap-2.5 rounded-[10px] bg-sunken/70 p-3 text-[13px]">
              <input type="checkbox" checked={showCheap} onChange={(e) => setShowCheap(e.target.checked)} className="mt-0.5 size-4 accent-brand" />
              <span>
                <span className="block font-semibold">{t("singles.showCheap", { price: formatPrice(minCents, lang) })}</span>
                <span className="text-muted">{t("singles.showCheapNote", { n: cheapCount })}</span>
              </span>
            </label>
          )}
                  </div>
        </aside>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[16px] font-bold">{q.status === "ok" ? t("singles.found", { n: filtered.length }) : " "}</p>
            <div className="flex items-center gap-2">
              <Select label={t("list.sortBy")} value={sort} onChange={(v) => setSort(v as Sort)} className="w-44">
                <option value="best">{t("list.sortBest")}</option>
                <option value="priceDesc">{t("list.sortPriceDesc")}</option>
                <option value="priceAsc">{t("list.sortPriceAsc")}</option>
                <option value="name">{t("list.sortName")}</option>
                <option value="new">{t("list.sortNew")}</option>
              </Select>
              <div className="flex gap-1" role="radiogroup" aria-label="View">
                {([["grid", LuLayoutGrid, t("singles.grid")], ["list", LuList, t("singles.list")]] as const).map(([v, Icon, label]) => (
                  <button key={v} role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cn("flex h-11 items-center gap-1.5 rounded-[8px] border px-3 text-[13.5px] font-semibold", view === v ? "border-brand bg-brand text-white" : "border-line bg-surface hover:border-brand/40")}>
                    <Icon className="size-4" /> <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4">
            {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
            {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
            {q.status === "loading" && <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">{Array.from({ length: 10 }, (_, i) => <li key={i} className="aspect-[63/120] animate-pulse rounded-tile bg-sunken" />)}</ul>}
            {q.status === "ok" && inGame.length === 0 && (
              <StateNotice kind="empty" title={t("singles.emptyTitle")} text={t("list.emptyText")} action={<ButtonLink to={game ? `/karten/${game}` : "/karten"} variant="outline"><LuDatabase className="size-4" /> {t("singles.toDatabase")}</ButtonLink>} />
            )}
            {q.status === "ok" && inGame.length > 0 && filtered.length === 0 && <StateNotice kind="empty" title={t("list.noResultsTitle")} text={t("list.noResultsText")} action={<button onClick={reset} className={button({ variant: "outline" })}>{t("list.reset")}</button>} />}
            {shown.length > 0 && (view === "grid" ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">{shown.map((p) => <li key={p.id} className="flex"><SingleTile p={p} /></li>)}</ul>
            ) : (
              <ul className="space-y-2">{shown.map((p) => <li key={p.id}><SingleRow p={p} /></li>)}</ul>
            ))}
            <Pagination page={page} pages={pages} onChange={(n) => { setPage(n); window.scrollTo({ top: 300, behavior: "smooth" }); }} />
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <section className="min-w-0 rounded-tile border border-line bg-surface p-5 shadow-tile">
              <h2 className="flex items-center gap-2 text-[17px] font-bold"><LuDatabase className="size-5 text-link" /> {t("db.nav")}</h2>
              <p className="mt-1.5 text-[13.5px] text-muted">{t("db.intro")}</p>
              <Link to={game ? `/karten/${game}` : "/karten"} className="mt-3 inline-flex items-center gap-1 text-[13.5px] font-semibold text-link hover:underline">{t("singles.toDatabase")} <LuArrowRight className="size-4" /></Link>
            </section>
            {trending.length > 0 && (
              <section className="min-w-0 rounded-tile border border-line bg-surface p-5 shadow-tile">
                <h2 className="flex items-center gap-2 text-[17px] font-bold"><LuTrendingUp className="size-5 text-link" /> {t("singles.trending")}</h2>
                <p className="text-[12.5px] text-muted">{t("singles.trendingNote")}</p>
                <ol className="no-scrollbar mt-3 flex gap-3 overflow-x-auto">
                  {trending.map((p, i) => (
                    <li key={p.id} className="w-[92px] shrink-0">
                      <Link to={`/produkt/${p.slug}`} className="group block">
                        <span className="relative block">
                          <CardImage src={productImage(p)} alt="" fit="cover" className="aspect-[63/88] rounded-[4px]" />
                          <span className="absolute -left-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-brand text-[12px] font-bold text-white">{i + 1}</span>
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
      </div>
    </>
  );
}
