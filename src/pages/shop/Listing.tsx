import { useEffect, useMemo, useState } from "react";
import { LuArrowRight, LuSlidersHorizontal, LuX, LuFilter } from "react-icons/lu";
import { useI18n, pick } from "../../lib/i18n";
import { useQuery } from "../../data/useQuery";
import { fetchScope, scopeKey, type Scope } from "../../data/shop";
import { availability, type Product } from "../../data/types";
import { PageHero } from "../../components/layout/PageHero";
import { ProductTile, ProductTileSkeleton } from "../../components/product/ProductTile";
import { TrustRow } from "../../components/home/TrustRow";
import { FilterGroup, CheckList, PriceRange, Pagination } from "../../components/shop/Filters";
import { Select } from "../../components/ui/Field";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { LogoMark } from "../../components/layout/Logo";
import { cn } from "../../lib/cn";

export type ListingConfig = {
  scope: Scope;
  crumbs: { label: string; to?: string }[];
  titleA: string;
  titleB: string;
  text: string;
  art?: { src: string; alt: string }[];
  bannerTo?: string;
};

const PER_PAGE = 24;
type Sort = "best" | "new" | "priceAsc" | "priceDesc" | "name";
type Avail = "in_stock" | "preorder" | "coming_soon";

function availKey(p: Product): Avail | null {
  const a = availability(p);
  return a === "in_stock" || a === "low" ? "in_stock" : a === "preorder" ? "preorder" : a === "coming_soon" ? "coming_soon" : null;
}

export function Listing({ config }: { config: ListingConfig }) {
  const { t, lang } = useI18n();
  const q = useQuery(`scope-${scopeKey(config.scope)}`, (db) => fetchScope(db, config.scope));
  const all = q.status === "ok" ? q.data : [];

  const maxPrice = useMemo(() => Math.max(10, Math.ceil(Math.max(0, ...all.map((p) => p.price_cents)) / 100)), [all]);
  const [price, setPrice] = useState<[number, number]>([0, 0]);
  const [sets, setSets] = useState<string[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const [games, setGames] = useState<string[]>([]);
  const [avail, setAvail] = useState<Avail[]>([]);
  const [sort, setSort] = useState<Sort>("best");
  const [page, setPage] = useState(1);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => setPrice([0, maxPrice]), [maxPrice]);
  useEffect(() => setPage(1), [price, sets, kinds, games, avail, sort]);

  const toggle = <T,>(list: T[], set: (v: T[]) => void) => (v: T) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const priceActive = price[1] > 0 && (price[0] > 0 || price[1] < maxPrice);
  const reset = () => {
    setPrice([0, maxPrice]);
    setSets([]);
    setKinds([]);
    setGames([]);
    setAvail([]);
  };

  // Apply every filter except one → that filter's counts stay meaningful.
  const pass = (p: Product, skip?: string) =>
    (skip === "price" || !priceActive || (p.price_cents >= price[0] * 100 && p.price_cents <= price[1] * 100)) &&
    (skip === "set" || !sets.length || sets.includes(p.set_name ?? "")) &&
    (skip === "kind" || !kinds.length || kinds.includes(p.kind)) &&
    (skip === "game" || !games.length || games.includes(p.game)) &&
    (skip === "avail" || !avail.length || avail.includes(availKey(p) as Avail));

  const count = (skip: string, key: (p: Product) => string | null) => {
    const m = new Map<string, number>();
    for (const p of all) if (pass(p, skip)) {
      const k = key(p);
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const setCounts = count("set", (p) => p.set_name ?? null);
  const kindCounts = count("kind", (p) => p.kind);
  const gameCounts = count("game", (p) => p.game);
  const availCounts = count("avail", availKey);

  const filtered = useMemo(() => {
    const list = all.filter((p) => pass(p));
    const name = (p: Product) => pick(p, "name", lang);
    const sorters: Record<Sort, (a: Product, b: Product) => number> = {
      best: (a, b) => b.sold_count - a.sold_count,
      new: (a, b) => (b.release_date ?? b.created_at ?? "").localeCompare(a.release_date ?? a.created_at ?? ""),
      priceAsc: (a, b) => a.price_cents - b.price_cents,
      priceDesc: (a, b) => b.price_cents - a.price_cents,
      name: (a, b) => name(a).localeCompare(name(b), lang),
    };
    return [...list].sort(sorters[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, price, sets, kinds, games, avail, sort, lang]);

  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const shown = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const multiGame = gameCounts.size > 1;
  const activeCount = sets.length + kinds.length + games.length + avail.length + (priceActive ? 1 : 0);

  const panel = (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="flex items-center gap-2 text-[16px] font-bold"><LuFilter className="size-[18px]" /> {t("list.filter")}</p>
        {activeCount > 0 && <button onClick={reset} className="text-[13px] font-semibold text-brand underline-offset-2 hover:underline">{t("list.reset")}</button>}
      </div>
      {all.length > 0 && (
        <FilterGroup title={t("list.price")}>
          <PriceRange min={0} max={maxPrice} value={price[1] ? price : [0, maxPrice]} onChange={setPrice} />
        </FilterGroup>
      )}
      {multiGame && (
        <FilterGroup title={t("list.game")}>
          <CheckList options={[...gameCounts].map(([v, n]) => ({ value: v, label: t(`games.${v}`), count: n }))} selected={games} onToggle={toggle(games, setGames)} />
        </FilterGroup>
      )}
      {setCounts.size > 0 && (
        <FilterGroup title={t("list.set")}>
          <CheckList
            options={[...setCounts].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ value: v, label: v, count: n }))}
            selected={sets}
            onToggle={toggle(sets, setSets)}
            searchPlaceholder={t("list.searchSet")}
          />
        </FilterGroup>
      )}
      {kindCounts.size > 0 && (
        <FilterGroup title={t("list.type")}>
          <CheckList options={[...kindCounts].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ value: v, label: t(`kinds.${v}`), count: n }))} selected={kinds} onToggle={toggle(kinds, setKinds)} initial={8} />
        </FilterGroup>
      )}
      {availCounts.size > 0 && (
        <FilterGroup title={t("list.availability")}>
          <CheckList
            options={(["in_stock", "preorder", "coming_soon"] as Avail[]).filter((a) => availCounts.has(a)).map((a) => ({ value: a, label: t(`list.${a === "in_stock" ? "inStock" : a === "preorder" ? "preorder" : "soon"}`), count: availCounts.get(a)! }))}
            selected={avail}
            onToggle={toggle(avail, setAvail) as (v: string) => void}
          />
        </FilterGroup>
      )}
    </div>
  );

  return (
    <>
      <PageHero crumbs={config.crumbs} titleA={config.titleA} titleB={config.titleB} text={config.text} art={config.art} />

      <div className="container-x grid gap-6 py-6 lg:grid-cols-[260px_1fr] lg:py-8">
        <aside className="hidden self-start rounded-tile border border-line bg-surface p-5 shadow-tile lg:sticky lg:top-4 lg:block">{panel}</aside>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[16px] font-bold">{q.status === "ok" ? t("list.count", { n: filtered.length }) : " "}</p>
            <div className="flex items-center gap-2">
              <button onClick={() => setDrawer(true)} className={cn(button({ variant: "outline", size: "sm" }), "lg:hidden")}>
                <LuSlidersHorizontal className="size-4" /> {t("list.filter")}
                {activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand text-[11px] text-white">{activeCount}</span>}
              </button>
              <span className="hidden text-[13.5px] text-muted sm:inline">{t("list.sortBy")}</span>
              <Select label={t("list.sortBy")} value={sort} onChange={(v) => setSort(v as Sort)} className="w-48">
                <option value="best">{t("list.sortBest")}</option>
                <option value="new">{t("list.sortNew")}</option>
                <option value="priceAsc">{t("list.sortPriceAsc")}</option>
                <option value="priceDesc">{t("list.sortPriceDesc")}</option>
                <option value="name">{t("list.sortName")}</option>
              </Select>
            </div>
          </div>

          <div className="mt-4">
            {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
            {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
            {q.status === "loading" && (
              <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {Array.from({ length: 8 }, (_, i) => <li key={i}><ProductTileSkeleton /></li>)}
              </ul>
            )}
            {q.status === "ok" && all.length === 0 && <StateNotice kind="empty" title={t("list.emptyTitle")} text={t("list.emptyText")} />}
            {q.status === "ok" && all.length > 0 && filtered.length === 0 && (
              <StateNotice kind="empty" title={t("list.noResultsTitle")} text={t("list.noResultsText")} action={<button onClick={reset} className={button({ variant: "outline" })}>{t("list.reset")}</button>} />
            )}
            {shown.length > 0 && (
              <>
                <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                  {shown.map((p) => <li key={p.id} className="flex"><ProductTile product={p} className="w-full" /></li>)}
                </ul>
                <Pagination page={page} pages={pages} onChange={(n) => { setPage(n); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
              </>
            )}
          </div>
        </div>
      </div>

      <section className="container-x">
        <div className="relative isolate flex min-h-[150px] flex-col justify-center overflow-hidden rounded-banner border border-line bg-[linear-gradient(100deg,#ffffff_0%,#f7f1ff_50%,#ecdfff_100%)] p-6 shadow-tile dark:bg-[linear-gradient(100deg,#14132a_0%,#1d1645_60%,#2c1a6d_100%)] md:flex-row md:items-center md:justify-between md:px-10">
          <LogoMark className="absolute -left-10 top-1/2 -z-10 size-48 -translate-y-1/2 text-brand opacity-[0.08]" />
          <div className="max-w-xl md:pl-16">
            <h2 className="text-[24px] font-extrabold tracking-tight md:text-[28px]">
              {t("list.bannerTitleA")}<span className="font-semibold">{t("list.bannerTitleB")}</span>
            </h2>
            <p className="mt-1.5 text-[14px] text-muted">{t("list.bannerText")}</p>
          </div>
          <ButtonLink to={config.bannerTo ?? "/neuheiten"} size="sm" className="mt-4 self-start md:mt-0 md:self-center">
            {t("list.bannerCta")}
          </ButtonLink>
        </div>
      </section>
      <TrustRow />

      {/* Mobile filter drawer */}
      <div className={cn("fixed inset-0 z-50 lg:hidden", !drawer && "pointer-events-none")} aria-hidden={!drawer}>
        <div className={cn("absolute inset-0 bg-[#0b0a16]/50 transition-opacity", drawer ? "opacity-100" : "opacity-0")} onClick={() => setDrawer(false)} />
        <div role="dialog" aria-modal="true" aria-label={t("list.filter")} className={cn("absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-[18px] bg-surface shadow-pop transition-transform duration-300", drawer ? "translate-y-0" : "translate-y-full")}>
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <span className="mx-auto h-1 w-10 rounded-full bg-line" />
            <button onClick={() => setDrawer(false)} aria-label={t("header.close")} className="absolute right-3 grid size-9 place-items-center rounded-lg hover:bg-sunken"><LuX className="size-5" /></button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">{panel}</div>
          <div className="border-t border-line p-4">
            <button onClick={() => setDrawer(false)} className={cn(button({ size: "lg" }), "w-full")}>
              {t("list.apply", { n: filtered.length })} <LuArrowRight className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

