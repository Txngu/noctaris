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
import { SearchInput, Select, Segmented } from "../../components/ui/Field";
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
  const [stockF, setStockF] = useState<StockF>(() => (query.get("lager") === "1" ? "in" : "all"));
  // Sorting by price = our own selling price (cheapest copy in stock), never market data.
  const price = (c: TcgCard) => shop.stock.get(c.id)?.minCents ?? null;

  const [search, setSearch] = useState("");
  const [rarity, setRarity] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState<Sort>("number");
  const [show, setShow] = useState<Show>("all");
  const [limit, setLimit] = useState(PAGE);

  const rarities = useMemo(() => [...new Set(cards.map((c) => c.rarity).filter(Boolean) as string[])], [cards]);
  const types = useMemo(() => [...new Set(cards.map((c) => c.category).filter(Boolean) as string[])].sort(), [cards]);

  const dex = usePokedex();
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const match = makeMatcher(search, lang, dex);
    let list = cards.filter((c) => {
      if (rarity && c.rarity !== rarity) return false;
      if (type && c.category !== type) return false;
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
  }, [cards, search, rarity, type, sort, show, my, lang, stockF, shop.stock, dex]);

  if (setQ.status === "ok" && !setQ.data) return <Placeholder notFound />;
  const set = setQ.status === "ok" ? setQ.data : null;
  // Quick "+" adds the copy in the site language (EU) or the set's language (Asian sets).
  const quickLang = set ? (cardLanguages(set.game, set.region, set.lang).includes(lang) ? lang : cardLanguages(set.game, set.region, set.lang)[0]) : "";
  const owned = cards.filter((c) => my.ownedQty(c.id) > 0).length;
  const expected = set ? set.card_count_total ?? set.card_count_official : null;
  const completeness = set ? setCompleteness(set) : "unknown";
  const regionLabel = set?.region === "eu" ? t("db.regionEuShort") : set?.region === "as" ? `${t("db.regionAsShort")} · ${langLabel(set.lang, lang)}` : null;
  const browseUrl = set ? (set.game === "pokemon" ? `/karten/pokemon?region=${set.region}${set.region === "as" ? `&lang=${set.lang}` : ""}` : `/karten/${set.game}`) : "/karten";

  return (
    <>
      <DbHeader
        crumbs={[
          { label: t("db.nav"), to: "/karten" },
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
        <div className="flex flex-col gap-2.5 md:flex-row">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setLimit(PAGE); }} placeholder={t("db.searchCards")} className="md:flex-1" />
          <Select label={t("db.rarity")} className="md:w-52" value={rarity} onChange={(v) => { setRarity(v); setLimit(PAGE); }}>
            <option value="">{t("db.allRarities")}</option>
            {rarities.map((r) => <option key={r} value={r}>{term("rarity", r, lang, set?.game)}</option>)}
          </Select>
          <Select label={t("db.type")} className="md:w-52" value={type} onChange={(v) => { setType(v); setLimit(PAGE); }}>
            <option value="">{t("db.allTypes")}</option>
            {types.map((r) => <option key={r} value={r}>{term("category", r, lang, set?.game)}</option>)}
          </Select>
          <Select label={t("db.sort")} className="md:w-52" value={sort} onChange={(v) => setSort(v as Sort)}>
            <option value="number">{t("db.sortNumber")}</option>
            <option value="name">{t("db.sortName")}</option>
            <option value="priceDesc">{t("db.sortPriceDesc")}</option>
            <option value="priceAsc">{t("db.sortPriceAsc")}</option>
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label={t("db.stockFilter")}
            value={stockF}
            onChange={(v) => { setStockF(v as StockF); setLimit(PAGE); }}
            options={[
              { value: "all", label: t("db.stockAll") },
              { value: "in", label: t("db.stockIn") },
              { value: "out", label: t("db.stockOut") },
            ]}
          />
          {my.signedIn ? (
            <Segmented
              label={t("db.show")}
              value={show}
              onChange={(v) => { setShow(v); setLimit(PAGE); }}
              options={[
                { value: "all", label: t("db.showAll") },
                { value: "owned", label: t("db.showOwned") },
                { value: "missing", label: t("db.showMissing") },
                { value: "wanted", label: t("db.showWanted") },
              ]}
            />
          ) : (
            <p className="text-[13.5px] text-muted">
              {t("db.loginToCollect")}{" "}
              <Link to="/konto" className="font-semibold text-link hover:underline">{t("db.login")}</Link>
            </p>
          )}
          </div>
          {cardsQ.status === "ok" && <p className="text-[13.5px] font-semibold text-muted">{t("db.cardsFound", { n: filtered.length })}</p>}
        </div>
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
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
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
    </>
  );
}
