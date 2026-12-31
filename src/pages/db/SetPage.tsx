import { useLocation } from "../../lib/router";
import { useMemo, useState } from "react";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { fetchSet, fetchSetCards, localName, setCompleteness, type TcgCard } from "../../data/catalog";
import { DbHeader } from "../../components/db/DbHeader";
import { cardLanguages } from "../../components/ui/LangFlag";
import { CardTile } from "../../components/db/CardTile";
import { formatDate } from "../../components/db/Price";
import { useMyCards } from "../../components/db/useMyCards";
import { langLabel } from "../../components/db/games";
import { AsSetNameNote } from "../../components/db/NoTranslation";
import { Select } from "../../components/ui/Field";
import { FilterGroup, CheckList, PriceRange } from "../../components/shop/Filters";
import { LangFlag } from "../../components/ui/LangFlag";
import { CONDITION_DOT, languageName } from "../../data/cardLabels";
import { CONDITIONS } from "../../data/types";
import { cn } from "../../lib/cn";
import { LuSearch, LuSlidersHorizontal } from "react-icons/lu";
import { StateNotice } from "../../components/ui/StateNotice";
import { CardImage } from "../../components/ui/CardImage";
import { button } from "../../components/ui/Button";
import { Placeholder } from "../Placeholder";
import { useShopStock } from "../../components/db/useShopStock";
import { term } from "../../data/terms";
import { makeMatcher, usePokedex } from "../../data/pokedex";
import { eraLabel } from "../../data/jpEras";

const PAGE = 60;
type Sort = "number" | "name" | "priceDesc" | "priceAsc";
type Show = "all" | "owned" | "missing" | "wanted";
type StockF = "all" | "in" | "out";

export function SetPage({ id }: { id: number }) {
  const { t, lang } = useI18n();
  const setQ = useQuery(`set-${id}`, (db) => fetchSet(db, id));
  const cardsQ = useQuery(`set-cards-${id}`, (db) => fetchSetCards(db, id));
  const cards = cardsQ.status === "ok" ? cardsQ.data : [];
  const ids = useMemo(() => cards.map((c) => c.id), [cards]);
  const my = useMyCards(ids);
  const shop = useShopStock(ids);
  // opened from "Cards in stock" in the set list → show only what we have in stock (can be switched back)
  const { query } = useLocation();
  const [stockF, setStockF] = useState<StockF>(() => (query.get("stock") === "1" ? "in" : "all"));
  // Sorting by price = our own selling price (cheapest copy in stock), never market data.
  const price = (c: TcgCard) => shop.stock.get(c.id)?.minCents ?? null;

  const [search, setSearch] = useState("");
  const [rarities_, setRarities] = useState<string[]>([]);
  const [types_, setTypes] = useState<string[]>([]);
  const [langs, setLangs] = useState<string[]>([]);
  const [conds, setConds] = useState<string[]>([]);
  const [priceSel, setPriceSel] = useState<[number, number] | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [sort, setSort] = useState<Sort>("number");
  const [show, setShow] = useState<Show>("all");
  const [limit, setLimit] = useState(PAGE);

  const rarities = useMemo(() => [...new Set(cards.map((c) => c.rarity).filter(Boolean) as string[])], [cards]);
  const types = useMemo(() => [...new Set(cards.map((c) => c.category).filter(Boolean) as string[])].sort(), [cards]);

  // Language / condition / price filters are about OUR copies (owner, 30 Dec 2026: same filters as Single cards,
  // but the whole set stays visible – no "under €1" switch here). Choosing one of them shows only cards we have.
  const offers = (c: TcgCard) => shop.stock.get(c.id)?.offers ?? [];
  const maxPrice = useMemo(() => Math.max(10, Math.ceil(Math.max(0, ...[...shop.stock.values()].map((x) => Math.max(...x.offers.map((o) => o.cents), 0))) / 100)), [shop.stock]);
  const price2: [number, number] = priceSel ?? [0, maxPrice];
  const priceActive = !!priceSel && (priceSel[0] > 0 || priceSel[1] < maxPrice);
  const offerOk = (o: { lang: string | null; cond: string | null; cents: number }) =>
    (!langs.length || langs.includes(o.lang ?? "")) && (!conds.length || conds.includes(o.cond ?? "")) && (!priceActive || (o.cents >= price2[0] * 100 && o.cents <= price2[1] * 100));
  const copyFilter = langs.length > 0 || conds.length > 0 || priceActive;
  const langCounts = useMemo(() => { const m = new Map<string, number>(); for (const c of cards) for (const l of new Set(offers(c).map((o) => o.lang).filter(Boolean) as string[])) m.set(l, (m.get(l) ?? 0) + 1); return m; }, [cards, shop.stock]); // eslint-disable-line react-hooks/exhaustive-deps
  const condCounts = useMemo(() => { const m = new Map<string, number>(); for (const c of cards) for (const k of new Set(offers(c).map((o) => o.cond).filter(Boolean) as string[])) m.set(k, (m.get(k) ?? 0) + 1); return m; }, [cards, shop.stock]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (list: string[], set: (v: string[]) => void) => (v: string) => { set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]); setLimit(PAGE); };
  const reset = () => { setSearch(""); setRarities([]); setTypes([]); setLangs([]); setConds([]); setPriceSel(null); setStockF("all"); setShow("all"); setLimit(PAGE); };
  const active = rarities_.length + types_.length + langs.length + conds.length + (priceActive ? 1 : 0) + (stockF !== "all" ? 1 : 0) + (show !== "all" ? 1 : 0) + (search ? 1 : 0);

  const dex = usePokedex();
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const match = makeMatcher(search, lang, dex);
    let list = cards.filter((c) => {
      if (rarities_.length && !rarities_.includes(c.rarity ?? "")) return false;
      if (types_.length && !types_.includes(c.category ?? "")) return false;
      if (copyFilter && !offers(c).some(offerOk)) return false;
      if (needle && !match(c.name, localName(c, lang), ...Object.values(c.names ?? {}), c.number)) return false;
      if (show === "owned" && !my.ownedQty(c.id)) return false;
      if (show === "missing" && my.ownedQty(c.id)) return false;
      if (show === "wanted" && !my.wants.has(c.id)) return false;
      if (stockF === "in" && !shop.stock.has(c.id)) return false;
      if (stockF === "out" && shop.stock.has(c.id)) return false;
      return true;
    });
    if (sort === "name") list = [...list].sort((a, b) => localName(a, lang).localeCompare(localName(b, lang), lang));
    // Cards without a price always go last – "no price" is not "0 €".
    if (sort === "priceDesc" || sort === "priceAsc") {
      const dir = sort === "priceDesc" ? -1 : 1;
      list = [...list].sort((a, b) => {
        const pa = price(a);
        const pb = price(b);
        if (pa == null) return pb == null ? 0 : 1;
        if (pb == null) return -1;
        return (pa - pb) * dir;
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, search, rarities_, types_, langs, conds, priceSel, sort, show, my, lang, stockF, shop.stock, dex]);

  if (setQ.status === "ok" && !setQ.data) return <Placeholder notFound />;
  const set = setQ.status === "ok" ? setQ.data : null;
  // Quick "+" adds the copy in the site language (EU) or the set's language (Asian sets).
  const quickLang = set ? (cardLanguages(set.game, set.region, set.lang).includes(lang) ? lang : cardLanguages(set.game, set.region, set.lang)[0]) : "";
  const owned = cards.filter((c) => my.ownedQty(c.id) > 0).length;
  const expected = set ? set.card_count_total ?? set.card_count_official : null;
  const completeness = set ? setCompleteness(set) : "unknown";
  const regionLabel = set?.region === "eu" ? t("db.regionEuShort") : set?.region === "as" ? `${t("db.regionAsShort")} · ${langLabel(set.lang, lang)}` : null;
  const browseUrl = set ? (set.game === "pokemon" ? `/cards/pokemon?region=${set.region}${set.region === "as" ? `&lang=${set.lang}` : ""}` : `/cards/${set.game}`) : "/cards";

  return (
    <>
      <DbHeader
        crumbs={[
          { label: t("db.nav"), to: "/cards" },
          ...(set ? [{ label: t(`games.${set.game}`), to: browseUrl }, { label: localName(set, lang) }] : []),
        ]}
        title={set ? localName(set, lang) : <span className="inline-block h-9 w-64 animate-pulse rounded bg-sunken" />}
        side={
          set && (set.logo_url || set.symbol_url) ? (
            <CardImage src={set.logo_url ?? set.symbol_url} alt="" className="hidden h-20 w-48 bg-transparent md:block" />
          ) : undefined
        }
      >
        {set && (
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[13.5px]">
            {regionLabel && (
              <div className="flex gap-1.5"><dt className="text-muted">{t("db.region")}</dt><dd className="font-semibold">{regionLabel}</dd></div>
            )}
            {(set.code || set.region === "as") && <div className="flex gap-1.5"><dt className="text-muted">{t("db.code")}</dt><dd className="font-semibold">{set.code ?? set.external_id}</dd></div>}
            {set.region === "as" && !set.names?.[lang] && <div><AsSetNameNote set={set} lang={lang} /></div>}
            <div className="flex gap-1.5"><dt className="text-muted">{t("db.released")}</dt><dd className="font-semibold">{formatDate(set.release_date, lang) ?? t("db.unknownDate")}</dd></div>
            {set.series && <div className="flex gap-1.5"><dt className="text-muted">{t("db.series")}</dt><dd className="font-semibold">{eraLabel(set.series)}</dd></div>}
            <div className="flex gap-1.5">
              <dt className="text-muted">{t("db.cards")}</dt>
              <dd className={completeness === "partial" ? "font-semibold text-low dark:text-low" : "font-semibold"}>
                {completeness === "partial" ? t("db.incomplete", { a: set.cards_available, b: expected ?? "?" }) : set.cards_available}
              </dd>
            </div>
          </dl>
        )}
        {my.signedIn && set && cards.length > 0 && (
          <div className="mt-4 max-w-sm">
            <p className="flex justify-between text-[12.5px] font-semibold text-muted">
              <span>{t("db.progress", { a: owned, b: cards.length })}</span>
              <span>{Math.round((owned / cards.length) * 100)}%</span>
            </p>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-sunken">
              <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${(owned / cards.length) * 100}%` }} />
            </div>
          </div>
        )}
      </DbHeader>

      <div className="container-x py-6 md:py-8">
        <div className="grid items-start gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Filters – same look and order as Single cards (owner, 30 Dec 2026) */}
        <aside className={cn("rounded-tile border border-line bg-surface p-4 shadow-tile lg:sticky lg:top-24 lg:block", panelOpen ? "block" : "hidden")} aria-label={t("list.filters")}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-bold">{t("list.filters")}</h2>
            {active > 0 && <button onClick={reset} className="text-[13px] font-semibold text-link hover:underline">{t("list.reset")}</button>}
          </div>
          <label className="relative mb-4 block">
            <span className="sr-only">{t("db.searchCards")}</span>
            <input value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE); }} placeholder={t("db.searchCards")} className="h-11 w-full rounded-[8px] border border-line bg-surface pl-3 pr-10 text-[14px] outline-none focus:border-brand focus:ring-4 focus:ring-brand/15" />
            <LuSearch aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
          </label>
          {shop.stock.size > 0 && <FilterGroup title={t("list.price")}><PriceRange min={0} max={maxPrice} value={price2} onChange={(v) => { setPriceSel(v); setLimit(PAGE); }} /></FilterGroup>}
          <FilterGroup title={t("db.stockFilter")}>
            <CheckList options={[{ value: "in", label: t("db.stockIn"), count: cards.filter((c) => shop.stock.has(c.id)).length }, { value: "out", label: t("db.stockOut"), count: cards.filter((c) => !shop.stock.has(c.id)).length }]} selected={stockF === "all" ? [] : [stockF]} onToggle={(v) => { setStockF(stockF === v ? "all" : (v as StockF)); setLimit(PAGE); }} />
          </FilterGroup>
          {my.signedIn && (
            <FilterGroup title={t("db.show")}>
              <CheckList options={[{ value: "owned", label: t("db.showOwned"), count: owned }, { value: "missing", label: t("db.showMissing"), count: cards.length - owned }, { value: "wanted", label: t("db.showWanted"), count: cards.filter((c) => my.wants.has(c.id)).length }]} selected={show === "all" ? [] : [show]} onToggle={(v) => { setShow(show === v ? "all" : (v as Show)); setLimit(PAGE); }} />
            </FilterGroup>
          )}
          {langCounts.size > 0 && (
            <FilterGroup title={t("singles.language")}>
              <CheckList options={[...langCounts].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ value: v, label: languageName(v, lang) ?? v.toUpperCase(), icon: <LangFlag code={v} showCode={false} hideName />, count: n }))} selected={langs} onToggle={toggle(langs, setLangs)} />
            </FilterGroup>
          )}
          {rarities.length > 0 && (
            <FilterGroup title={t("db.rarity")}>
              <CheckList options={rarities.map((r) => ({ value: r, label: term("rarity", r, lang, set?.game) ?? r, count: cards.filter((c) => c.rarity === r).length }))} selected={rarities_} onToggle={toggle(rarities_, setRarities)} />
            </FilterGroup>
          )}
          {types.length > 0 && (
            <FilterGroup title={t("db.type")}>
              <CheckList options={types.map((r) => ({ value: r, label: term("category", r, lang, set?.game) ?? r, count: cards.filter((c) => c.category === r).length }))} selected={types_} onToggle={toggle(types_, setTypes)} />
            </FilterGroup>
          )}
          {condCounts.size > 0 && (
            <FilterGroup title={t("singles.condition")}>
              <CheckList options={[...condCounts].sort((a, b) => CONDITIONS.indexOf(a[0] as (typeof CONDITIONS)[number]) - CONDITIONS.indexOf(b[0] as (typeof CONDITIONS)[number])).map(([v, n]) => ({ value: v, label: t(`condName.${v}`) !== `condName.${v}` ? t(`condName.${v}`) : v, icon: <span aria-hidden="true" className={cn("size-2 rounded-full", CONDITION_DOT[v] ?? "bg-faint")} />, count: n }))} selected={conds} onToggle={toggle(conds, setConds)} />
            </FilterGroup>
          )}
        </aside>
        <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPanelOpen((v) => !v)} aria-expanded={panelOpen} className={cn(button({ variant: "outline", size: "sm" }), "lg:hidden")}>
              <LuSlidersHorizontal aria-hidden="true" className="size-4" /> {t("list.filters")}{active ? ` (${active})` : ""}
            </button>
            {cardsQ.status === "ok" && <p className="text-[14px] font-bold">{t("db.cardsFound", { n: filtered.length })}</p>}
          </div>
          <Select label={t("db.sort")} className="w-52" value={sort} onChange={(v) => setSort(v as Sort)}>
            <option value="number">{t("db.sortNumber")}</option>
            <option value="name">{t("db.sortName")}</option>
            <option value="priceDesc">{t("db.sortPriceDesc")}</option>
            <option value="priceAsc">{t("db.sortPriceAsc")}</option>
          </Select>
        </div>
        {!my.signedIn && (
          <p className="mt-2 text-[13.5px] text-muted">{t("db.loginToCollect")} <Link to="/account" className="font-semibold text-link hover:underline">{t("db.login")}</Link></p>
        )}
        {my.error && <p className="mt-3 rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] text-sale">{t("db.saveError")}</p>}

        <div className="mt-5">
          {cardsQ.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
          {cardsQ.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={cardsQ.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
          {cardsQ.status === "loading" && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6" aria-busy="true">
              {Array.from({ length: 12 }, (_, i) => <li key={i} className="aspect-[63/110] animate-pulse rounded-tile bg-sunken" />)}
            </ul>
          )}
          {cardsQ.status === "ok" && cards.length === 0 && <StateNotice kind="empty" title={t("db.noCardsFound")} text={set ? t("db.incomplete", { a: 0, b: expected ?? "?" }) : undefined} />}
          {cardsQ.status === "ok" && cards.length > 0 && filtered.length === 0 && <StateNotice kind="empty" title={t("db.noCardsFound")} text={t("db.noSetsFoundText")} />}
          {filtered.length > 0 && (
            <>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                {filtered.slice(0, limit).map((c) => (
                  <li key={c.id}>
                    <CardTile
                      card={c}
                      owned={my.ownedQty(c.id)}
                      wanted={my.wants.has(c.id)}
                      signedIn={my.signedIn}
                      onAdd={() => my.addOne(c.id, quickLang)}
                      onWant={() => my.toggleWant(c.id)}
                      shop={shop.stock.get(c.id) ?? null}
                      stockReady={shop.ready}
                    />
                  </li>
                ))}
              </ul>
              {filtered.length > limit && (
                <div className="mt-6 text-center">
                  <button onClick={() => setLimit((l) => l + PAGE)} className={button({ variant: "outline" })}>
                    {t("db.showMore")} ({filtered.length - limit})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        </div>
        </div>
      </div>
    </>
  );
}
