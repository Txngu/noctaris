import { useEffect, useMemo, useRef, useState } from "react";
import { LuSearch, LuX, LuPlus, LuCheck, LuLoaderCircle } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { addCardsToBinder, browseCards, type CardFilter, type CardResult } from "../../data/binders";
import { AS_LANGS, fetchSets, localName, TCG_GAMES, type TcgGame } from "../../data/catalog";
import { term } from "../../data/terms";
import { langLabel } from "../../components/db/games";
import { useShopStock } from "../../components/db/useShopStock";
import { CardImage } from "../../components/ui/CardImage";
import { button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";

const field = "h-10 w-full rounded-[8px] border border-line bg-surface px-2.5 text-[13.5px] outline-none focus:border-brand/60";

/**
 * "Add cards" window: search + filters on the left, card grid with our price on the right,
 * pick several cards and add them at the end or on the page you are looking at.
 */
export function AddCards({ binderId, existing, pageStart, onAdded, onClose }: { binderId: string; existing: Set<number>; pageStart: number; onAdded: () => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [f, setF] = useState<CardFilter>({ term: "", game: "pokemon", region: "eu", lang: "ja", setId: null, rarity: "", category: "", sort: "number" });
  const [typed, setTyped] = useState("");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<CardResult[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [atPage, setAtPage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Set<number>>(new Set());
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  // Search word: wait until typing pauses.
  useEffect(() => {
    const h = window.setTimeout(() => { setF((x) => ({ ...x, term: typed })); setPage(0); }, 300);
    return () => window.clearTimeout(h);
  }, [typed]);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    setLoading(true);
    setErr(false);
    browseCards(supabase, f, page)
      .then((r) => { if (!live) return; setRows((old) => (page === 0 ? r.rows : [...old, ...r.rows])); setMore(r.more); })
      .catch(() => live && setErr(true))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [f, page]);

  const region = f.game === "pokemon" ? (f.region as "eu" | "as") : "global";
  const sets = useQuery(`add-sets-${f.game}-${region}-${f.lang}`, (db) => fetchSets(db, f.game as TcgGame, region, region === "as" ? f.lang : "en"));
  const setList = sets.status === "ok" ? sets.data.filter((s) => s.cards_available > 0) : [];
  const rarities = useMemo(() => [...new Set(rows.map((r) => r.rarity).filter(Boolean) as string[])].sort(), [rows]);
  const ids = useMemo(() => rows.map((r) => r.id), [rows]);
  const shop = useShopStock(ids);
  const set = (patch: Partial<CardFilter>) => { setF((x) => ({ ...x, ...patch })); setPage(0); };

  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const add = async (list: number[]) => {
    if (!supabase || !list.length) return;
    setBusy(true);
    try {
      await addCardsToBinder(supabase, binderId, list, atPage ? pageStart : null);
      setDone((d) => new Set([...d, ...list]));
      setPicked((p) => p.filter((x) => !list.includes(x)));
      onAdded();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t("binder.addCards")} className="fixed inset-0 z-[70] grid place-items-center bg-[#0b0a16]/70 p-2 text-ink backdrop-blur-[2px] sm:p-4" onClick={onClose}>
      <div className="anim-pop flex h-[94dvh] w-full max-w-[1200px] flex-col overflow-hidden rounded-[16px] bg-surface shadow-pop" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
          <h2 className="text-[17px] font-extrabold">{t("binder.addCards")}</h2>
          <button onClick={onClose} aria-label={t("header.close")} className="grid size-9 place-items-center rounded-full hover:bg-sunken"><LuX className="size-5" /></button>
        </header>
        <div className="grid min-h-0 flex-1 md:grid-cols-[240px_1fr]">
          {/* Filters */}
          <aside className="max-h-[38vh] space-y-3 overflow-y-auto border-b border-line p-4 md:max-h-none md:border-b-0 md:border-r">
            <label className="block text-[12px] font-bold uppercase tracking-wide text-faint">
              {t("binder.game")}
              <select value={f.game} onChange={(e) => set({ game: e.target.value, setId: null, rarity: "", category: "" })} className={cn(field, "mt-1 normal-case tracking-normal text-ink")}>
                {TCG_GAMES.map((g) => <option key={g} value={g}>{t(`games.${g}`)}</option>)}
              </select>
            </label>
            {f.game === "pokemon" && (
              <div className="grid grid-cols-2 gap-1 rounded-[9px] bg-sunken p-1 text-[13px] font-semibold">
                {(["eu", "as"] as const).map((r) => (
                  <button key={r} onClick={() => set({ region: r, setId: null })} aria-pressed={f.region === r} className={cn("rounded-[7px] py-1.5", f.region === r ? "bg-surface text-brand shadow-tile" : "text-muted")}>{r === "eu" ? t("db.regionEuShort") : t("db.regionAsShort")}</button>
                ))}
              </div>
            )}
            {f.game === "pokemon" && f.region === "as" && (
              <select value={f.lang} onChange={(e) => set({ lang: e.target.value, setId: null })} aria-label={t("db.language")} className={field}>
                {AS_LANGS.map((l) => <option key={l} value={l}>{langLabel(l, lang)}</option>)}
              </select>
            )}
            <label className="block text-[12px] font-bold uppercase tracking-wide text-faint">
              {t("binder.set")}
              <select value={f.setId ?? ""} onChange={(e) => set({ setId: e.target.value ? Number(e.target.value) : null })} className={cn(field, "mt-1 normal-case tracking-normal text-ink")}>
                <option value="">{t("db.allSets")}</option>
                {setList.map((s) => <option key={s.id} value={s.id}>{localName(s, lang)}{s.code ? ` (${s.code})` : ""}</option>)}
              </select>
            </label>
            <label className="block text-[12px] font-bold uppercase tracking-wide text-faint">
              {t("db.rarity")}
              <select value={f.rarity} onChange={(e) => set({ rarity: e.target.value })} className={cn(field, "mt-1 normal-case tracking-normal text-ink")}>
                <option value="">{t("db.allRarities")}</option>
                {(f.rarity && !rarities.includes(f.rarity) ? [f.rarity, ...rarities] : rarities).map((r) => <option key={r} value={r}>{term("rarity", r, lang, f.game)}</option>)}
              </select>
            </label>
            {f.game === "pokemon" && (
              <label className="block text-[12px] font-bold uppercase tracking-wide text-faint">
                {t("binder.cardKind")}
                <select value={f.category} onChange={(e) => set({ category: e.target.value })} className={cn(field, "mt-1 normal-case tracking-normal text-ink")}>
                  <option value="">{t("binder.allKinds")}</option>
                  {["Pokemon", "Trainer", "Energy"].map((c) => <option key={c} value={c}>{term("category", c, lang, "pokemon")}</option>)}
                </select>
              </label>
            )}
            <label className="block text-[12px] font-bold uppercase tracking-wide text-faint">
              {t("binder.sortBy")}
              <select value={f.sort} onChange={(e) => set({ sort: e.target.value as CardFilter["sort"] })} className={cn(field, "mt-1 normal-case tracking-normal text-ink")}>
                <option value="number">{t("binder.sortNumber")}</option>
                <option value="name">{t("binder.sortName")}</option>
              </select>
            </label>
            <button onClick={() => { setTyped(""); set({ term: "", setId: null, rarity: "", category: "" }); }} className="text-[12.5px] font-semibold text-brand hover:underline">{t("binder.resetFilters")}</button>
          </aside>

          {/* Results */}
          <div className="flex min-h-0 flex-col">
            <div className="border-b border-line p-3 sm:px-4">
              <label className="relative block">
                <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                <input ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t("binder.searchPh2")} aria-label={t("binder.searchPh2")} className="h-11 w-full rounded-[9px] border border-line bg-sunken/50 pl-9 pr-3 text-[14px] outline-none focus:border-brand/60 focus:bg-surface" />
              </label>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
              {err ? (
                <p className="py-10 text-center text-[14px] text-sale">{t("state.error")}</p>
              ) : !rows.length && !loading ? (
                <p className="py-10 text-center text-[14px] text-muted">{t("binder.noHits")}</p>
              ) : (
                <ul className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {rows.map((c) => {
                    const has = existing.has(c.id) || done.has(c.id);
                    const sel = picked.includes(c.id);
                    const offer = shop.stock.get(c.id);
                    return (
                      <li key={c.id} className={cn("flex flex-col rounded-[10px] border p-2 transition", sel ? "border-brand bg-tint/40 ring-2 ring-brand/25" : "border-line")}>
                        <button onClick={() => !has && toggle(c.id)} disabled={has} aria-pressed={sel} aria-label={`${localName(c, lang)} #${c.number}`} className="relative block overflow-hidden rounded-[5px]">
                          <CardImage src={c.image_small ?? c.image_large} alt="" label={`${localName(c, lang)} · #${c.number ?? "—"}`} fit="cover" className={cn("aspect-[63/88]", has && "opacity-50")} />
                          {sel && <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-brand text-white shadow"><LuCheck className="size-4" /></span>}
                        </button>
                        <span className="mt-2 flex items-start justify-between gap-1.5">
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-bold">{localName(c, lang)}</span>
                            <span className="block truncate text-[11.5px] text-muted">#{c.number} · {localName(c.set, lang)}</span>
                          </span>
                          {offer && <span className="shrink-0 text-[12.5px] font-extrabold text-ok">{formatPrice(offer.minCents, lang)}</span>}
                        </span>
                        <button
                          disabled={has || busy}
                          onClick={() => add([c.id])}
                          className={cn(button({ size: "sm" }), "mt-2 w-full", has && "bg-sunken text-muted")}
                        >
                          {has ? <><LuCheck className="size-4" /> {t("binder.inBinder")}</> : <><LuPlus className="size-4" /> {t("binder.add")}</>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {loading && <p className="flex justify-center py-6"><LuLoaderCircle className="size-6 animate-spin text-brand" /></p>}
              {more && !loading && <div className="flex justify-center pt-4"><button onClick={() => setPage((p) => p + 1)} className={button({ variant: "outline", size: "sm" })}>{t("binder.loadMore")}</button></div>}
            </div>
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
              <label className="flex items-center gap-2 text-[13px] font-semibold">
                <input type="checkbox" checked={atPage} onChange={(e) => setAtPage(e.target.checked)} className="size-4 accent-[#6d3bf5]" />
                {t("binder.addToCurrentPage")}
              </label>
              <span className="flex items-center gap-2">
                {picked.length > 0 && <button onClick={() => setPicked([])} className={button({ variant: "ghost", size: "sm" })}>{t("binder.clearPicked")}</button>}
                <button disabled={!picked.length || busy} onClick={() => add(picked)} className={button({ size: "sm" })}>
                  {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuPlus className="size-4" />} {t("binder.addN", { n: picked.length })}
                </button>
              </span>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}
