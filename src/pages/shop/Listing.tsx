import type { Game } from "../../data/types";
import { GameTabs } from "../../components/shop/GameTabs";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LuArrowRight, LuSlidersHorizontal, LuX, LuFilter, LuSearch, LuLayoutGrid, LuList } from "react-icons/lu";
import { SingleTile, SinglesTable } from "../../components/shop/SingleCard";
import { groupCopies } from "../../data/cardGroups";
import { useI18n, pick } from "../../lib/i18n";
import { useQuery } from "../../data/useQuery";
import { countBulk, fetchScope, scopeKey, type Scope } from "../../data/shop";
import { useSettings } from "../../data/useSettings";
import { formatPrice } from "../../lib/format";
import { availability, graderOf, gradeOf, CONDITIONS, type Product } from "../../data/types";
import { langLabel } from "../../components/db/games";
import { CatalogHeader } from "../../components/shop/CatalogHeader";
import { makeMatcher, usePokedex } from "../../data/pokedex";
import { AccessoriesHero } from "../../components/shop/AccessoriesHero";
import { GameHero } from "../../components/shop/GameHero";
import { StickyPanel } from "../../components/shop/StickyPanel";
import type { TcgGame } from "../../data/catalog";
import { PageHero } from "../../components/layout/PageHero";
import { ProductTile, ProductTileSkeleton } from "../../components/product/ProductTile";
import { TrustRow } from "../../components/home/TrustRow";
import { FilterGroup, CheckList, PriceRange, Pagination } from "../../components/shop/Filters";
import { LangFlag } from "../../components/ui/LangFlag";
import { CONDITION_DOT, languageName } from "../../data/cardLabels";
import { Select } from "../../components/ui/Field";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { LogoMark } from "../../components/layout/Logo";
import { cn } from "../../lib/cn";

export type ListingConfig = {
  /** Catalogue banner (Single cards / Graded / Sealed): game-page colours. */
  catalog?: boolean;
  /** Orange "legendary" look instead of purple (Graded Cards). */
  legendary?: boolean;
  scope: Scope;
  crumbs: { label: string; to?: string }[];
  titleA: string;
  titleB: string;
  text: string;
  art?: { src: string; alt: string }[];
  bannerTo?: string;
  /** Product types preselected from the address (e.g. /sealed?type=booster_display). */
  initialKinds?: string[];
  /** Accessories landing: types A–Z and our accessories instead of the standard banner. */
  accessoriesHero?: boolean;
  /** Game landing page: the game's own hero instead of the standard banner. */
  heroGame?: TcgGame;
  /** Catalogue page: compact header + game row instead of a banner (owner, 22 Dec 2026). */
  catalogHeader?: { section: string; to: string };
  /** Search results page: its own header (title + type tabs) and the search already filled in. */
  searchHeader?: ReactNode;
  initialSearch?: string;
  /** Sealed pages: chips for each product type, and the heading follows the chosen type. */
  sealedTypes?: boolean;
  /** Same chips for another set of product types (e.g. the Accessories page), in this order. */
  typeChips?: string[];
  /** Game tabs under the banner (e.g. "/sealed" → /sealed?game=pokemon); replaces the game filter. */
  gameTabs?: string;
};

const PER_PAGE = 24;
const KIND_ORDER = ["booster_display", "elite_trainer_box", "booster_bundle", "booster_pack", "collection", "premium_collection", "special_collection", "tin", "mini_tin", "blister", "starter_deck", "theme_deck", "case", "other"];
type Sort = "best" | "new" | "priceAsc" | "priceDesc" | "name" | "avail";
type Avail = "in_stock" | "preorder" | "coming_soon";

const gradeSort = (a: string, b: string) => (Number(b) || 0) - (Number(a) || 0) || a.localeCompare(b);

const langOf = (p: Product) => (p.card_language ?? p.product_language ?? "").trim().toUpperCase() || null;
const AVAIL_RANK = { in_stock: 0, low: 1, preorder: 2, coming_soon: 3, sold_out: 4 } as const;

function availKey(p: Product): Avail | null {
  const a = availability(p);
  return a === "in_stock" || a === "low" ? "in_stock" : a === "preorder" ? "preorder" : a === "coming_soon" ? "coming_soon" : null;
}

/** Where "back to results" on a product page leads (last product list or search the visitor used). */
export const RETURN_KEY = "noc-return";

export function Listing({ config }: { config: ListingConfig }) {
  const { t, lang } = useI18n();
  const settings = useSettings();
  const minCents = settings.singles_min_cents ?? 100;
  // Game pages: bulk single cards (under the owner's minimum) are only downloaded when switched on – same switch as
  // on Single cards (owner, 30 Dec 2026). Lists for new/deals/pre-orders/search keep everything.
  const sc = config.scope;
  const bulkSwitch = (!sc.kinds || sc.kinds.includes("single")) && !sc.search && !sc.isNew && !sc.deals && !sc.preorder;
  const [showCheap, setShowCheap] = useState<boolean>(() => {
    try { return JSON.parse(sessionStorage.getItem(`noc-list:${window.location.hash.slice(1)}`) ?? "{}").cheap === true; } catch { return false; }
  });
  const scope = bulkSwitch && !showCheap ? { ...sc, minSingleCents: minCents } : sc;
  const q = useQuery(`scope-${scopeKey(scope)}`, (db) => fetchScope(db, scope));
  const bulkQ = useQuery(`bulk-count-${sc.game ?? "all"}`, (db) => (bulkSwitch ? countBulk(db, sc.game) : Promise.resolve(0)));
  const cheapCount = bulkSwitch && bulkQ.status === "ok" ? bulkQ.data : 0;
  const all = q.status === "ok" ? q.data : [];

  const maxPrice = useMemo(() => Math.max(10, Math.ceil(Math.max(0, ...all.map((p) => p.price_cents)) / 100)), [all]);
  // Filters, sorting, page and scroll position are remembered per list (this browser tab only), so "back" from a
  // product returns to exactly the same results.
  const listKey = `noc-list:${window.location.hash.slice(1)}`;
  const saved = useMemo(() => { try { return JSON.parse(sessionStorage.getItem(listKey) ?? "null") as Record<string, unknown> | null; } catch { return null; } }, [listKey]);
  const init = <T,>(k: string, d: T): T => (saved && k in saved ? (saved[k] as T) : d);
  const [price, setPrice] = useState<[number, number]>(init("price", [0, 0]));
  const [sets, setSets] = useState<string[]>(init("sets", []));
  const [kinds, setKinds] = useState<string[]>(init("kinds", config.initialKinds ?? []));
  const [langs, setLangs] = useState<string[]>(init("langs", []));
  const [brands, setBrands] = useState<string[]>(init("brands", []));
  const [search, setSearch] = useState(init("search", config.initialSearch ?? ""));
  const [games, setGames] = useState<string[]>(init("games", []));
  const [avail, setAvail] = useState<Avail[]>(init("avail", []));
  const [graders, setGraders] = useState<string[]>(init("graders", []));
  const [grades, setGrades] = useState<string[]>(init("grades", []));
  const [conds, setConds] = useState<string[]>(init("conds", []));
  const [sort, setSort] = useState<Sort>(init("sort", "best"));
  const [page, setPage] = useState(init("page", 1));
  // Graded cards look like Single cards (same tiles, toolbar and filter panel) – owner, 19 Dec 2026.
  const cardLook = !!config.legendary;
  const [view, setView] = useState<"grid" | "list">(init("view", "grid"));
  useEffect(() => {
    if (q.status !== "ok") return; // remember only real choices, not the state while loading
    try {
      sessionStorage.setItem(listKey, JSON.stringify({ price, priceOn: price[1] > 0 && (price[0] > 0 || price[1] < maxPrice), sets, kinds, langs, brands, search, games, avail, graders, grades, conds, sort, page, view, cheap: showCheap }));
      sessionStorage.setItem(RETURN_KEY, JSON.stringify({ to: window.location.hash.slice(1), title: document.title }));
    } catch { /* storage full / private mode */ }
  }, [q.status, maxPrice, listKey, price, sets, kinds, langs, brands, search, games, avail, graders, grades, conds, sort, page, view, showCheap]);
  useEffect(() => {
    const sk = `noc-scroll:${window.location.hash}`;
    const y = Number(sessionStorage.getItem(sk) ?? 0);
    if (y > 0 && q.status === "ok") window.setTimeout(() => window.scrollTo(0, y), 60);
    let tm = 0;
    const save = () => { window.clearTimeout(tm); tm = window.setTimeout(() => { try { sessionStorage.setItem(sk, String(window.scrollY)); } catch { /* ignore */ } }, 150); };
    window.addEventListener("scroll", save, { passive: true });
    return () => { window.clearTimeout(tm); window.removeEventListener("scroll", save); };
  }, [q.status]);
  const [drawer, setDrawer] = useState(false);

  // A remembered price range is kept; otherwise the slider spans all prices once they are known.
  const keepPrice = useRef(Array.isArray(saved?.price) && (saved!.price as number[])[1] > 0 && saved?.priceOn === true);
  useEffect(() => { setPrice((cur) => (keepPrice.current && cur[1] <= maxPrice ? cur : [0, maxPrice])); keepPrice.current = false; }, [maxPrice]);
  const priceActive = price[1] > 0 && (price[0] > 0 || price[1] < maxPrice);
  // Back to page 1 only when a filter really changes (not when the remembered list is restored).
  const filterSig = JSON.stringify([priceActive ? price : null, sets, kinds, games, avail, sort, langs, brands, search, graders, grades, conds]);
  const lastSig = useRef(filterSig);
  useEffect(() => { if (lastSig.current !== filterSig) { lastSig.current = filterSig; setPage(1); } }, [filterSig]);

  const toggle = <T,>(list: T[], set: (v: T[]) => void) => (v: T) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const reset = () => {
    setPrice([0, maxPrice]);
    setSets([]);
    setKinds([]);
    setGames([]);
    setAvail([]);
    setLangs([]);
    setBrands([]);
    setGraders([]);
    setGrades([]);
    setConds([]);
    setSearch("");
  };
  const needle = search.trim().toLowerCase();
  const dex = usePokedex();
  const textMatch = useMemo(() => makeMatcher(search, lang, dex), [search, lang, dex]);

  // "Carrying on His Will" and "Carrying On His Will" are one set: the first spelling seen is used for both.
  const setNames = useMemo(() => { const m = new Map<string, string>(); for (const p of all) if (p.set_name) { const k = p.set_name.trim().toLowerCase(); if (!m.has(k)) m.set(k, p.set_name.trim()); } return m; }, [all]);
  const setOf = (p: Product) => (p.set_name ? setNames.get(p.set_name.trim().toLowerCase()) ?? p.set_name : null);
  // Apply every filter except one → that filter's counts stay meaningful.
  const pass = (p: Product, skip?: string) =>
    (skip === "price" || !priceActive || (p.price_cents >= price[0] * 100 && p.price_cents <= price[1] * 100)) &&
    (skip === "set" || !sets.length || sets.includes(setOf(p) ?? "")) &&
    (skip === "kind" || !kinds.length || kinds.includes(p.kind)) &&
    (skip === "game" || !games.length || games.includes(p.game)) &&
    (skip === "avail" || !avail.length || avail.includes(availKey(p) as Avail)) &&
    (skip === "lang" || !langs.length || langs.includes(langOf(p) ?? "")) &&
    (skip === "brand" || !brands.length || brands.includes(p.brand ?? "")) &&
    (skip === "grader" || !graders.length || graders.includes(graderOf(p) ?? "")) &&
    (skip === "grade" || !grades.length || grades.includes(gradeOf(p) ?? "")) &&
    (skip === "cond" || !conds.length || conds.includes(p.condition ?? "")) &&
    (!needle || textMatch(p.name_de, p.name_en, p.name_fr, p.set_name, p.set_code, p.card_number, p.cert_number, graderOf(p) && `${graderOf(p)} ${gradeOf(p) ?? ""}`));

  const count = (skip: string, key: (p: Product) => string | null) => {
    const m = new Map<string, number>();
    for (const p of all) if (pass(p, skip)) {
      const k = key(p);
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const setCounts = count("set", setOf);
  const kindCounts = count("kind", (p) => p.kind);
  const gameCounts = count("game", (p) => p.game);
  const availCounts = count("avail", availKey);
  const langCounts = count("lang", langOf);
  const brandCounts = count("brand", (p) => p.brand ?? null);
  const graderCounts = count("grader", graderOf);
  const gradeCounts = count("grade", gradeOf);
  const condCounts = count("cond", (p) => (p.kind === "single" ? p.condition ?? null : null));
  const condLabel = (c: string) => (t(`condName.${c}`) !== `condName.${c}` ? t(`condName.${c}`) : c);
  const inStockOnly = avail.length === 1 && avail[0] === "in_stock";

  const filtered = useMemo(() => {
    const list = all.filter((p) => pass(p));
    const name = (p: Product) => pick(p, "name", lang);
    const sorters: Record<Sort, (a: Product, b: Product) => number> = {
      best: (a, b) => b.sold_count - a.sold_count,
      new: (a, b) => (b.release_date ?? b.created_at ?? "").localeCompare(a.release_date ?? a.created_at ?? ""),
      priceAsc: (a, b) => a.price_cents - b.price_cents,
      priceDesc: (a, b) => b.price_cents - a.price_cents,
      name: (a, b) => name(a).localeCompare(name(b), lang),
      avail: (a, b) => AVAIL_RANK[availability(a)] - AVAIL_RANK[availability(b)] || b.stock - a.stock,
    };
    return [...list].sort(sorters[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, price, sets, kinds, games, avail, sort, lang, langs, brands, textMatch, graders, grades, conds]);

  // Sealed type chips: every type that has products here, in a fixed sensible order.
  const chipOrder = config.typeChips ?? (config.sealedTypes ? KIND_ORDER : []);
  const sealedKinds = chipOrder.filter((k) => all.some((p) => p.kind === k));
  const chips = !!(config.sealedTypes || config.typeChips);
  const kindPlural = (k: string) => (t(`kindsPlural.${k}`) !== `kindsPlural.${k}` ? t(`kindsPlural.${k}`) : t(`kinds.${k}`));

  // One tile per card on every list, like Single cards (owner, 30 Dec 2026); the card page shows every copy.
  const grouped = useMemo(() => groupCopies(filtered), [filtered]);
  const pages = Math.max(1, Math.ceil(grouped.length / PER_PAGE));
  const shownGroups = grouped.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const shown = shownGroups.map((g) => g.p);
  const groupById = useMemo(() => new Map(shownGroups.map((g) => [g.p.id, g])), [shownGroups]);
  const multiGame = gameCounts.size > 1;
  const activeCount = sets.length + kinds.length + games.length + avail.length + langs.length + brands.length + graders.length + grades.length + conds.length + (priceActive ? 1 : 0) + (needle ? 1 : 0);
  // Every active filter as a removable chip above the results.
  const activeChips: { key: string; label: string; remove: () => void }[] = [
    ...graders.map((v) => ({ key: `gr-${v}`, label: v, remove: () => setGraders(graders.filter((x) => x !== v)) })),
    ...grades.map((v) => ({ key: `gd-${v}`, label: `${t("list.grade")} ${v}`, remove: () => setGrades(grades.filter((x) => x !== v)) })),
    ...sets.map((v) => ({ key: `s-${v}`, label: v, remove: () => setSets(sets.filter((x) => x !== v)) })),
    ...kinds.map((v) => ({ key: `k-${v}`, label: t(`kinds.${v}`), remove: () => setKinds(kinds.filter((x) => x !== v)) })),
    ...games.map((v) => ({ key: `g-${v}`, label: t(`games.${v}`), remove: () => setGames(games.filter((x) => x !== v)) })),
    ...conds.map((v) => ({ key: `c-${v}`, label: condLabel(v), remove: () => setConds(conds.filter((x) => x !== v)) })),
    ...langs.map((v) => ({ key: `l-${v}`, label: languageName(v, lang) ?? langLabel(v, lang), remove: () => setLangs(langs.filter((x) => x !== v)) })),
    ...brands.map((v) => ({ key: `b-${v}`, label: v, remove: () => setBrands(brands.filter((x) => x !== v)) })),
    ...avail.map((v) => ({ key: `a-${v}`, label: t(`list.${v === "in_stock" ? "inStock" : v === "preorder" ? "preorder" : "soon"}`), remove: () => setAvail(avail.filter((x) => x !== v)) })),
    ...(priceActive ? [{ key: "price", label: `€${price[0]}–${price[1]}`, remove: () => setPrice([0, maxPrice]) }] : []),
    ...(needle ? [{ key: "q", label: `"${search.trim()}"`, remove: () => setSearch("") }] : []),
  ];

  const panel = (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="flex items-center gap-2 text-[16px] font-bold"><LuFilter className="size-[18px]" /> {t("list.filter")}</p>
        {activeCount > 0 && <button onClick={reset} className="text-[13px] font-semibold text-link underline-offset-2 hover:underline">{t("list.reset")}</button>}
      </div>
      {/* Same order on every list as on Single cards (owner, 30 Dec 2026): search → price → in stock → language → set →
          condition → type / grading. Groups only show when the list has values for them. */}
      <label className="relative mb-4 block">
          <span className="sr-only">{cardLook ? t("singles.searchName") : t("list.searchHere")}</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={cardLook ? t("singles.searchName") : t("list.searchHere")} className="h-11 w-full rounded-[8px] border border-line bg-surface pl-3 pr-10 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10" />
          <LuSearch className="pointer-events-none absolute right-3 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
        </label>
      {all.length > 0 && (
        <FilterGroup title={t("list.price")}>
          <PriceRange min={0} max={maxPrice} value={price[1] ? price : [0, maxPrice]} onChange={setPrice} />
        </FilterGroup>
      )}
      {availCounts.size > 0 && (
        <div className="mb-2 space-y-2 border-b border-line pb-4 text-[13.5px]">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input type="checkbox" checked={inStockOnly} onChange={(e) => setAvail(e.target.checked ? ["in_stock"] : [])} className="mt-0.5 size-4 accent-brand" />
            <span><span className="block font-semibold">{t("singles.inStockOnly")}</span><span className="text-[12.5px] text-muted">{t("singles.inStockNote")}</span></span>
          </label>
        </div>
      )}
      {langCounts.size > 0 && (
        <FilterGroup title={t("list.language")}>
          <CheckList options={[...langCounts].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ value: v, label: languageName(v, lang) ?? langLabel(v, lang), icon: <LangFlag code={v} showCode={false} hideName />, count: n }))} selected={langs} onToggle={toggle(langs, setLangs)} />
        </FilterGroup>
      )}
      {setCounts.size > 0 && (
        <FilterGroup title={t("list.set")}>
          <CheckList
            options={[...setCounts].sort((a, b) => a[0].localeCompare(b[0], lang)).map(([v, n]) => ({ value: v, label: v, count: n }))}
            selected={sets}
            onToggle={toggle(sets, setSets)}
            searchPlaceholder={t("list.searchSet")}
            initial={6}
          />
        </FilterGroup>
      )}
      {condCounts.size > 0 && (
        <FilterGroup title={t("singles.condition")}>
          <CheckList options={[...condCounts].sort((a, b) => CONDITIONS.indexOf(a[0] as (typeof CONDITIONS)[number]) - CONDITIONS.indexOf(b[0] as (typeof CONDITIONS)[number])).map(([v, n]) => ({ value: v, label: condLabel(v), icon: <span aria-hidden="true" className={cn("size-2 rounded-full", CONDITION_DOT[v] ?? "bg-faint")} />, count: n }))} selected={conds} onToggle={toggle(conds, setConds)} />
        </FilterGroup>
      )}
      {kindCounts.size > 0 && (
        <FilterGroup title={t("list.type")}>
          <CheckList options={[...kindCounts].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ value: v, label: t(`kinds.${v}`), count: n }))} selected={kinds} onToggle={toggle(kinds, setKinds)} initial={8} />
        </FilterGroup>
      )}
      {graderCounts.size > 0 && (
        <FilterGroup title={t("list.grader")}>
          <CheckList
            options={[...graderCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v, n]) => ({ value: v, label: v, count: n }))}
            selected={graders}
            onToggle={toggle(graders, setGraders)}
          />
        </FilterGroup>
      )}
      {gradeCounts.size > 0 && (
        <FilterGroup title={t("list.grade")}>
          <CheckList
            options={[...gradeCounts].sort((a, b) => gradeSort(a[0], b[0])).map(([v, n]) => ({ value: v, label: v, count: n }))}
            selected={grades}
            onToggle={toggle(grades, setGrades)}
          />
        </FilterGroup>
      )}
      {multiGame && !config.gameTabs && (
        <FilterGroup title={t("list.game")}>
          <CheckList options={[...gameCounts].map(([v, n]) => ({ value: v, label: t(`games.${v}`), count: n }))} selected={games} onToggle={toggle(games, setGames)} />
        </FilterGroup>
      )}
      {brandCounts.size > 0 && (
        <FilterGroup title={t("list.brand")}>
          <CheckList options={[...brandCounts].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ value: v, label: v, count: n }))} selected={brands} onToggle={toggle(brands, setBrands)} />
        </FilterGroup>
      )}
      {cheapCount > 0 && (
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 border-t border-line pt-4 text-[13.5px]">
          <input type="checkbox" checked={showCheap} onChange={(e) => setShowCheap(e.target.checked)} className="mt-0.5 size-4 accent-brand" />
          <span>
            <span className="block font-semibold">{t("singles.showCheap", { price: formatPrice(minCents, lang) })}</span>
            <span className="text-[12.5px] text-muted">{t("singles.showCheapNote", { n: cheapCount })}</span>
          </span>
        </label>
      )}
    </div>
  );

  // Sealed pages: the banner shows our own sealed products (in stock, most expensive first) – no card pictures.
  const sealedArt = useMemo(() => (q.status === "ok" ? [...q.data].filter((p) => p.stock > 0 && p.images?.length).sort((a, b) => b.price_cents - a.price_cents).slice(0, 3).map((p) => ({ src: p.images![0], alt: "" })) : []), [q]);

  return (
    <div>
      {config.searchHeader ? (
        config.searchHeader
      ) : config.accessoriesHero ? (
        <AccessoriesHero products={q.status === "ok" ? all : null} />
      ) : config.heroGame ? (
        <GameHero game={config.heroGame} productCount={q.status === "ok" ? all.length : undefined} />
      ) : config.catalogHeader ? (
        <CatalogHeader game={config.scope.game && config.scope.game !== "accessories" ? config.scope.game : null} section={config.catalogHeader.section} sectionTo={config.catalogHeader.to} />
      ) : (
        <PageHero
          crumbs={chips && kinds.length === 1 ? [...config.crumbs, { label: kindPlural(kinds[0]) }] : config.crumbs}
          titleA={chips && kinds.length === 1 ? (config.scope.game ? `${t(`games.${config.scope.game}`)} ` : "") : config.titleA}
          titleB={chips && kinds.length === 1 ? kindPlural(kinds[0]) : config.titleB}
          text={config.text}
          art={config.sealedTypes ? sealedArt : config.art}
          artShape={config.sealedTypes ? "box" : "card"}
          catalog={config.catalog ? { game: config.scope.game && config.scope.game !== "accessories" ? config.scope.game : null } : undefined}
        />
      )}
      {config.gameTabs && <GameTabs base={config.gameTabs} active={(config.scope.game as Game | undefined) ?? null} />}

      <div className="container-x grid gap-6 py-6 lg:grid-cols-[260px_1fr] lg:py-8">
        <StickyPanel className="hidden lg:block">{panel}</StickyPanel>

        <div className="min-w-0">
          {chips && sealedKinds.length > 0 && (
            <div role="tablist" aria-label={t("list.type")} className="no-scrollbar -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-1">
              {[null, ...sealedKinds].map((k) => {
                const on = k ? kinds.length === 1 && kinds[0] === k : kinds.length === 0;
                return (
                  <button
                    key={k ?? "all"}
                    role="tab"
                    aria-selected={on}
                    onClick={() => setKinds(k ? [k] : [])}
                    className={cn(
                      "shrink-0 rounded-full border px-3.5 py-1.5 text-[13.5px] font-semibold transition",
                      on ? "border-brand bg-brand text-white shadow-tile" : "border-line bg-surface text-ink hover:border-brand/40 hover:text-link",
                    )}
                  >
                    {k ? kindPlural(k) : config.typeChips ? t("list.accAll") : t("list.sealedTypeAll")}
                    <span className={cn("ml-1.5 text-[12px]", on ? "text-white/80" : "text-faint")}>{k ? kindCounts.get(k) ?? 0 : all.length}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[16px] font-bold">{q.status === "ok" ? (cardLook ? t("singles.found", { n: grouped.length }) : t("list.count", { n: grouped.length })) : " "}</p>
            {<label className={cn("relative order-last w-full sm:order-none sm:w-auto sm:min-w-[220px] sm:flex-1 md:max-w-xs", "lg:hidden")}>
              <span className="sr-only">{t("list.searchHere")}</span>
              <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("list.searchHere")}
                className="h-11 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10"
              />
            </label>}
            <div className="flex items-center gap-2">
              <button onClick={() => setDrawer(true)} className={cn(button({ variant: "outline", size: "sm" }), "lg:hidden")}>
                <LuSlidersHorizontal className="size-4" /> {t("list.filter")}
                {activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand text-[11px] text-white">{activeCount}</span>}
              </button>
              {!cardLook && <span className="hidden text-[13.5px] text-muted sm:inline">{t("list.sortBy")}</span>}
              <Select label={t("list.sortBy")} value={sort} onChange={(v) => setSort(v as Sort)} className={cardLook ? "w-44" : "w-48"}>
                <option value="best">{t("list.sortBest")}</option>
                <option value="new">{t("list.sortNew")}</option>
                <option value="priceAsc">{t("list.sortPriceAsc")}</option>
                <option value="priceDesc">{t("list.sortPriceDesc")}</option>
                <option value="name">{t("list.sortName")}</option>
                <option value="avail">{t("list.sortAvail")}</option>
              </Select>
              {cardLook && (
                <div className="flex gap-1" role="radiogroup" aria-label="View">
                  {([["grid", LuLayoutGrid, t("singles.grid")], ["list", LuList, t("singles.list")]] as const).map(([v, Icon, label]) => (
                    <button key={v} role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cn("flex h-11 items-center gap-1.5 rounded-[8px] border px-3 text-[13.5px] font-semibold", view === v ? "border-brand bg-brand text-white" : "border-line bg-surface hover:border-brand/40")}>
                      <Icon className="size-4" /> <span className="hidden sm:inline">{label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {activeChips.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2" aria-label={t("list.activeFilters")}>
              {activeChips.map((c) => (
                <button
                  key={c.key}
                  onClick={c.remove}
                  aria-label={t("list.removeFilter", { f: c.label })}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-brand/30 bg-brand/8 pl-3 pr-2 text-[13px] font-semibold text-brand transition hover:bg-brand/15"
                >
                  {c.label} <LuX className="size-3.5" />
                </button>
              ))}
              <button onClick={reset} className="h-8 px-1 text-[13px] font-semibold text-link underline-offset-2 hover:underline">{t("list.reset")}</button>
            </div>
          )}

          <div className="mt-4">
            {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
            {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
            {q.status === "loading" && (
              <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {Array.from({ length: 8 }, (_, i) => <li key={i}><ProductTileSkeleton /></li>)}
              </ul>
            )}
            {q.status === "ok" && all.length === 0 && <StateNotice kind="empty" title={t("list.emptyTitle")} text={t("list.emptyText")} action={<ButtonLink to="/singles" variant="outline">{t("cart.continue")}</ButtonLink>} />}
            {q.status === "ok" && all.length > 0 && filtered.length === 0 && (
              <StateNotice kind="empty" title={t("list.noResultsTitle")} text={t("list.noResultsText")} action={<button onClick={reset} className={button({ variant: "outline" })}>{t("list.reset")}</button>} />
            )}
            {shown.length > 0 && (
              <>
                {cardLook ? (view === "grid" ? (
                  <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">{shown.map((p) => <li key={p.id} className="flex"><SingleTile p={p} group={groupById.get(p.id)} /></li>)}</ul>
                ) : (
                  <SinglesTable items={shown} groups={groupById} />
                )) : (
                <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                  {/* Single cards look like on the Single cards page (name, set, number, language, rarity, condition,
                      "from" price, copies) – owner, 30 Dec 2026; sealed, slabs and accessories keep the product tile. */}
                  {shown.map((p) => <li key={p.id} className="flex">{p.kind === "single" ? <SingleTile p={p} group={groupById.get(p.id)} /> : <ProductTile product={p} className="w-full" />}</li>)}
                </ul>
                )}
                <Pagination page={page} pages={pages} onChange={(n) => { setPage(n); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
              </>
            )}
          </div>
        </div>
      </div>

      <section className="container-x">
        <div className="relative isolate flex min-h-[150px] flex-col justify-center overflow-hidden rounded-banner border border-line bg-[linear-gradient(100deg,#ffffff_0%,#f7f1ff_50%,#ecdfff_100%)] p-6 shadow-tile dark:bg-[linear-gradient(100deg,#14132a_0%,#1d1645_60%,#2c1a6d_100%)] md:flex-row md:items-center md:justify-between md:px-10">
          <LogoMark className="absolute -left-10 top-1/2 -z-10 size-48 -translate-y-1/2 text-link opacity-[0.08]" />
          <div className="max-w-xl md:pl-16">
            <h2 className="text-[24px] font-extrabold tracking-tight md:text-[28px]">
              {t("list.bannerTitleA")}<span className="font-semibold">{t("list.bannerTitleB")}</span>
            </h2>
            <p className="mt-1.5 text-[14px] text-muted">{t("list.bannerText")}</p>
          </div>
          <ButtonLink to={config.bannerTo ?? "/new"} size="sm" className="mt-4 self-start md:mt-0 md:self-center">
            {t("list.bannerCta")}
          </ButtonLink>
        </div>
      </section>
      <TrustRow />

      {/* Mobile filter drawer */}
      <div className={cn("fixed inset-0 z-50 lg:hidden", !drawer && "pointer-events-none")} aria-hidden={!drawer}>
        <div className={cn("absolute inset-0 bg-night/50 transition-opacity", drawer ? "opacity-100" : "opacity-0")} onClick={() => setDrawer(false)} />
        <div role="dialog" aria-modal="true" aria-label={t("list.filter")} className={cn("absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-[18px] bg-surface shadow-pop transition-transform duration-300", drawer ? "translate-y-0" : "translate-y-full")}>
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <span className="mx-auto h-1 w-10 rounded-full bg-line" />
            <button onClick={() => setDrawer(false)} aria-label={t("header.close")} className="absolute right-3 grid size-9 place-items-center rounded-lg hover:bg-sunken"><LuX className="size-5" /></button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">{panel}</div>
          <div className="border-t border-line p-4">
            <button onClick={() => setDrawer(false)} className={cn(button({ size: "lg" }), "w-full")}>
              {t("list.apply", { n: grouped.length })} <LuArrowRight className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

