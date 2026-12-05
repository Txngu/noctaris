import { fetchStockedSets } from "../../data/shop";
import { useMemo, useState } from "react";
import { LuGlobe, LuMapPin } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link, navigate, useLocation } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { useAuth } from "../../lib/auth";
import { AS_LANGS, fetchSets, localName, setCompleteness, TCG_GAMES, type Region, type TcgGame, type TcgSet } from "../../data/catalog";
import { langLabel, GAME_STYLE } from "../../components/db/games";
import { AsSetNameNote } from "../../components/db/NoTranslation";
import { DbHeader } from "../../components/db/DbHeader";
import { formatDate } from "../../components/db/Price";
import { SearchInput, Select, Segmented } from "../../components/ui/Field";
import { StateNotice } from "../../components/ui/StateNotice";
import { CardImage } from "../../components/ui/CardImage";
import { button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { Placeholder } from "../Placeholder";

const PAGE = 48;
type Sort = "newest" | "oldest" | "name";

function RegionTabs({ region, onChange }: { region: Region; onChange: (r: "eu" | "as") => void }) {
  const { t } = useI18n();
  const tabs = [
    { id: "eu" as const, icon: LuGlobe, title: t("db.regionEu"), hint: t("db.regionEuHint") },
    { id: "as" as const, icon: LuMapPin, title: t("db.regionAs"), hint: t("db.regionAsHint") },
  ];
  return (
    <div role="tablist" aria-label="Region" className="grid grid-cols-2 gap-2 sm:max-w-[640px]">
      {tabs.map((tab) => {
        const active = region === tab.id;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              "flex items-start gap-3 rounded-tile border-2 p-3.5 text-left transition md:p-4",
              active ? "border-brand bg-tint" : "border-line bg-surface hover:border-brand/40",
            )}
          >
            <span className={cn("grid size-10 shrink-0 place-items-center rounded-[10px] text-[15px] font-extrabold", active ? "bg-brand text-white" : "bg-sunken text-muted")}>
              {tab.id.toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className={cn("block text-[14.5px] font-bold leading-tight", active ? "text-tint-ink" : "text-ink")}>{tab.title}</span>
              <span className="mt-0.5 hidden text-[12.5px] leading-snug text-muted sm:block">{tab.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Set artwork: logo → symbol → printed code. Never a made-up image. */
function SetArt({ set }: { set: TcgSet }) {
  const src = set.logo_url ?? set.symbol_url;
  if (src) return <CardImage src={src} alt="" className="h-full w-full bg-transparent" imgClassName="p-1" />;
  return (
    <span className="grid h-full w-full place-items-center">
      <span className="rounded-[8px] border border-line bg-surface px-3 py-1.5 text-[15px] font-extrabold tracking-wide text-muted">
        {set.code ?? set.external_id}
      </span>
    </span>
  );
}

function SetTile({ set, owned, inStock }: { set: TcgSet; owned?: number; inStock?: number }) {
  const { t, lang } = useI18n();
  const completeness = setCompleteness(set);
  const expected = set.card_count_total ?? set.card_count_official;
  const date = formatDate(set.release_date, lang);
  const pct = owned && set.cards_available ? Math.min(100, Math.round((owned / set.cards_available) * 100)) : 0;

  return (
    <Link
      to={`/karten/set/${set.id}`}
      className="group flex h-full flex-col rounded-tile border border-line bg-surface p-4 shadow-tile transition hover:border-brand/30 hover:shadow-pop"
    >
      <span className="block h-[72px] rounded-[8px] bg-sunken/60 transition-colors group-hover:bg-tint/60">
        <SetArt set={set} />
      </span>
      <span className="mt-3 line-clamp-2 text-[15px] font-bold leading-snug">{localName(set, lang)}</span>
      <AsSetNameNote set={set} lang={lang} className="mt-1.5 self-start" />
      <span className="mt-1 text-[12.5px] text-muted">
        {[set.code ?? (set.region === "as" ? set.external_id : null), date ?? t("db.unknownDate")].filter(Boolean).join(" · ")}
      </span>
      {set.series && <span className="mt-0.5 line-clamp-1 text-[12.5px] text-faint">{set.series}</span>}
      {!!inStock && <span className="mt-1.5 self-start rounded-[6px] bg-ok/15 px-2 py-0.5 text-[11.5px] font-bold text-ok">{t("db.setInStock", { n: inStock })}</span>}
      <span className="mt-auto pt-3">
        {completeness === "partial" ? (
          <span className="inline-flex rounded-[6px] bg-low/15 px-2 py-1 text-[11.5px] font-bold text-[#a16207] dark:text-low">
            {t("db.incomplete", { a: set.cards_available, b: expected ?? "?" })}
          </span>
        ) : (
          <span className="inline-flex rounded-[6px] bg-sunken px-2 py-1 text-[11.5px] font-bold text-muted">
            {completeness === "complete" ? t("db.complete", { n: set.cards_available }) : t("db.cardsAvailable", { n: set.cards_available })}
          </span>
        )}
        {owned !== undefined && owned > 0 && (
          <span className="mt-2.5 block">
            <span className="flex justify-between text-[11.5px] font-semibold text-muted">
              <span>{t("db.progress", { a: owned, b: set.cards_available })}</span>
              <span>{pct}%</span>
            </span>
            <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-sunken">
              <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
            </span>
          </span>
        )}
      </span>
    </Link>
  );
}

function useProgress(game: TcgGame) {
  const { user } = useAuth();
  return useQuery(`progress-${game}-${user?.id ?? "anon"}`, async (db) => {
    if (!user) return new Map<number, number>();
    const { data, error } = await db.rpc("my_set_progress", { p_game: game });
    if (error) throw error;
    return new Map((data as { set_id: number; owned: number }[]).map((r) => [r.set_id, r.owned]));
  }, { cache: false });
}

export function SetBrowser({ game }: { game: string }) {
  const { t, lang } = useI18n();
  const { query } = useLocation();
  const valid = (TCG_GAMES as string[]).includes(game);
  const g = game as TcgGame;
  const region: Region = g === "pokemon" ? (query.get("region") === "as" ? "as" : "eu") : "global";
  const asLang = AS_LANGS.includes(query.get("lang") as (typeof AS_LANGS)[number]) ? (query.get("lang") as string) : "ja";
  const dataLang = region === "as" ? asLang : "en";

  const [search, setSearch] = useState("");
  const [series, setSeries] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [limit, setLimit] = useState(PAGE);
  const [stockF, setStockF] = useState<"all" | "in" | "out">("all");
  const stocked = useQuery(`stocked-sets-${g}`, (db) => fetchStockedSets(db, g), { cache: false });
  const stockBySet = stocked.status === "ok" ? stocked.data : null;

  const q = useQuery(`sets-${g}-${region}-${dataLang}`, (db) => fetchSets(db, g, region, dataLang));
  const progress = useProgress(g);
  const ownedBySet = progress.status === "ok" ? progress.data : undefined;

  const sets = q.status === "ok" ? q.data : [];
  const seriesList = useMemo(() => [...new Set(sets.map((s) => s.series).filter(Boolean) as string[])], [sets]);
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    let list = sets.filter(
      (s) =>
        (!series || s.series === series) &&
        (stockF === "all" || !stockBySet || (stockF === "in" ? stockBySet.has(s.id) : !stockBySet.has(s.id))) &&
        (!needle || [s.name, localName(s, lang), s.code ?? "", s.external_id].some((v) => v.toLowerCase().includes(needle))),
    );
    if (sort === "name") list = [...list].sort((a, b) => localName(a, lang).localeCompare(localName(b, lang), lang));
    if (sort === "oldest") list = [...list].reverse();
    return list;
  }, [sets, search, series, sort, lang, stockF, stockBySet]);

  if (!valid) return <Placeholder notFound />;
  const style = GAME_STYLE[g];
  const reset = () => {
    setSearch("");
    setSeries("");
    setLimit(PAGE);
  };
  const setRegion = (r: "eu" | "as") => {
    reset();
    navigate(r === "as" ? `/karten/pokemon?region=as&lang=${asLang}` : "/karten/pokemon?region=eu");
  };

  return (
    <>
      <DbHeader
        crumbs={[{ label: t("db.nav"), to: "/karten" }, { label: t(`games.${g}`) }]}
        title={
          <span className="flex items-center gap-3">
            <span className="h-9 w-1.5 rounded-full" style={{ background: style.bg }} aria-hidden="true" />
            {t(`games.${g}`)}
          </span>
        }
      />

      <div className="container-x py-6 md:py-8">
        {g === "pokemon" && (
          <div className="mb-6 space-y-3">
            <RegionTabs region={region} onChange={setRegion} />
            {region === "as" && (
              <Segmented
                label={t("db.language")}
                value={asLang}
                onChange={(l) => {
                  reset();
                  navigate(`/karten/pokemon?region=as&lang=${l}`);
                }}
                options={AS_LANGS.map((l) => ({ value: l, label: langLabel(l, lang) }))}
                className="w-fit max-w-full"
              />
            )}
          </div>
        )}

        <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setLimit(PAGE); }} placeholder={t("db.searchSets")} className="md:max-w-sm md:flex-1" />
          {seriesList.length > 1 && (
            <Select label={t("db.series")} value={series} onChange={(v) => { setSeries(v); setLimit(PAGE); }} className="md:w-60">
              <option value="">{t("db.allSeries")}</option>
              {seriesList.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          )}
          <Select label={t("db.sort")} value={sort} onChange={(v) => setSort(v as Sort)} className="md:w-48">
            <option value="newest">{t("db.sortNewest")}</option>
            <option value="oldest">{t("db.sortOldest")}</option>
            <option value="name">{t("db.sortName")}</option>
          </Select>
          <Segmented
            label={t("db.stockFilter")}
            value={stockF}
            onChange={(v) => { setStockF(v as "all" | "in" | "out"); setLimit(PAGE); }}
            options={[
              { value: "all", label: t("db.stockAll") },
              { value: "in", label: t("db.stockInSets") },
              { value: "out", label: t("db.stockOut") },
            ]}
          />
          {q.status === "ok" && <p className="text-[13.5px] font-semibold text-muted md:ml-auto">{t("db.setsFound", { n: filtered.length })}</p>}
        </div>

        <div className="mt-5">
          {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
          {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
          {q.status === "loading" && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" aria-busy="true">
              {Array.from({ length: 12 }, (_, i) => <li key={i} className="h-[220px] animate-pulse rounded-tile bg-sunken" />)}
            </ul>
          )}
          {q.status === "ok" && sets.length === 0 && <StateNotice kind="empty" title={t("db.noData")} text={t("db.noDataText")} />}
          {q.status === "ok" && sets.length > 0 && filtered.length === 0 && <StateNotice kind="empty" title={t("db.noSetsFound")} text={t("db.noSetsFoundText")} />}
          {q.status === "ok" && filtered.length > 0 && (
            <>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {filtered.slice(0, limit).map((s) => (
                  <li key={s.id}>
                    <SetTile inStock={stockBySet?.get(s.id)} set={s} owned={ownedBySet?.get(s.id)} />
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

