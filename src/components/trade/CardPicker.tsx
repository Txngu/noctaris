import { useEffect, useId, useRef, useState } from "react";
import { LuSearch, LuPlus, LuX, LuLoaderCircle, LuPencilLine } from "react-icons/lu";
import { supabase } from "../../lib/supabase";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";
import { button } from "../ui/Button";
import { CardImage } from "../ui/CardImage";
import { langCode } from "../db/games";
import { searchTradeCards, searchTradeSets, type CardHit, type SetHit, type TradeGame } from "../../data/trade";

/**
 * Find any card of the catalogue – also cards Noctaris does not have in stock (owner spec §7).
 * Search by name (any language for Pokémon), expansion name or code, and collector number.
 */
export function CardPicker({ games, onAdd, onManual }: { games: TradeGame[]; onAdd: (c: CardHit, game: TradeGame) => void; onManual: (game: TradeGame) => void }) {
  const { t } = useI18n();
  const id = useId();
  const [game, setGame] = useState<TradeGame>(games[0] ?? "pokemon");
  const [q, setQ] = useState("");
  const [setQ_, setSetQ] = useState("");
  const [set, setSet] = useState<SetHit | null>(null);
  const [sets, setSets] = useState<SetHit[]>([]);
  const [num, setNum] = useState("");
  const [page, setPage] = useState(0);
  const [res, setRes] = useState<{ rows: CardHit[]; total: number } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [added, setAdded] = useState<number | null>(null);
  const seq = useRef(0);

  useEffect(() => { if (!games.includes(game) && games[0]) setGame(games[0]); }, [games, game]);

  // Expansion suggestions
  useEffect(() => {
    if (!supabase || set || setQ_.trim().length < 1) { setSets([]); return; }
    const h = window.setTimeout(() => { void searchTradeSets(supabase!, game, setQ_).then(setSets).catch(() => setSets([])); }, 250);
    return () => window.clearTimeout(h);
  }, [setQ_, game, set]);

  // Card results
  useEffect(() => {
    setPage(0);
  }, [q, set, num, game]);
  useEffect(() => {
    if (!supabase) return;
    if (q.trim().length < 2 && !set) { setRes(null); setState("idle"); return; }
    const my = ++seq.current;
    setState("loading");
    const h = window.setTimeout(() => {
      void searchTradeCards(supabase!, { game, q, set_id: set?.id ?? null, number: num, page })
        .then((r) => {
          if (my !== seq.current) return;
          setRes((old) => (page > 0 && old ? { rows: [...old.rows, ...r.rows], total: r.total } : r));
          setState("idle");
        })
        .catch(() => { if (my === seq.current) setState("error"); });
    }, page > 0 ? 0 : 300);
    return () => window.clearTimeout(h);
  }, [q, set, num, game, page]);

  const add = (c: CardHit) => {
    onAdd(c, game);
    setAdded(c.id);
    window.setTimeout(() => setAdded((x) => (x === c.id ? null : x)), 1400);
  };

  return (
    <div>
      <div role="tablist" aria-label={t("trade.game")} className="flex flex-wrap gap-1.5">
        {games.map((g) => (
          <button key={g} role="tab" type="button" aria-selected={g === game} onClick={() => { setGame(g); setSet(null); setSetQ(""); }}
            className={cn("h-9 rounded-full border px-3.5 text-[13.5px] font-semibold transition", g === game ? "border-brand bg-brand text-on-brand" : "border-line bg-surface text-ink hover:border-brand/40")}>
            {t(`games.${g}`)}
          </button>
        ))}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-[1.6fr_1.2fr_0.7fr]">
        <label className="relative block">
          <span className="sr-only">{t("trade.searchName")}</span>
          <LuSearch aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("trade.searchName")} autoComplete="off" enterKeyHint="search"
            className="h-11 w-full rounded-[10px] border border-line bg-surface pl-9 pr-3 text-[15px] outline-none focus:border-brand focus-visible:ring-2 focus-visible:ring-brand/30" />
        </label>
        <div className="relative">
          <label htmlFor={`${id}-set`} className="sr-only">{t("trade.searchSet")}</label>
          {set ? (
            <div className="flex h-11 items-center gap-2 rounded-[10px] border border-brand/50 bg-tint/40 px-3 text-[14px]">
              <span className="min-w-0 flex-1 truncate font-semibold">{set.name_noctaris || set.name}{set.code ? ` · ${set.code}` : ""}{set.lang ? ` · ${langCode(set.lang)}` : ""}</span>
              <button type="button" onClick={() => { setSet(null); setSetQ(""); }} aria-label={t("trade.clearSet")} className="grid size-7 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"><LuX className="size-4" /></button>
            </div>
          ) : (
            <input id={`${id}-set`} value={setQ_} onChange={(e) => setSetQ(e.target.value)} placeholder={t("trade.searchSet")} autoComplete="off" role="combobox"
              aria-expanded={sets.length > 0} aria-controls={`${id}-sets`}
              className="h-11 w-full rounded-[10px] border border-line bg-surface px-3 text-[15px] outline-none focus:border-brand focus-visible:ring-2 focus-visible:ring-brand/30" />
          )}
          {!set && sets.length > 0 && (
            <ul id={`${id}-sets`} role="listbox" className="absolute inset-x-0 top-12 z-20 max-h-72 overflow-auto rounded-[10px] border border-line bg-surface p-1 shadow-tile">
              {sets.map((s) => (
                <li key={s.id} role="option" aria-selected={false}>
                  <button type="button" onClick={() => { setSet(s); setSets([]); }} className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[14px] hover:bg-sunken">
                    <span className="min-w-0 flex-1 truncate">{s.name_noctaris || s.name}</span>
                    <span className="shrink-0 text-[12px] text-muted">{[s.code, s.lang ? langCode(s.lang) : null, s.release_date?.slice(0, 4)].filter(Boolean).join(" · ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label className="block">
          <span className="sr-only">{t("trade.searchNumber")}</span>
          <input value={num} onChange={(e) => setNum(e.target.value)} placeholder={t("trade.searchNumber")} autoComplete="off" inputMode="text"
            className="h-11 w-full rounded-[10px] border border-line bg-surface px-3 text-[15px] outline-none focus:border-brand focus-visible:ring-2 focus-visible:ring-brand/30" />
        </label>
      </div>

      <div aria-live="polite" className="mt-3">
        {state === "error" && <p className="text-[14px] text-sale">{t("trade.searchError")}</p>}
        {!res && state !== "loading" && <p className="text-[13.5px] text-muted">{t("trade.searchHint")}</p>}
        {state === "loading" && !res && <p className="flex items-center gap-2 text-[14px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> {t("trade.searching")}</p>}
        {res && res.rows.length === 0 && state !== "loading" && <p className="text-[14px] text-muted">{t("trade.noResults")}</p>}
        {res && res.rows.length > 0 && <p className="sr-only">{t("trade.results", { n: res.total })}</p>}
      </div>

      {res && res.rows.length > 0 && (
        <>
          <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {res.rows.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => add(c)} className="group flex h-full w-full flex-col rounded-[10px] border border-line bg-surface p-1.5 text-left transition hover:border-brand/50 focus-visible:ring-2 focus-visible:ring-brand/40">
                  <CardImage src={c.image_small} alt="" label={`${c.name} · ${c.number ?? ""}`} className="aspect-[63/88] w-full rounded-[6px]" />
                  <span className="mt-1.5 line-clamp-2 text-[12.5px] font-bold leading-tight">{c.name}</span>
                  <span className="mt-0.5 line-clamp-1 text-[11.5px] text-muted">{c.set_name}{c.number ? ` · #${c.number}` : ""}{c.set_lang ? ` · ${langCode(c.set_lang)}` : ""}</span>
                  <span className={cn("mt-1.5 inline-flex h-7 items-center justify-center gap-1 rounded-[7px] text-[12.5px] font-semibold transition",
                    added === c.id ? "bg-ok/15 text-ok" : "bg-tint text-tint-ink group-hover:bg-brand group-hover:text-on-brand")}>
                    {added === c.id ? t("trade.added") : <><LuPlus aria-hidden="true" className="size-3.5" /> {t("trade.add")}</>}
                  </span>
                  <span className="sr-only">{t("trade.addCard", { name: c.name })}</span>
                </button>
              </li>
            ))}
          </ul>
          {res.rows.length < res.total && (
            <div className="mt-3 text-center">
              <button type="button" onClick={() => setPage((p) => p + 1)} disabled={state === "loading"} className={button({ variant: "outline", size: "sm" })}>
                {state === "loading" ? <LuLoaderCircle className="size-4 animate-spin" /> : null}{t("trade.more", { n: res.total - res.rows.length })}
              </button>
            </div>
          )}
        </>
      )}
      <button type="button" onClick={() => onManual(game)} className="mt-3 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-link hover:underline">
        <LuPencilLine aria-hidden="true" className="size-4" /> {t("trade.manual")}
      </button>
    </div>
  );
}
