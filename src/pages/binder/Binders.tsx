import { useEffect, useMemo, useState } from "react";
import { LuBookOpen, LuPlus, LuLibrary, LuLoaderCircle, LuX, LuSearch, LuChevronRight, LuChevronLeft } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { Link, navigate } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { GRIDS, createBinder, fetchMyBinders, fetchPokemonCards, findPokemon, type Binder } from "../../data/binders";
import { AS_LANGS, fetchSetCards, fetchSets, localName, TCG_GAMES, type TcgGame } from "../../data/catalog";
import { CardImage } from "../../components/ui/CardImage";
import { GAME_STYLE, langLabel } from "../../components/db/games";
import { PageHero } from "../../components/layout/PageHero";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";

const field = "h-11 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";

type Start = Binder["kind"];

/** New binder in two steps: 1. what kind (empty / master set / one Pokémon), 2. set or Pokémon, grid size, name – with a live preview of the first page. */
function NewBinder({ onDone, onClose }: { onDone: (id: string) => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [step, setStep] = useState(1);
  const [kind, setKind] = useState<Start>("custom");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [grid, setGrid] = useState<readonly [number, number]>([3, 3]);
  const [game, setGame] = useState<TcgGame>("pokemon");
  const [region, setRegion] = useState<"eu" | "as">("eu");
  const [asLang, setAsLang] = useState("ja");
  const [setSearch, setSetSearch] = useState("");
  const [setId, setSetId] = useState<number | null>(null);
  const [poke, setPoke] = useState("");
  const [hits, setHits] = useState<Awaited<ReturnType<typeof findPokemon>> | null>(null);
  const [dex, setDex] = useState<{ dex: number; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const r = game === "pokemon" ? region : "global";
  const dataLang = r === "as" ? asLang : "en";
  const sets = useQuery(`binder-sets-${game}-${r}-${dataLang}`, (db) => fetchSets(db, game, r, dataLang));
  const setList = (sets.status === "ok" ? sets.data : []).filter((s) => s.cards_available > 0 && (!setSearch.trim() || [localName(s, lang), s.name, s.code ?? "", s.external_id].some((v) => v.toLowerCase().includes(setSearch.trim().toLowerCase()))));
  const chosenSet = sets.status === "ok" ? sets.data.find((s) => s.id === setId) ?? null : null;
  useEffect(() => {
    if (!supabase || poke.trim().length < 2) return setHits(null);
    const h = window.setTimeout(() => findPokemon(supabase!, poke).then(setHits).catch(() => setHits([])), 300);
    return () => window.clearTimeout(h);
  }, [poke]);
  // Preview of the first page (real cards of the chosen set / Pokémon).
  const preview = useQuery(`binder-prev-${kind}-${setId}-${dex?.dex}-${region}-${dataLang}`, async (db) => {
    if (kind === "set" && setId) return (await fetchSetCards(db, setId)).slice(0, 36);
    if (kind === "pokemon" && dex) return (await fetchPokemonCards(db, dex.dex, region, dataLang)).slice(0, 36);
    return [];
  });
  const prevCards = preview.status === "ok" ? preview.data : [];
  const suggested = kind === "set" && chosenSet ? localName(chosenSet, lang) : kind === "pokemon" && dex ? t("binder.pokemonBinderName", { name: dex.name }) : "";
  const per = grid[0] * grid[1];
  const ready = kind === "custom" || (kind === "set" && setId) || (kind === "pokemon" && dex);

  const submit = async () => {
    const finalName = (name.trim() || suggested || t("binder.namePh")).slice(0, 60);
    if (!supabase || !ready) return;
    setBusy(true);
    setErr("");
    try {
      const id = await createBinder(supabase, {
        name: finalName, kind, set_id: kind === "set" ? setId : null, slots: per, cols: grid[0], category: category.trim() || null,
        dex_id: kind === "pokemon" ? dex?.dex ?? null : null, region: kind === "custom" ? null : r === "global" ? null : r, lang: kind === "pokemon" ? dataLang : null,
      });
      onDone(id);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
      setBusy(false);
    }
  };

  const kinds: { k: Start; tag: string }[] = [{ k: "custom", tag: t("binder.tagBlank") }, { k: "set", tag: t("binder.tagSet") }, { k: "pokemon", tag: t("binder.tagPokemon") }];

  return (
    <div role="dialog" aria-modal="true" aria-label={t("binder.new")} className="fixed inset-0 z-[70] grid place-items-center bg-[#0b0a16]/70 p-2 text-ink backdrop-blur-[2px] sm:p-4" onClick={onClose}>
      <div className="anim-pop flex max-h-[94dvh] w-full max-w-[980px] flex-col overflow-hidden rounded-[16px] bg-surface shadow-pop" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="flex items-center gap-3 text-[17px] font-extrabold">
            {t("binder.new")}
            <span className="flex items-center gap-2 text-[12.5px] font-semibold text-muted">
              <span className={cn("grid size-5 place-items-center rounded-full text-[11px] text-white", step === 1 ? "bg-brand" : "bg-ok")}>1</span> {t("binder.stepStart")}
              <span className="h-px w-5 bg-line" />
              <span className={cn("grid size-5 place-items-center rounded-full text-[11px]", step === 2 ? "bg-brand text-white" : "bg-sunken text-muted")}>2</span> {t("binder.stepConfigure")}
            </span>
          </h2>
          <button onClick={onClose} aria-label={t("header.close")} className="grid size-9 place-items-center rounded-full hover:bg-sunken"><LuX className="size-5" /></button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {step === 1 ? (
            <div className="space-y-4">
              <p className="text-[13px] font-bold">{t("binder.startWith")}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {kinds.map(({ k, tag }) => (
                  <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k} className={cn("relative rounded-[12px] border-2 p-4 text-left transition", kind === k ? "border-brand bg-tint/40" : "border-line hover:border-brand/40")}>
                    <span className="text-[11px] font-bold uppercase tracking-wide text-faint">{tag}</span>
                    <span className="mt-1 block text-[15px] font-extrabold">{t(`binder.kind_${k}`)}</span>
                    <span className="mt-1 block text-[13px] leading-snug text-muted">{t(`binder.kind_${k}Text`)}</span>
                    <span className={cn("absolute right-3 top-3 size-4 rounded-full border-2", kind === k ? "border-brand bg-brand shadow-[inset_0_0_0_2px_white]" : "border-line")} />
                  </button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-[13px] font-semibold">
                  {t("binder.name")} <span className="font-normal text-faint">{kind !== "custom" ? t("binder.nameAuto") : ""}</span>
                  <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("binder.namePh")} className={cn(field, "mt-1")} />
                </label>
                <label className="block text-[13px] font-semibold">
                  {t("binder.category")}
                  <input maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} placeholder={t("binder.categoryPh")} className={cn(field, "mt-1")} />
                </label>
              </div>
            </div>
          ) : (
            <div className="grid gap-6 md:grid-cols-[1fr_300px]">
              <div className="min-w-0 space-y-4">
                {kind !== "custom" && (
                  <>
                    {kind === "set" && (
                      <label className="block text-[13px] font-semibold">
                        {t("binder.game")}
                        <select value={game} onChange={(e) => { setGame(e.target.value as TcgGame); setSetId(null); }} className={cn(field, "mt-1")}>
                          {TCG_GAMES.map((g) => <option key={g} value={g}>{t(`games.${g}`)}</option>)}
                        </select>
                      </label>
                    )}
                    {game === "pokemon" && (
                      <div>
                        <p className="text-[13px] font-semibold">{t("binder.cardLanguage")}</p>
                        <div className="mt-1 grid grid-cols-2 gap-1 rounded-[10px] bg-sunken p-1 text-[13.5px] font-semibold">
                          {(["eu", "as"] as const).map((x) => (
                            <button key={x} onClick={() => { setRegion(x); setSetId(null); setDex(null); }} aria-pressed={region === x} className={cn("rounded-[8px] py-2", region === x ? "bg-surface text-brand shadow-tile" : "text-muted")}>{x === "eu" ? t("db.regionEuShort") : t("db.regionAsShort")}</button>
                          ))}
                        </div>
                        {region === "as" && (
                          <select value={asLang} onChange={(e) => { setAsLang(e.target.value); setSetId(null); }} aria-label={t("db.language")} className={cn(field, "mt-2")}>
                            {AS_LANGS.map((l) => <option key={l} value={l}>{langLabel(l, lang)}</option>)}
                          </select>
                        )}
                      </div>
                    )}
                  </>
                )}

                {kind === "set" && (
                  <div>
                    <p className="text-[13px] font-semibold">{t("binder.whichSet")}</p>
                    {chosenSet ? (
                      <div className="mt-1 flex items-center gap-3 rounded-[10px] border-2 border-brand/50 bg-tint/30 p-3">
                        {chosenSet.logo_url && <img src={chosenSet.logo_url} alt="" className="h-9 w-20 object-contain" />}
                        <span className="min-w-0 flex-1"><b className="block truncate text-[14px]">{localName(chosenSet, lang)}</b><span className="text-[12px] text-muted">{chosenSet.release_date?.slice(0, 4)} · {t("binder.cardsN", { n: chosenSet.cards_available })}</span></span>
                        <button onClick={() => setSetId(null)} className="text-[13px] font-semibold text-brand hover:underline">{t("binder.change")}</button>
                      </div>
                    ) : (
                      <>
                        <label className="relative mt-1 block">
                          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                          <input autoFocus value={setSearch} onChange={(e) => setSetSearch(e.target.value)} placeholder={t("binder.searchSets")} className={cn(field, "pl-9")} />
                        </label>
                        <ul className="mt-2 max-h-[300px] divide-y divide-line overflow-y-auto rounded-[10px] border border-line">
                          {sets.status === "loading" && <li className="p-4"><div className="h-6 animate-pulse rounded bg-sunken" /></li>}
                          {setList.slice(0, 200).map((s) => (
                            <li key={s.id}>
                              <button onClick={() => setSetId(s.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-sunken">
                                <span className="grid h-8 w-14 shrink-0 place-items-center">{s.logo_url ? <img src={s.logo_url} alt="" loading="lazy" className="max-h-8 max-w-14 object-contain" /> : <span className="text-[11px] font-bold text-muted">{s.code ?? s.external_id}</span>}</span>
                                <span className="min-w-0 flex-1"><b className="block truncate text-[13.5px]">{localName(s, lang)}</b><span className="text-[12px] text-muted">{s.release_date?.slice(0, 4)} · {t("binder.cardsN", { n: s.cards_available })}</span></span>
                                <LuChevronRight className="size-4 text-faint" />
                              </button>
                            </li>
                          ))}
                          {sets.status === "ok" && !setList.length && <li className="p-4 text-[13px] text-muted">{t("binder.noHits")}</li>}
                        </ul>
                      </>
                    )}
                  </div>
                )}

                {kind === "pokemon" && (
                  <div>
                    <p className="text-[13px] font-semibold">{t("binder.whichPokemon")}</p>
                    {dex ? (
                      <div className="mt-1 flex items-center justify-between gap-3 rounded-[10px] border-2 border-brand/50 bg-tint/30 p-3">
                        <b className="text-[14px]">{dex.name} <span className="font-normal text-muted">#{dex.dex}</span></b>
                        <button onClick={() => setDex(null)} className="text-[13px] font-semibold text-brand hover:underline">{t("binder.change")}</button>
                      </div>
                    ) : (
                      <>
                        <label className="relative mt-1 block">
                          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                          <input autoFocus value={poke} onChange={(e) => setPoke(e.target.value)} placeholder={t("binder.pokemonPh")} className={cn(field, "pl-9")} />
                        </label>
                        {hits && (
                          <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                            {hits.map((h) => (
                              <li key={h.dex}>
                                <button onClick={() => setDex({ dex: h.dex, name: localName(h, lang) })} className="w-full rounded-[10px] border border-line p-1.5 text-left hover:border-brand">
                                  <CardImage src={h.image} alt="" fit="cover" className="aspect-[63/88] rounded-[5px]" />
                                  <span className="mt-1 block truncate text-[12.5px] font-bold">{localName(h, lang)}</span>
                                  <span className="text-[11px] text-muted">#{h.dex}</span>
                                </button>
                              </li>
                            ))}
                            {!hits.length && <li className="col-span-full text-[13px] text-muted">{t("binder.noHits")}</li>}
                          </ul>
                        )}
                      </>
                    )}
                  </div>
                )}

                <div>
                  <p className="text-[13px] font-semibold">{t("binder.gridSize")}</p>
                  <div className="mt-1 grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                    {GRIDS.map((g) => (
                      <button key={g.join("x")} onClick={() => setGrid(g)} aria-pressed={grid === g || (grid[0] === g[0] && grid[1] === g[1])} className={cn("h-10 rounded-[8px] border text-[13.5px] font-semibold", grid[0] === g[0] && grid[1] === g[1] ? "border-brand bg-tint text-tint-ink" : "border-line hover:bg-sunken")}>{g[0]} × {g[1]}</button>
                    ))}
                  </div>
                </div>
              </div>

              <aside className="space-y-3">
                <label className="block text-[13px] font-semibold">
                  {t("binder.name")}
                  <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={suggested || t("binder.namePh")} className={cn(field, "mt-1")} />
                </label>
                <div className="rounded-[12px] bg-[#17152a] p-3">
                  <p className="text-[12px] font-bold text-white/70">{t("binder.firstPage")}</p>
                  <div className="mt-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${grid[0]}, minmax(0, 1fr))` }}>
                    {Array.from({ length: per }, (_, i) => {
                      const c = prevCards[i];
                      return c ? <CardImage key={i} src={c.image_small} alt="" label={`#${c.number ?? ""}`} fit="cover" className="aspect-[63/88] rounded-[3px]" /> : <span key={i} className="block aspect-[63/88] rounded-[3px] bg-white/[0.06]" />;
                    })}
                  </div>
                  <p className="mt-2 text-[11.5px] text-white/50">
                    {kind === "custom" ? t("binder.previewBlank") : prevCards.length ? t("binder.pageOf", { a: 1, n: Math.max(1, Math.ceil((kind === "set" ? chosenSet?.cards_available ?? 0 : prevCards.length) / per)) }) : t("binder.previewPick")}
                  </p>
                </div>
              </aside>
            </div>
          )}
          {err && <p className="mt-3 text-[13px] text-sale">{t("db.saveError")}</p>}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          {step === 2 ? <button onClick={() => setStep(1)} className={button({ variant: "ghost", size: "sm" })}><LuChevronLeft className="size-4" /> {t("binder.back")}</button> : <span className="hidden text-[12.5px] text-muted sm:block">{t("binder.changeLater")}</span>}
          <span className="flex gap-2">
            <button onClick={onClose} className={button({ variant: "outline", size: "sm" })}>{t("binder.cancel")}</button>
            {step === 1 ? (
              <button onClick={() => setStep(2)} className={button({ size: "sm" })}>{t("binder.continue")} <LuChevronRight className="size-4" /></button>
            ) : (
              <button disabled={busy || !ready} onClick={submit} className={button({ size: "sm" })}>
                {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuPlus className="size-4" />} {t("binder.create")}
              </button>
            )}
          </span>
        </footer>
      </div>
    </div>
  );
}

function BinderCover({ b }: { b: Binder }) {
  const { t, lang } = useI18n();
  const count = b.kind === "set" ? b.set?.cards_available ?? 0 : b.binder_cards?.[0]?.count ?? 0;
  const style = b.set ? GAME_STYLE[b.set.game] : null;
  return (
    <Link
      to={`/binder/${b.id}`}
      className="group relative flex aspect-[4/5] flex-col justify-between overflow-hidden rounded-[14px] border border-black/10 p-5 text-white shadow-tile transition hover:-translate-y-0.5 hover:shadow-pop"
      style={{ background: style?.bg ?? "linear-gradient(150deg,#4b2bb8 0%,#2a1670 55%,#140a3a 100%)" }}
    >
      {/* spine + stitching */}
      <span className="absolute inset-y-0 left-0 w-5 bg-black/25" aria-hidden="true" />
      <span className="absolute inset-3 left-8 rounded-[10px] border border-dashed border-white/25" aria-hidden="true" />
      <span className="relative pl-4">
        {b.category && <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide">{b.category}</span>}
      </span>
      <span className="relative pl-4">
        <span className="block text-[20px] font-extrabold leading-tight drop-shadow">{b.name}</span>
        <span className="mt-1 block text-[12.5px] text-white/80">
          {b.kind === "set" && b.set ? localName(b.set, lang) : t(`binder.kind_${b.kind}`)} · {b.kind === "pokemon" ? `#${b.dex_id}` : t("binder.cardsN", { n: count })} · {b.cols}×{Math.round(b.slots / (b.cols || 3))}
        </span>
      </span>
    </Link>
  );
}

export function Binders() {
  const { t } = useI18n();
  const { user, ready } = useAuth();
  const q = useQuery(`binders-${user?.id ?? "anon"}`, (db) => (user ? fetchMyBinders(db) : Promise.resolve([])), { cache: false });
  const [showNew, setShowNew] = useState(false);
  const binders = q.status === "ok" ? q.data : [];
  const groups = useMemo(() => {
    const m = new Map<string, Binder[]>();
    for (const b of binders) m.set(b.category ?? "", [...(m.get(b.category ?? "") ?? []), b]);
    return [...m].sort((a, b) => (a[0] === "" ? 1 : b[0] === "" ? -1 : a[0].localeCompare(b[0])));
  }, [binders]);

  return (
    <>
      <PageHero compact crumbs={[{ label: t("db.nav"), to: "/karten" }, { label: t("binder.title") }]} titleA="" titleB={t("binder.title")} text={t("binder.intro")} />
      <div className="container-x py-8">
        {!ready ? (
          <div className="h-40 animate-pulse rounded-tile bg-sunken" />
        ) : !user ? (
          <StateNotice kind="empty" title={t("binder.loginTitle")} text={t("binder.loginText")} action={<ButtonLink to="/konto">{t("db.login")}</ButtonLink>} />
        ) : q.status === "error" ? (
          <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />
        ) : q.status === "offline" ? (
          <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />
        ) : (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-[15px] font-bold"><LuLibrary className="size-5 text-brand" /> {t("binder.countN", { n: binders.length })}</p>
              <div className="flex gap-2">
                <ButtonLink to="/wunschliste" variant="outline" size="sm">{t("nav.wishlist")}</ButtonLink>
                <button onClick={() => setShowNew(true)} className={button({ size: "sm" })}><LuPlus className="size-4" /> {t("binder.new")}</button>
              </div>
            </div>
            {q.status === "ok" && !binders.length && !showNew && (
              <StateNotice kind="empty" title={t("binder.noneYet")} text={t("binder.noneYetText")} action={<button onClick={() => setShowNew(true)} className={button({ size: "md" })}><LuPlus className="size-4" /> {t("binder.createFirstBtn")}</button>} />
            )}
            {showNew && <NewBinder onDone={(id) => navigate(`/binder/${id}`)} onClose={() => setShowNew(false)} />}
            {q.status === "loading" && <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{[0, 1, 2].map((i) => <div key={i} className="aspect-[4/5] animate-pulse rounded-[14px] bg-sunken" />)}</div>}
            {groups.map(([cat, list]) => (
              <section key={cat || "-"}>
                <h2 className="mb-3 flex items-center gap-2 text-[16px] font-extrabold"><LuBookOpen className="size-4 text-faint" /> {cat || t("binder.noCategory")}</h2>
                <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                  {list.map((b) => <li key={b.id}><BinderCover b={b} /></li>)}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
