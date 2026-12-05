import { useEffect, useMemo, useRef, useState } from "react";
import {
  LuChevronLeft, LuChevronRight, LuHeart, LuMinus, LuPlus, LuTrash2, LuArrowLeft, LuArrowRight, LuSearch, LuX, LuPencil, LuExternalLink, LuLoaderCircle, LuShoppingBag,
} from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { Link, navigate } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { addToBinder, deleteBinder, fetchBinder, moveInBinder, removeFromBinder, searchCards, updateBinder, type BinderCard, type CardHit } from "../../data/binders";
import { CONDITIONS, localName, type Condition } from "../../data/catalog";
import { term } from "../../data/terms";
import { useMyCards } from "../../components/db/useMyCards";
import { useShopStock } from "../../components/db/useShopStock";
import { langLabel } from "../../components/db/games";
import { FinishBadge, FinishSheen, printingsOf } from "../../components/ui/Finish";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { Placeholder } from "../Placeholder";
import { cn } from "../../lib/cn";

const GRID: Record<number, string> = { 4: "grid-cols-2", 9: "grid-cols-3", 12: "grid-cols-4" };

/** One plastic pocket: always the real card image when there is one. */
function Pocket({ card, owned, wanted, dim, onOpen, onAdd }: { card?: BinderCard; owned: number; wanted: boolean; dim: boolean; onOpen?: () => void; onAdd?: () => void }) {
  const { t, lang } = useI18n();
  const base = "relative aspect-[63/88] rounded-[5px]";
  if (!card) {
    return onAdd ? (
      <button onClick={onAdd} aria-label={t("binder.addCard")} className={cn(base, "grid place-items-center border border-dashed border-[#c9c2e6] text-[#8a82b3] transition hover:border-brand hover:text-brand dark:border-white/15")}>
        <LuPlus className="size-5" />
      </button>
    ) : (
      <span className={cn(base, "block border border-dashed border-[#ddd8f0] dark:border-white/10")} aria-hidden="true" />
    );
  }
  const name = localName(card, lang);
  const printings = printingsOf(card.details);
  return (
    <button
      onClick={onOpen}
      aria-label={`${name} #${card.number ?? ""} – ${owned ? `×${owned}` : t("binder.missing")}`}
      className={cn(base, "group block overflow-hidden bg-[#ebe8f6] shadow-[0_1px_2px_rgba(20,10,60,0.18)] transition hover:-translate-y-0.5 hover:shadow-[0_6px_14px_-6px_rgba(20,10,60,0.45)] focus-visible:ring-[3px] focus-visible:ring-brand dark:bg-white/5")}
    >
      <CardImage src={card.image_small ?? card.image_large} alt="" label={`${name} · #${card.number ?? "—"}`} fit="cover" className={cn("size-full transition", dim && "opacity-35 grayscale")} />
      {!dim && printings.length === 1 && <FinishSheen finish={printings[0]} />}
      <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,transparent_40%,rgba(255,255,255,0.28)_50%,transparent_60%)] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      {owned > 0 && <span className="absolute left-1 top-1 rounded-[4px] bg-brand px-1 py-px text-[10px] font-bold text-white shadow">×{owned}</span>}
      {dim && <span className="absolute inset-x-1 bottom-1 rounded-[4px] bg-[#1b1a2e]/75 px-1 py-px text-center text-[9.5px] font-bold text-white">#{card.number} · {t("binder.missing")}</span>}
      {wanted && <LuHeart className="absolute right-1 top-1 size-3.5 fill-brand text-white drop-shadow" />}
    </button>
  );
}

function AddCards({ binderId, existing, onAdded, onClose }: { binderId: string; existing: Set<number>; onAdded: () => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [term_, setTerm] = useState("");
  const [hits, setHits] = useState<CardHit[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [added, setAdded] = useState<Set<number>>(new Set());
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (!supabase || term_.trim().length < 2) return setHits(null);
    const h = window.setTimeout(() => searchCards(supabase!, term_).then(setHits).catch(() => setHits([])), 300);
    return () => window.clearTimeout(h);
  }, [term_]);
  const add = async (id: number) => {
    if (!supabase) return;
    setBusy(id);
    try {
      await addToBinder(supabase, binderId, id);
      setAdded((s) => new Set(s).add(id));
      onAdded();
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="anim-pop rounded-tile border border-line bg-surface p-4 shadow-pop">
      <div className="flex items-center gap-2">
        <label className="relative flex-1">
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input ref={input} value={term_} onChange={(e) => setTerm(e.target.value)} placeholder={t("binder.searchPh")} aria-label={t("binder.addCard")} className="h-11 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
        </label>
        <button onClick={onClose} aria-label={t("header.close")} className="grid size-11 place-items-center rounded-[8px] hover:bg-sunken"><LuX className="size-5" /></button>
      </div>
      {hits && (
        <ul className="mt-3 grid max-h-[46vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5 lg:grid-cols-7">
          {hits.map((c) => {
            const has = existing.has(c.id) || added.has(c.id);
            return (
              <li key={c.id}>
                <button disabled={has || busy === c.id} onClick={() => add(c.id)} className="w-full rounded-[8px] border border-line p-1.5 text-left transition hover:border-brand disabled:opacity-60">
                  <CardImage src={c.image_small} alt="" fit="cover" className="aspect-[63/88] rounded-[4px]" />
                  <span className="mt-1 block truncate text-[11.5px] font-bold">{localName(c, lang)}</span>
                  <span className="block truncate text-[10.5px] text-muted">{c.set ? localName(c.set, lang) : ""} #{c.number}</span>
                  <span className="mt-0.5 block text-[10.5px] font-semibold text-brand">{has ? `✓ ${t("binder.inBinder")}` : busy === c.id ? "…" : `+ ${t("binder.add")}`}</span>
                </button>
              </li>
            );
          })}
          {!hits.length && <li className="col-span-full py-4 text-center text-[13px] text-muted">{t("binder.noHits")}</li>}
        </ul>
      )}
    </div>
  );
}

export function BinderView({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const { user, ready } = useAuth();
  const [rev, setRev] = useState(0);
  const q = useQuery(`binder-${id}-${rev}`, (db) => fetchBinder(db, id), { cache: false });
  const [last, setLast] = useState<NonNullable<Awaited<ReturnType<typeof fetchBinder>>> | null>(null);
  useEffect(() => { if (q.status === "ok" && q.data) setLast(q.data); }, [q]);
  // Keep showing the last state while reloading → no flicker, page and scroll stay where they are.
  const data = q.status === "ok" ? q.data : last;
  const cards = useMemo(() => data?.cards ?? [], [data]);
  const ids = useMemo(() => cards.map((c) => c.id), [cards]);
  const my = useMyCards(ids);
  const shop = useShopStock(ids);
  const [spread, setSpread] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [cond, setCond] = useState<Condition>("NM");
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 900px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 900px)");
    const f = () => setWide(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  useEffect(() => {
    if (open == null) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  if (ready && !user) return <div className="container-x py-10"><StateNotice kind="empty" title={t("binder.loginTitle")} text={t("binder.loginText")} action={<ButtonLink to="/konto">{t("db.login")}</ButtonLink>} /></div>;
  if (q.status === "offline") return <div className="container-x py-10"><StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} /></div>;
  if (q.status === "error" && !data) return <div className="container-x py-10"><StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} /></div>;
  if (q.status === "ok" && !q.data) return <Placeholder notFound />;
  if (!data) return <div className="container-x py-10"><div className="mx-auto aspect-[16/9] max-w-[760px] animate-pulse rounded-[18px] bg-sunken" /></div>;

  const { binder } = data;
  const isSet = binder.kind === "set";
  const per = binder.slots;
  const shown = isSet && onlyMissing ? cards.filter((c) => my.ownedQty(c.id) === 0) : cards;
  const totalSlots = isSet ? shown.length : shown.length + 1; // custom: always one free pocket
  const pages = Math.max(1, Math.ceil(totalSlots / per));
  const perView = wide ? 2 : 1;
  const views = Math.ceil(pages / perView);
  const view = Math.min(spread, views - 1);
  const owned = cards.filter((c) => my.ownedQty(c.id) > 0).length;
  const reload = () => setRev((r) => r + 1);
  const go = (v: number) => {
    setDir(v > view ? "next" : "prev");
    setSpread(Math.max(0, Math.min(views - 1, v)));
  };

  const card = open != null ? cards.find((c) => c.id === open) ?? null : null;
  const cardIndex = card ? cards.indexOf(card) : -1;
  const order = cards.map((c) => c.id);
  const moveTo = async (to: number) => {
    if (!supabase || !card) return;
    setBusy(true);
    try { await moveInBinder(supabase, binder.id, order, card.id, to); reload(); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!supabase || !card) return;
    setBusy(true);
    try { await removeFromBinder(supabase, binder.id, card.id); setOpen(null); reload(); } finally { setBusy(false); }
  };
  const saveName = async () => {
    if (!supabase || !name.trim()) return;
    await updateBinder(supabase, binder.id, { name: name.trim() });
    setEditing(false);
    reload();
  };
  const del = async () => {
    if (!supabase || !window.confirm(t("binder.deleteConfirm", { name: binder.name }))) return;
    await deleteBinder(supabase, binder.id);
    navigate("/binder");
  };

  const page = (p: number) => {
    const start = p * per;
    const slots = Array.from({ length: per }, (_, i) => shown[start + i]);
    return (
      <div key={p} className="min-w-0 flex-1 rounded-[8px] bg-[#f7f5fd] p-2.5 shadow-[0_1px_3px_rgba(10,5,40,0.35)] dark:bg-[#18162c] sm:p-3">
        <div className={cn("grid gap-1.5 sm:gap-2", GRID[per])}>
          {slots.map((c, i) =>
            c ? (
              <Pocket key={c.id} card={c} owned={my.ownedQty(c.id)} wanted={my.wants.has(c.id)} dim={isSet && my.signedIn && my.ownedQty(c.id) === 0} onOpen={() => setOpen(c.id)} />
            ) : (
              <Pocket key={`e${i}`} owned={0} wanted={false} dim={false} onAdd={!isSet && start + i === shown.length ? () => setAdding(true) : undefined} />
            ),
          )}
        </div>
        <p className="mt-1.5 text-center text-[10.5px] font-semibold text-faint">{t("binder.page", { n: p + 1 })}</p>
      </div>
    );
  };

  const items = card ? my.items.filter((i) => i.card_id === card.id) : [];
  const setOf = card ? (isSet ? binder.set : card.set) : null;
  const origLang = card ? (typeof card.details?.orig_lang === "string" ? (card.details.orig_lang as string) : setOf?.region === "as" ? setOf.lang : null) : null;
  const offer = card ? shop.stock.get(card.id) : undefined;

  return (
    <div className="container-x py-6 md:py-8">
      <nav className="flex items-center gap-1.5 text-[13px] text-muted" aria-label="Breadcrumb">
        <Link to="/binder" className="hover:text-brand">{t("binder.title")}</Link> <LuChevronRight className="size-3.5" /> <span className="text-ink">{binder.name}</span>
      </nav>

      <header className="mx-auto mt-3 flex max-w-[760px] flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {editing ? (
            <span className="flex items-center gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label={t("binder.name")} className="h-11 rounded-[8px] border border-line bg-surface px-3 text-[20px] font-extrabold" />
              <button onClick={saveName} className={button({ size: "sm" })}>{t("binder.save")}</button>
            </span>
          ) : (
            <h1 className="flex items-center gap-2 text-[26px] font-extrabold tracking-tight md:text-[30px]">
              {binder.name}
              <button onClick={() => { setName(binder.name); setEditing(true); }} aria-label={t("binder.rename")} className="grid size-9 place-items-center rounded-[8px] text-faint hover:bg-sunken hover:text-ink"><LuPencil className="size-4" /></button>
            </h1>
          )}
          <p className="mt-1 text-[14px] text-muted">
            {binder.category && <span className="mr-2 rounded-full bg-tint px-2.5 py-0.5 text-[12px] font-bold text-tint-ink">{binder.category}</span>}
            {isSet && binder.set ? (
              <><Link to={`/karten/set/${binder.set.id}`} className="font-semibold text-brand hover:underline">{localName(binder.set, lang)}</Link> · {t("binder.ownedOf", { a: owned, b: cards.length })}</>
            ) : t("binder.cardsN", { n: cards.length })}
          </p>
          {isSet && cards.length > 0 && <span className="mt-2 block h-1.5 w-64 max-w-full overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-brand transition-[width]" style={{ width: `${Math.round((owned / cards.length) * 100)}%` }} /></span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isSet ? (
            <label className="flex h-9 items-center gap-2 rounded-[8px] border border-line px-3 text-[13px] font-semibold">
              <input type="checkbox" checked={onlyMissing} onChange={(e) => { setOnlyMissing(e.target.checked); setSpread(0); }} className="size-4 accent-[#6d3bf5]" /> {t("binder.onlyMissing")}
            </label>
          ) : (
            <button onClick={() => setAdding((a) => !a)} className={button({ size: "sm" })}><LuPlus className="size-4" /> {t("binder.addCard")}</button>
          )}
          <button onClick={del} className={button({ variant: "ghost", size: "sm" })}><LuTrash2 className="size-4" /> {t("binder.delete")}</button>
        </div>
      </header>

      {adding && !isSet && (
        <div className="mx-auto mt-4 max-w-[760px]">
          <AddCards binderId={binder.id} existing={new Set(ids)} onAdded={reload} onClose={() => setAdding(false)} />
        </div>
      )}

      <section aria-label={binder.name} className="mx-auto mt-5 max-w-[760px] rounded-[16px] p-2.5 shadow-pop sm:p-4" style={{ background: "linear-gradient(150deg,#3b2392,#1d1150 70%)" }}>
        <div key={`${view}-${perView}-${onlyMissing}`} className={cn("relative flex gap-2.5 sm:gap-5", dir === "next" ? "anim-next" : "anim-prev")}>
          {Array.from({ length: perView }, (_, k) => view * perView + k).map((p) => (p < pages ? page(p) : <div key={`blank${p}`} className="min-w-0 flex-1 rounded-[8px] bg-[#f7f5fd]/10" aria-hidden="true" />))}
          {wide && pages > 1 && (
            <span className="pointer-events-none absolute inset-y-3 left-1/2 flex -translate-x-1/2 flex-col justify-around" aria-hidden="true">
              {[0, 1, 2].map((i) => <span key={i} className="block size-2.5 rounded-full bg-[#0f0930] ring-2 ring-[#9c8de0]/50" />)}
            </span>
          )}
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2 text-white">
          <button disabled={view === 0} onClick={() => go(view - 1)} aria-label={t("binder.prev")} className="grid size-9 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 disabled:opacity-30"><LuChevronLeft className="size-5" /></button>
          <span className="flex flex-wrap items-center justify-center gap-1">
            {views <= 12 ? Array.from({ length: views }, (_, v) => (
              <button key={v} onClick={() => go(v)} aria-label={t("binder.pageOf", { a: v * perView + 1, n: pages })} aria-current={v === view} className={cn("h-2 rounded-full transition-all", v === view ? "w-6 bg-white" : "w-2 bg-white/35 hover:bg-white/60")} />
            )) : <span className="text-[12.5px] font-semibold text-white/80">{t("binder.pageOf", { a: view * perView + 1, n: pages })}</span>}
          </span>
          <button disabled={view >= views - 1} onClick={() => go(view + 1)} aria-label={t("binder.next")} className="grid size-9 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 disabled:opacity-30"><LuChevronRight className="size-5" /></button>
        </div>
      </section>
      {my.error && <p className="mx-auto mt-3 max-w-[760px] text-[13px] text-sale">{t("db.saveError")}</p>}

      {/* Card preview – a layer above the binder, the binder page stays where it is */}
      {card && (
        <div role="dialog" aria-modal="true" aria-label={localName(card, lang)} className="fixed inset-0 z-[70] grid place-items-center bg-[#0b0a16]/70 p-3 backdrop-blur-[2px]" onClick={() => setOpen(null)}>
          <div className="anim-pop relative grid max-h-[92dvh] w-full max-w-[760px] gap-5 overflow-y-auto rounded-[18px] bg-surface p-4 shadow-pop sm:grid-cols-[260px_1fr] sm:p-6" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setOpen(null)} aria-label={t("header.close")} className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-full bg-sunken hover:bg-line"><LuX className="size-5" /></button>
            <div className="relative mx-auto w-full max-w-[260px] overflow-hidden rounded-[4.5%/3.2%] shadow-[0_20px_40px_-16px_rgba(20,10,60,0.5)]">
              <CardImage src={card.image_large ?? card.image_small} alt={localName(card, lang)} label={`${localName(card, lang)} · #${card.number ?? "—"}`} fit="cover" className="aspect-[63/88]" />
              {printingsOf(card.details).length === 1 && <FinishSheen finish={printingsOf(card.details)[0]} />}
            </div>
            <div className="min-w-0">
              <p className="kicker">{t(`games.${card.game}`)}</p>
              <h2 className="mt-1 pr-10 text-[22px] font-extrabold leading-tight tracking-tight">{localName(card, lang)}</h2>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13.5px]">
                {setOf && <><dt className="text-muted">{t("db.set")}</dt><dd className="font-semibold">{localName(setOf, lang)}</dd></>}
                <dt className="text-muted">{t("db.number")}</dt><dd className="font-semibold">#{card.number ?? "—"}</dd>
                {card.rarity && <><dt className="text-muted">{t("db.rarity")}</dt><dd className="font-semibold">{term("rarity", card.rarity, lang, card.game)}</dd></>}
                {origLang && <><dt className="text-muted">{t("binder.origLang")}</dt><dd className="font-semibold">{langLabel(origLang, lang)}</dd></>}
                {printingsOf(card.details).length > 0 && <><dt className="text-muted">{t("finish.exists")}</dt><dd className="flex flex-wrap gap-1">{printingsOf(card.details).map((f) => <FinishBadge key={f} finish={f} />)}</dd></>}
              </dl>

              <div className="mt-4 rounded-[10px] border border-line p-3">
                <p className="text-[13px] font-bold">{t("binder.owned")}: {my.ownedQty(card.id)}</p>
                {items.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {items.map((i) => (
                      <li key={`${i.condition}-${i.foil}`} className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="font-semibold">{i.condition}{i.foil ? ` · ${t("db.foil")}` : ""}</span>
                        <span className="flex items-center gap-1">
                          <button onClick={() => my.save({ ...i, quantity: i.quantity - 1 })} aria-label="−1" className="grid size-7 place-items-center rounded-[6px] border border-line hover:bg-sunken"><LuMinus className="size-3.5" /></button>
                          <span className="w-6 text-center font-bold">{i.quantity}</span>
                          <button onClick={() => my.save({ ...i, quantity: i.quantity + 1 })} aria-label="+1" className="grid size-7 place-items-center rounded-[6px] border border-line hover:bg-sunken"><LuPlus className="size-3.5" /></button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <select value={cond} onChange={(e) => setCond(e.target.value as Condition)} aria-label={t("db.condition")} className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]">
                    {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <Link to="/zustaende" className="text-[12px] font-semibold text-brand hover:underline">{t("cond.whichMine")}</Link>
                  <button
                    onClick={() => {
                      const cur = items.find((i) => i.condition === cond && !i.foil);
                      my.save({ card_id: card.id, condition: cond, foil: false, quantity: (cur?.quantity ?? 0) + 1 });
                    }}
                    className={button({ variant: "outline", size: "sm" })}
                  >
                    <LuPlus className="size-4" /> {t("binder.have")}
                  </button>
                  <button onClick={() => my.toggleWant(card.id)} aria-pressed={my.wants.has(card.id)} className={cn(button({ variant: "outline", size: "sm" }), my.wants.has(card.id) && "border-brand/50 text-brand")}>
                    <LuHeart className={cn("size-4", my.wants.has(card.id) && "fill-brand")} /> {t("binder.want")}
                  </button>
                </div>
              </div>

              {offer && (
                <Link to={`/karten/karte/${card.id}`} className="mt-3 flex items-center gap-2 rounded-[10px] bg-ok/12 px-3 py-2 text-[13px] font-bold text-ok hover:bg-ok/20">
                  <LuShoppingBag className="size-4" /> {t("wish.inShop", { price: formatPrice(offer.minCents, lang) })}
                </Link>
              )}

              {!isSet && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
                  <button disabled={busy || cardIndex <= 0} onClick={() => moveTo(cardIndex - 1)} aria-label={t("binder.moveLeft")} className={button({ variant: "ghost", size: "sm" })}><LuArrowLeft className="size-4" /></button>
                  <button disabled={busy || cardIndex >= cards.length - 1} onClick={() => moveTo(cardIndex + 1)} aria-label={t("binder.moveRight")} className={button({ variant: "ghost", size: "sm" })}><LuArrowRight className="size-4" /></button>
                  <label className="flex items-center gap-1.5">
                    {t("binder.moveToPage")}
                    <select
                      value={Math.floor(cardIndex / per)}
                      disabled={busy}
                      onChange={(e) => moveTo(Number(e.target.value) * per)}
                      className="h-9 rounded-[8px] border border-line bg-surface px-2"
                    >
                      {Array.from({ length: Math.max(1, Math.ceil(cards.length / per)) }, (_, p) => <option key={p} value={p}>{t("binder.page", { n: p + 1 })}</option>)}
                    </select>
                  </label>
                  <button disabled={busy} onClick={remove} className={button({ variant: "ghost", size: "sm" })}>
                    {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuTrash2 className="size-4" />} {t("binder.remove")}
                  </button>
                </div>
              )}
              <Link to={`/karten/karte/${card.id}`} className={cn(button({ size: "sm" }), "mt-4")}>{t("binder.open")} <LuExternalLink className="size-4" /></Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
