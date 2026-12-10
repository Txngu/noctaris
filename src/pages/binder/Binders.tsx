// "My binders": overview of every binder (collected / missing / capacity) and the Create binder window.
// Master Set and Pokémon binders are only filled after the customer has reviewed the selection.
import { useCallback, useEffect, useMemo, useState } from "react";
import { LuPlus, LuLoaderCircle, LuSearch, LuTrash2, LuLock, LuLayers, LuSparkles, LuSquareDashed, LuArrowLeft, LuCheck, LuLayoutGrid, LuList } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { Link, navigate } from "../../lib/router";
import { cn } from "../../lib/cn";
import { findPokemon } from "../../data/binders";
import {
  colorCss, maxCapacity, newUid, DEFAULT_OPTS, VARIANTS, createBinder3, deleteBinder3, fetchLimits, fetchMyBinders3, fetchPokemonCards3, fetchSetCards3, fetchSets3, saveBinder, saveErrorKey, variantsOf,
  type BinderSummary, type CardInfo, type Draft, type Limits, type SetRow3, type Variant,
} from "../../data/binder3";
import * as Ops from "../../data/binderOps";
import { CardImage } from "../../components/ui/CardImage";
import { PageHero } from "../../components/layout/PageHero";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { Confirm, Dialog, useRelTime } from "./ui";
import { displaySetName } from "../../lib/displayName";

const field = "h-10 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";

export function Binders() {
  const { t } = useI18n();
  const { user, ready } = useAuth();
  const [list, setList] = useState<BinderSummary[] | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [err, setErr] = useState(false);
  const [creating, setCreating] = useState(false);
  const [del, setDel] = useState<BinderSummary | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"updated" | "name" | "created" | "progress">(() => (localStorage.getItem("noc-binders-sort") as "updated") || "updated");
  const [view, setView] = useState<"grid" | "list">(() => (localStorage.getItem("noc-binders-view") === "list" ? "list" : "grid"));
  useEffect(() => { try { localStorage.setItem("noc-binders-sort", sort); localStorage.setItem("noc-binders-view", view); } catch { /* ignore */ } }, [sort, view]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const pct = (b: BinderSummary) => (b.occupied ? (b.occupied - b.missing) / b.occupied : 0);
    return (list ?? []).filter((b) => !s || b.name.toLowerCase().includes(s) || (b.description ?? "").toLowerCase().includes(s)).sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : sort === "created" ? b.created_at.localeCompare(a.created_at) : sort === "progress" ? pct(b) - pct(a) : b.updated_at.localeCompare(a.updated_at));
  }, [list, q, sort]);
  const load = useCallback(() => {
    if (!supabase || !user) return;
    setErr(false);
    Promise.all([fetchMyBinders3(supabase), fetchLimits(supabase)]).then(([b, l]) => { setList(b); setLimits(l); }).catch(() => setErr(true));
  }, [user]);
  useEffect(load, [load]);

  const crumbs = [{ label: t("header.account"), to: "/konto" }, { label: t("bnd.myBinders") }];
  if (!ready) return null;
  if (!user) return (<><PageHero crumbs={crumbs} titleA={t("bnd.titleA")} titleB={t("bnd.titleB")} /><div className="container-x py-12"><StateNotice kind="empty" title={t("bnd.loginTitle")} text={t("bnd.loginText")} action={<ButtonLink to="/konto">{t("bnd.login")}</ButtonLink>} /></div></>);
  const atLimit = !!list && !!limits && list.length >= limits.binder_max;
  return (
    <>
      <PageHero crumbs={crumbs} titleA={t("bnd.titleA")} titleB={t("bnd.titleB")} text={t("bnd.listIntro")} />
      <div className="container-x py-8">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          {list && limits && <p className="text-[14px] text-muted"><b className="text-ink">{list.length}</b> / {limits.binder_max} {t("bnd.bindersWord")} · {t("bnd.limitNote", { cards: maxCapacity(limits, 36).toLocaleString(), pages: limits.binder_max_pages })}</p>}
          <button disabled={!list || atLimit} onClick={() => setCreating(true)} className={cn(button(), "ml-auto")}><LuPlus className="size-4" />{t("bnd.create")}</button>
        </div>
        {atLimit && <p className="mb-4 rounded-[10px] bg-sunken px-4 py-3 text-[13.5px] text-muted">{t("bnd.atLimit", { n: limits!.binder_max })}</p>}
        {err && <StateNotice kind="error" title={t("bnd.loadError")} action={<button onClick={load} className={button()}>{t("bnd.retry")}</button>} />}
        {!list && !err && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-[300px] animate-pulse rounded-tile bg-sunken" />)}</div>}
        {list && !list.length && <StateNotice kind="empty" title={t("bnd.noneYet")} text={t("bnd.noneYetText")} action={<button onClick={() => setCreating(true)} className={button()}><LuPlus className="size-4" />{t("bnd.create")}</button>} />}
        {list && list.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <label className="relative min-w-[200px] flex-1 sm:max-w-[320px]">
              <span className="sr-only">{t("bnd.searchBinders")}</span>
              <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("bnd.searchBinders")} className={cn(field, "pl-9")} />
            </label>
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label={t("bnd.sortBy")} className="ml-auto h-10 rounded-[8px] border border-line bg-surface px-2.5 text-[14px]">
              {(["updated", "name", "created", "progress"] as const).map((k) => <option key={k} value={k}>{t(`bnd.listSort.${k}`)}</option>)}
            </select>
            <div role="radiogroup" aria-label={t("bnd.viewAs")} className="flex rounded-[8px] border border-line bg-surface p-0.5">
              {(["grid", "list"] as const).map((v) => (
                <button key={v} role="radio" aria-checked={view === v} aria-label={t(`bnd.view.${v}`)} onClick={() => setView(v)} className={cn("grid size-9 place-items-center rounded-[6px]", view === v ? "bg-tint text-tint-ink" : "text-muted hover:text-ink")}>
                  {v === "grid" ? <LuLayoutGrid className="size-4" /> : <LuList className="size-4" />}
                </button>
              ))}
            </div>
          </div>
        )}
        {list && list.length > 0 && !shown.length && <p className="py-10 text-center text-muted">{t("bnd.noMatch")}</p>}
        {shown.length > 0 && view === "grid" && <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{shown.map((b) => <BinderTile key={b.id} b={b} onDelete={() => setDel(b)} />)}</ul>}
        {shown.length > 0 && view === "list" && <ul className="divide-y divide-line overflow-hidden rounded-tile border border-line bg-surface">{shown.map((b) => <BinderRow key={b.id} b={b} onDelete={() => setDel(b)} />)}</ul>}
      </div>
      {creating && limits && <CreateBinder limits={limits} onClose={() => setCreating(false)} onDone={(id) => navigate(`/binder/${id}`)} />}
      {del && (
        <Confirm danger title={t("bnd.deleteTitle", { name: del.name })} text={t("bnd.deleteText")} confirm={t("bnd.deleteYes")} onNo={() => setDel(null)}
          onYes={async () => { if (supabase) await deleteBinder3(supabase, del.id).catch(() => undefined); setDel(null); load(); }} />
      )}
    </>
  );
}

/** Unsaved work for this binder is kept in this browser (see useBinderEditor). */
const hasUnsaved = (id: string) => { try { return !!localStorage.getItem(`noc-binder-draft-${id}`); } catch { return false; } };

function BinderRow({ b, onDelete }: { b: BinderSummary; onDelete: () => void }) {
  const { t } = useI18n();
  const rel = useRelTime();
  const collected = b.occupied - b.missing;
  const pct = b.occupied ? Math.round((collected / b.occupied) * 100) : 0;
  const r = rel(b.updated_at);
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="relative h-12 w-9 shrink-0 overflow-hidden rounded-r-[4px] rounded-l-[2px] shadow" style={{ background: colorCss(b.color) }}>
        <span className="absolute inset-y-0 left-0 w-[22%] bg-black/30" />
      </span>
      <Link to={`/binder/${b.id}`} className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><b className="truncate text-[14.5px] hover:text-link">{b.name}</b>{hasUnsaved(b.id) && <UnsavedBadge />}</span>
        <span className="block truncate text-[12.5px] text-muted">{b.description || `${b.cols}×${b.slots / b.cols} · ${t("bnd.pagesN", { n: b.pages })}`}</span>
      </Link>
      <span className="hidden w-[180px] sm:block">
        <span className="flex justify-between text-[12px] text-muted"><span>{t("bnd.collectedOf", { a: collected, b: b.occupied })}</span><span>{pct}%</span></span>
        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></span>
      </span>
      <time dateTime={b.updated_at} title={r.exact} className="hidden w-[120px] text-right text-[12px] text-muted md:block">{t("bnd.updated", { when: r.rel })}</time>
      <button onClick={onDelete} aria-label={t("bnd.deleteTitle", { name: b.name })} className="grid size-9 place-items-center rounded-[8px] text-sale hover:bg-sale/10"><LuTrash2 className="size-4" /></button>
    </li>
  );
}

function UnsavedBadge({ onDark }: { onDark?: boolean }) {
  const { t } = useI18n();
  return <span className={cn("flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold", onDark ? "bg-black/55 text-white" : "bg-low/15 text-low")}><span className="size-1.5 rounded-full bg-low" />{t("bnd.unsaved")}</span>;
}

function BinderTile({ b, onDelete }: { b: BinderSummary; onDelete: () => void }) {
  const { t } = useI18n();
  const rel = useRelTime();
  const collected = b.occupied - b.missing;
  const cap = b.pages * b.slots;
  const pct = b.occupied ? Math.round((collected / b.occupied) * 100) : 0;
  const r = rel(b.updated_at);
  return (
    <li className="group flex flex-col overflow-hidden rounded-tile border border-line bg-surface shadow-tile">
      {/* Simple binder "book": coloured cover, spine with rings, the name on the front. */}
      <Link to={`/binder/${b.id}`} aria-label={b.name} className="relative block bg-sunken px-6 pb-4 pt-5">
        <span className="relative mx-auto flex aspect-[4/5] max-h-[220px] w-full max-w-[176px] items-center justify-center overflow-hidden rounded-r-[10px] rounded-l-[4px] text-center shadow-[0_10px_24px_rgb(0_0_0/0.25)] transition-transform duration-300 group-hover:-translate-y-1 group-hover:rotate-[-1deg]"
          style={{ background: colorCss(b.color) }}>
          <span className="absolute inset-y-0 left-0 w-[14%] bg-black/30 shadow-[inset_-2px_0_4px_rgb(0_0_0/0.25)]" />
          <span className="absolute inset-y-[18%] left-[3.5%] flex flex-col justify-between">{[0, 1, 2].map((k) => <span key={k} className="block size-2 rounded-full bg-white/35 ring-1 ring-black/30" />)}</span>
          <span className="absolute inset-[7%] left-[20%] rounded-[6px] border border-white/15" />
          <span className="relative z-10 line-clamp-3 px-[22%] pl-[24%] text-[17px] font-extrabold leading-tight text-white drop-shadow">{b.name}</span>
        </span>
        {hasUnsaved(b.id) && <span className="absolute left-2 top-2"><UnsavedBadge onDark /></span>}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-2">
          <Link to={`/binder/${b.id}`} className="min-w-0 flex-1"><h2 className="truncate text-[16px] font-extrabold hover:text-link">{b.name}</h2></Link>
          <span className="flex items-center gap-1 rounded-full bg-sunken px-2 py-0.5 text-[11px] font-semibold text-muted"><LuLock className="size-3" />{t("bnd.private")}</span>
        </div>
        {b.description && <p className="mt-1 line-clamp-2 text-[13px] text-muted">{b.description}</p>}
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-[12px]">
          <div className="rounded-[8px] bg-sunken py-1.5"><dt className="text-muted">{t("bnd.collected")}</dt><dd className="text-[15px] font-bold text-ok">{collected}</dd></div>
          <div className="rounded-[8px] bg-sunken py-1.5"><dt className="text-muted">{t("bnd.missingLabel")}</dt><dd className="text-[15px] font-bold text-sale">{b.missing}</dd></div>
          <div className="rounded-[8px] bg-sunken py-1.5"><dt className="text-muted">{t("bnd.capacity")}</dt><dd className="text-[15px] font-bold">{cap}</dd></div>
        </dl>
        <p className="mt-3 flex justify-between text-[12px] text-muted"><span>{t("bnd.collectedOf", { a: collected, b: b.occupied })}</span><span>{pct}%</span></p>
        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></span>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
          <span>{b.cols}×{b.slots / b.cols} · {t("bnd.pagesN", { n: b.pages })} · {t("bnd.emptyN", { n: cap - b.occupied })}</span>
          <time dateTime={b.updated_at} title={r.exact} className="ml-auto">{t("bnd.updated", { when: r.rel })}</time>
        </p>
        <div className="mt-3 flex gap-2">
          <ButtonLink to={`/binder/${b.id}`} size="sm" className="flex-1">{t("bnd.open")}</ButtonLink>
          <button onClick={onDelete} aria-label={t("bnd.deleteTitle", { name: b.name })} className={cn(button({ variant: "outline", size: "sm" }), "text-sale")}><LuTrash2 className="size-4" /></button>
        </div>
      </div>
    </li>
  );
}

type Kind = "custom" | "set" | "pokemon";
function CreateBinder({ limits, onClose, onDone }: { limits: Limits; onClose: () => void; onDone: (id: string) => void }) {
  const { t, lang } = useI18n();
  const [step, setStep] = useState<"basics" | "pick" | "review">("basics");
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [kind, setKind] = useState<Kind>("custom");
  const [lng, setLng] = useState<"en" | "ja">("en");
  const [sets, setSets] = useState<SetRow3[] | null>(null);
  const [sq, setSq] = useState("");
  const [set, setSet] = useState<SetRow3 | null>(null);
  const [poke, setPoke] = useState("");
  const [hits, setHits] = useState<Awaited<ReturnType<typeof findPokemon>> | null>(null);
  const [dex, setDex] = useState<{ dex: number; name: string } | null>(null);
  const [cards, setCards] = useState<CardInfo[] | null>(null);
  const [variants, setVariants] = useState<Variant[]>(["normal"]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => { if (kind === "set" && supabase) { setSets(null); fetchSets3(supabase, lng).then(setSets).catch(() => setSets([])); } }, [kind, lng]);
  useEffect(() => {
    if (!supabase || poke.trim().length < 2) return setHits(null);
    const h = window.setTimeout(() => findPokemon(supabase!, poke).then(setHits).catch(() => setHits([])), 300);
    return () => window.clearTimeout(h);
  }, [poke]);
  useEffect(() => {
    if (!supabase) return;
    setCards(null);
    if (kind === "set" && set) fetchSetCards3(supabase, set.id).then(setCards).catch(() => setCards([]));
    if (kind === "pokemon" && dex) fetchPokemonCards3(supabase, dex.dex, lng).then(setCards).catch(() => setCards([]));
  }, [kind, set, dex, lng]);

  const setList = useMemo(() => (sets ?? []).filter((s) => !sq.trim() || [s.name, s.name_noctaris ?? "", s.code ?? ""].some((v) => v.toLowerCase().includes(sq.trim().toLowerCase()))).slice(0, 60), [sets, sq]);
  const plan = useMemo(() => Ops.planSet(cards ?? [], variants), [cards, variants]);
  const counts = useMemo(() => Object.fromEntries(VARIANTS.map((v) => [v, (cards ?? []).filter((c) => variantsOf(c).includes(v)).length])) as Record<Variant, number>, [cards]);
  // 3×3 pages by default; a set too big for 100 such pages gets the smallest larger layout that fits (6×6 holds 3,600).
  const grid = ([[3, 9], [4, 12], [4, 16], [5, 20], [5, 25], [6, 36]] as const).find(([, per]) => Math.ceil(plan.copies.length / per) <= limits.binder_max_pages) ?? [6, 36];
  const [gridCols, gridSlots] = grid;
  const pages = Math.max(1, Math.ceil(plan.copies.length / gridSlots));
  const tooBig = plan.copies.length > maxCapacity(limits, gridSlots) || pages > limits.binder_max_pages;

  const create = async () => {
    if (!supabase || busy) return;
    setBusy(true);
    setErr("");
    try {
      const b = await createBinder3(supabase, { name: name.trim(), description: desc.trim(), kind });
      if (kind !== "custom") {
        const draft: Draft = {
          name: name.trim(), description: desc.trim(), color: "theme", cols: gridCols, slots: gridSlots, pages, options: DEFAULT_OPTS, page_meta: [],
          items: plan.copies.map((c, i) => ({ pos: i, uid: newUid(), card_id: c.card.id, variant: c.variant, lang: lng, missing: false, flipped: false, locked: false })),
        };
        try {
          await saveBinder(supabase, b.id, b.version, crypto.randomUUID(), draft, [{ action: "set_added", detail: { set: kind === "set" ? set?.name_noctaris ?? set?.name : dex?.name, cards: plan.copies.length, placement: "replace" } }]);
        } catch (e) {
          await deleteBinder3(supabase, b.id).catch(() => undefined); // never leave a half-filled binder behind
          throw e;
        }
      }
      onDone(b.id);
    } catch (e) {
      setErr(t(saveErrorKey(String((e as Error).message))));
      setBusy(false);
    }
  };

  const kindBtn = (k: Kind, icon: React.ReactNode) => (
    <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={cn("flex items-start gap-3 rounded-[10px] border p-3 text-left", kind === k ? "border-brand bg-tint/40" : "border-line hover:border-brand/40")}>
      <span className="mt-0.5 text-link [&_svg]:size-5">{icon}</span>
      <span><b className="block text-[14px]">{t(`bnd.kind.${k}`)}</b><span className="text-[12.5px] text-muted">{t(`bnd.kind.${k}Hint`)}</span></span>
    </button>
  );
  const langToggle = (
    <div role="tablist" aria-label={t("bnd.cardLanguage")} className="flex w-fit rounded-[9px] border border-line p-0.5 text-[13px] font-semibold">
      {(["en", "ja"] as const).map((l) => <button key={l} role="tab" aria-selected={lng === l} onClick={() => { setLng(l); setSet(null); }} className={cn("rounded-[7px] px-3 py-1", lng === l ? "bg-brand text-white" : "text-muted")}>{t(`bnd.lang.${l}`)}</button>)}
    </div>
  );

  const footer = step === "basics" ? (
    <>
      <button onClick={onClose} className={button({ variant: "ghost", size: "sm" })}>{t("bnd.cancel")}</button>
      {kind === "custom"
        ? <button disabled={!name.trim() || busy} onClick={create} className={button({ size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCheck className="size-4" />}{t("bnd.createBtn")}</button>
        : <button disabled={!name.trim()} onClick={() => setStep("pick")} className={button({ size: "sm" })}>{t("bnd.next")}</button>}
    </>
  ) : step === "pick" ? (
    <>
      <button onClick={() => setStep("basics")} className={button({ variant: "ghost", size: "sm" })}><LuArrowLeft className="size-4" />{t("bnd.back")}</button>
      <button disabled={!cards || !plan.copies.length} onClick={() => setStep("review")} className={button({ size: "sm" })}>{t("bnd.continueReview", { n: plan.copies.length })}</button>
    </>
  ) : (
    <>
      <button onClick={() => setStep("pick")} className={button({ variant: "ghost", size: "sm" })}><LuArrowLeft className="size-4" />{t("bnd.back")}</button>
      <button disabled={busy || tooBig} onClick={create} className={button({ size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCheck className="size-4" />}{t("bnd.createFill", { n: plan.copies.length })}</button>
    </>
  );

  return (
    <Dialog title={t("bnd.createTitle")} onClose={onClose} wide footer={footer}>
      {step === "basics" && (
        <div className="space-y-4">
          <label className="block text-[13px] font-semibold">{t("bnd.name")} *<input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={cn(field, "mt-1 font-normal")} /></label>
          <label className="block text-[13px] font-semibold">{t("bnd.description")} <span className="font-normal text-muted">({t("bnd.optional")})</span><textarea value={desc} maxLength={300} rows={2} onChange={(e) => setDesc(e.target.value)} className={cn(field, "mt-1 h-auto py-2 font-normal")} /></label>
          <fieldset><legend className="mb-2 text-[13px] font-semibold">{t("bnd.type")}</legend>
            <div className="grid gap-2 sm:grid-cols-3">{kindBtn("custom", <LuSquareDashed />)}{kindBtn("set", <LuLayers />)}{kindBtn("pokemon", <LuSparkles />)}</div>
          </fieldset>
        </div>
      )}
      {step === "pick" && (
        <div className="space-y-4">
          {langToggle}
          {kind === "set" && (
            <div>
              <label className="relative block"><span className="sr-only">{t("bnd.searchSets")}</span>
                <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                <input value={sq} onChange={(e) => setSq(e.target.value)} placeholder={t("bnd.searchSetsPh")} className={cn(field, "pl-9")} />
              </label>
              <ul className="mt-2 max-h-[220px] overflow-y-auto rounded-[10px] border border-line">
                {!sets && <li className="p-3 text-muted">{t("bnd.loading")}</li>}
                {setList.map((s) => (
                  <li key={s.id}><button onClick={() => setSet(s)} aria-pressed={set?.id === s.id} className={cn("flex w-full items-center gap-3 px-3 py-2 text-left text-[13.5px] hover:bg-sunken", set?.id === s.id && "bg-tint/50")}>
                    <span className="grid h-7 w-12 shrink-0 place-items-center">{s.logo_url && <img src={s.logo_url} alt="" className="max-h-7 max-w-12 object-contain" />}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{displaySetName(s)}</span>
                    <span className="shrink-0 text-[12px] text-muted">{s.series} · {s.release_date?.slice(0, 4)}</span>
                  </button></li>
                ))}
              </ul>
            </div>
          )}
          {kind === "pokemon" && (
            <div>
              <input value={poke} onChange={(e) => setPoke(e.target.value)} placeholder={t("bnd.pokemonPh")} aria-label={t("bnd.pokemonPh")} className={field} />
              <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {(hits ?? []).map((h) => (
                  <li key={h.dex}><button onClick={() => setDex({ dex: h.dex, name: h.names?.[lang] ?? h.name })} aria-pressed={dex?.dex === h.dex} className={cn("w-full rounded-[10px] border p-1.5 text-center text-[12.5px] font-semibold", dex?.dex === h.dex ? "border-brand bg-tint/40" : "border-line")}>
                    <CardImage src={h.image} alt="" className="aspect-[63/88] w-full rounded-[5px]" /><span className="mt-1 block truncate">{h.names?.[lang] ?? h.name}</span>
                  </button></li>
                ))}
              </ul>
            </div>
          )}
          {(set || dex) && (
            <div>
              <h3 className="mb-2 text-[13px] font-semibold">{t("bnd.variants")}</h3>
              {!cards ? <p className="text-muted"><LuLoaderCircle className="mr-1 inline size-4 animate-spin" />{t("bnd.loading")}</p> : (
                <div className="flex flex-wrap gap-2">
                  {VARIANTS.filter((v) => counts[v] > 0).map((v) => (
                    <label key={v} className="flex cursor-pointer items-center gap-2 rounded-[9px] border border-line px-3 py-1.5 text-[13.5px]">
                      <input type="checkbox" checked={variants.includes(v)} onChange={(e) => setVariants((cur) => (e.target.checked ? [...cur, v] : cur.filter((x) => x !== v)))} className="size-4 accent-brand" />
                      {t(`bnd.var.${v}`)} <span className="text-muted">({counts[v]})</span>
                    </label>
                  ))}
                </div>
              )}
              {plan.noData > 0 && <p className="mt-1.5 text-[12px] text-low">{t("bnd.variantsNoData", { n: plan.noData })}</p>}
            </div>
          )}
        </div>
      )}
      {step === "review" && (
        <div className="space-y-3">
          <p className="text-[14px]"><b>{name}</b> – {kind === "set" ? displaySetName(set) : dex?.name} ({t(`bnd.lang.${lng}`)})</p>
          <dl className="grid grid-cols-3 gap-2 text-center text-[12.5px]">
            <div className="rounded-[8px] bg-sunken py-2"><dt className="text-muted">{t("bnd.cardsSelected")}</dt><dd className="text-[18px] font-bold">{plan.copies.length}</dd></div>
            <div className="rounded-[8px] bg-sunken py-2"><dt className="text-muted">{t("bnd.pagesWordCap")}</dt><dd className="text-[18px] font-bold">{pages} <span className="text-[12px] font-semibold text-muted">({gridCols}×{gridSlots / gridCols})</span></dd></div>
            <div className="rounded-[8px] bg-sunken py-2"><dt className="text-muted">{t("bnd.variants")}</dt><dd className="text-[13px] font-bold">{variants.map((v) => t(`bnd.var.${v}`)).join(", ")}</dd></div>
          </dl>
          <ul className="grid max-h-[220px] grid-cols-6 gap-1.5 overflow-y-auto sm:grid-cols-9">
            {plan.copies.slice(0, 90).map((c, i) => <li key={i}><CardImage src={c.card.image_small} alt={c.card.name} fit="cover" className="aspect-[63/88] w-full rounded-[3px]" /></li>)}
          </ul>
          {plan.copies.length > 90 && <p className="text-[12px] text-muted">{t("bnd.andMore", { n: plan.copies.length - 90 })}</p>}
          {tooBig && <p className="rounded-[9px] bg-sale/10 p-3 text-[13px] text-sale">{t("bnd.overLimit", { cards: maxCapacity(limits, 36).toLocaleString(), pages: limits.binder_max_pages })}</p>}
          <p className="text-[12.5px] text-muted">{t("bnd.createReviewHint")}</p>
        </div>
      )}
      {err && <p className="mt-3 rounded-[9px] bg-sale/10 p-3 text-[13px] text-sale">{err}</p>}
    </Dialog>
  );
}
