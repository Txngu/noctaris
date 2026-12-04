import { useEffect, useMemo, useRef, useState } from "react";
import {
  LuChevronLeft, LuChevronRight, LuHeart, LuMinus, LuPlus, LuTrash2, LuArrowLeft, LuArrowRight, LuSearch, LuX, LuPencil, LuExternalLink, LuLoaderCircle,
} from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { ButtonLink } from "../../components/ui/Button";
import { supabase } from "../../lib/supabase";
import { Link, navigate } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { addToBinder, deleteBinder, fetchBinder, removeFromBinder, searchCards, swapInBinder, updateBinder, type BinderCard, type CardHit } from "../../data/binders";
import { localName } from "../../data/catalog";
import { useMyCards } from "../../components/db/useMyCards";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { button } from "../../components/ui/Button";
import { Placeholder } from "../Placeholder";
import { cn } from "../../lib/cn";

const GRID: Record<number, string> = { 4: "grid-cols-2", 9: "grid-cols-3", 12: "grid-cols-4" };

/** One plastic pocket of a binder page. */
function Pocket({
  card, number, owned, wanted, selected, ghost, onSelect, onAdd,
}: {
  card?: BinderCard; number?: string | null; owned: number; wanted: boolean; selected: boolean; ghost: boolean; onSelect?: () => void; onAdd?: () => void;
}) {
  const { t, lang } = useI18n();
  const base = "relative aspect-[63/88] rounded-[6px] border transition";
  if (!card) {
    return onAdd ? (
      <button onClick={onAdd} aria-label={t("binder.addCard")} className={cn(base, "grid place-items-center border-dashed border-[#c9c2e6] bg-white/40 text-[#8a82b3] hover:border-brand hover:text-brand dark:border-white/15 dark:bg-white/[0.03]")}>
        <LuPlus className="size-6" />
      </button>
    ) : (
      <span className={cn(base, "block border-dashed border-[#d9d4ee] bg-white/30 dark:border-white/10 dark:bg-white/[0.02]")} aria-hidden="true" />
    );
  }
  const missing = owned === 0;
  const name = localName(card, lang);
  return (
    <button
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${name} #${card.number ?? ""}${missing ? ` – ${t("binder.missing")}` : ` – ×${owned}`}`}
      className={cn(
        base,
        "group overflow-hidden border-[#d9d4ee] bg-white/60 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.6)] dark:border-white/10 dark:bg-white/[0.04]",
        selected && "ring-[3px] ring-brand ring-offset-2 ring-offset-transparent",
      )}
    >
      {missing && !ghost ? (
        <span className="flex size-full flex-col items-center justify-center gap-1 p-1 text-center">
          <span className="text-[15px] font-extrabold text-[#a39cc8] dark:text-white/30">#{number ?? card.number}</span>
          <span className="line-clamp-2 text-[10.5px] leading-tight text-[#a39cc8] dark:text-white/30">{name}</span>
        </span>
      ) : (
        <CardImage src={card.image_small} alt="" fit="cover" className={cn("size-full", missing && "opacity-30 grayscale")} />
      )}
      {/* sleeve shine */}
      <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,transparent_35%,rgba(255,255,255,0.35)_48%,transparent_60%)] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      {owned > 0 && <span className="absolute left-1 top-1 rounded-[5px] bg-brand px-1.5 py-0.5 text-[10.5px] font-bold text-white shadow">×{owned}</span>}
      {wanted && <LuHeart className="absolute right-1 top-1 size-4 fill-brand text-white drop-shadow" />}
    </button>
  );
}

function AddCards({ binderId, existing, onAdded, onClose }: { binderId: string; existing: Set<number>; onAdded: () => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<CardHit[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (!supabase || term.trim().length < 2) return setHits(null);
    const h = window.setTimeout(() => searchCards(supabase!, term).then(setHits).catch(() => setHits([])), 300);
    return () => window.clearTimeout(h);
  }, [term]);
  const add = async (id: number) => {
    if (!supabase) return;
    setBusy(id);
    try {
      await addToBinder(supabase, binderId, id);
      onAdded();
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="rounded-tile border border-line bg-surface p-4 shadow-pop">
      <div className="flex items-center gap-2">
        <label className="relative flex-1">
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input ref={input} value={term} onChange={(e) => setTerm(e.target.value)} placeholder={t("binder.searchPh")} aria-label={t("binder.addCard")} className="h-11 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
        </label>
        <button onClick={onClose} aria-label={t("header.close")} className="grid size-11 place-items-center rounded-[8px] hover:bg-sunken"><LuX className="size-5" /></button>
      </div>
      {hits && (
        <ul className="mt-3 grid max-h-[50vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5 lg:grid-cols-6">
          {hits.map((c) => (
            <li key={c.id}>
              <button disabled={existing.has(c.id) || busy === c.id} onClick={() => add(c.id)} className="w-full rounded-[8px] border border-line p-1.5 text-left transition hover:border-brand disabled:opacity-50">
                <CardImage src={c.image_small} alt="" fit="cover" className="aspect-[63/88] rounded-[4px]" />
                <span className="mt-1 block truncate text-[11.5px] font-bold">{localName(c, lang)}</span>
                <span className="block truncate text-[10.5px] text-muted">{c.set ? localName(c.set, lang) : ""} #{c.number}</span>
                <span className="mt-0.5 block text-[10.5px] font-semibold text-brand">{existing.has(c.id) ? t("binder.inBinder") : busy === c.id ? "…" : `+ ${t("binder.add")}`}</span>
              </button>
            </li>
          ))}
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
  const data = q.status === "ok" ? q.data : null;
  const cards = data?.cards ?? [];
  const ids = useMemo(() => cards.map((c) => c.id), [cards]);
  const my = useMyCards(ids);
  const [spread, setSpread] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [ghost, setGhost] = useState(false);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1024px)");
    const f = () => setWide(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);

  if (ready && !user) return <div className="container-x py-10"><StateNotice kind="empty" title={t("binder.loginTitle")} text={t("binder.loginText")} action={<ButtonLink to="/konto">{t("db.login")}</ButtonLink>} /></div>;
  if (q.status === "offline") return <div className="container-x py-10"><StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} /></div>;
  if (q.status === "error") return <div className="container-x py-10"><StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} /></div>;
  if (q.status === "ok" && !data) return <Placeholder notFound />;
  if (!data) return <div className="container-x py-10"><div className="aspect-[16/9] animate-pulse rounded-[18px] bg-sunken" /></div>;

  const { binder } = data;
  const isSet = binder.kind === "set";
  const per = binder.slots;
  const shownCards = isSet && onlyMissing ? cards.filter((c) => my.ownedQty(c.id) === 0) : cards;
  // Custom binders always keep one free pocket for the next card.
  const totalSlots = isSet ? shownCards.length : shownCards.length + 1;
  const pages = Math.max(1, Math.ceil(totalSlots / per));
  const pagesPerView = wide ? 2 : 1;
  const views = Math.ceil(pages / pagesPerView);
  const view = Math.min(spread, views - 1);
  const owned = cards.filter((c) => my.ownedQty(c.id) > 0).length;
  const selCard = sel != null ? cards.find((c) => c.id === sel) ?? null : null;
  const selIndex = selCard ? cards.indexOf(selCard) : -1;
  const reload = () => setRev((r) => r + 1);

  const move = async (dir: -1 | 1) => {
    if (!supabase || !selCard) return;
    const other = cards[selIndex + dir];
    if (!other) return;
    setBusy(true);
    try {
      await swapInBinder(supabase, binder.id, selCard, other);
      reload();
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!supabase || !selCard) return;
    setBusy(true);
    try {
      await removeFromBinder(supabase, binder.id, selCard.id);
      setSel(null);
      reload();
    } finally {
      setBusy(false);
    }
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
    const slots = Array.from({ length: per }, (_, i) => shownCards[start + i]);
    return (
      <div key={p} className="relative min-w-0 flex-1 rounded-[10px] bg-[#f6f4fd] p-3 shadow-[0_1px_3px_rgba(10,5,40,0.35)] dark:bg-[#18162c] sm:p-4">
        <div className={cn("grid gap-2 sm:gap-3", GRID[per])}>
          {slots.map((c, i) =>
            c ? (
              <Pocket key={c.id} card={c} owned={my.ownedQty(c.id)} wanted={my.wants.has(c.id)} selected={sel === c.id} ghost={ghost} onSelect={() => setSel(sel === c.id ? null : c.id)} />
            ) : (
              <Pocket key={`e${i}`} owned={0} wanted={false} selected={false} ghost={false} onAdd={!isSet && start + i === shownCards.length ? () => setAdding(true) : undefined} />
            ),
          )}
        </div>
        <p className="mt-2 text-center text-[11px] font-semibold text-faint">{t("binder.page", { n: p + 1 })}</p>
      </div>
    );
  };

  return (
    <div className="container-x py-6 md:py-8">
      <nav className="flex items-center gap-1.5 text-[13px] text-muted" aria-label="Breadcrumb">
        <Link to="/binder" className="hover:text-brand">{t("binder.title")}</Link> <LuChevronRight className="size-3.5" /> <span className="text-ink">{binder.name}</span>
      </nav>

      <header className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {editing ? (
            <span className="flex items-center gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label={t("binder.name")} className="h-11 rounded-[8px] border border-line bg-surface px-3 text-[20px] font-extrabold" />
              <button onClick={saveName} className={button({ size: "sm" })}>{t("binder.save")}</button>
            </span>
          ) : (
            <h1 className="flex items-center gap-2 text-[28px] font-extrabold tracking-tight md:text-[32px]">
              {binder.name}
              <button onClick={() => { setName(binder.name); setEditing(true); }} aria-label={t("binder.rename")} className="grid size-9 place-items-center rounded-[8px] text-faint hover:bg-sunken hover:text-ink"><LuPencil className="size-4" /></button>
            </h1>
          )}
          <p className="mt-1 text-[14px] text-muted">
            {binder.category && <span className="mr-2 rounded-full bg-tint px-2.5 py-0.5 text-[12px] font-bold text-tint-ink">{binder.category}</span>}
            {isSet && binder.set ? (
              <>
                <Link to={`/karten/set/${binder.set.id}`} className="font-semibold text-brand hover:underline">{localName(binder.set, lang)}</Link> · {t("binder.ownedOf", { a: owned, b: cards.length })}
              </>
            ) : (
              t("binder.cardsN", { n: cards.length })
            )}
          </p>
          {isSet && cards.length > 0 && (
            <span className="mt-2 block h-1.5 w-64 max-w-full overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.round((owned / cards.length) * 100)}%` }} /></span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isSet ? (
            <>
              <label className="flex h-9 items-center gap-2 rounded-[8px] border border-line px-3 text-[13px] font-semibold">
                <input type="checkbox" checked={ghost} onChange={(e) => setGhost(e.target.checked)} className="size-4 accent-[#6d3bf5]" /> {t("binder.showMissing")}
              </label>
              <label className="flex h-9 items-center gap-2 rounded-[8px] border border-line px-3 text-[13px] font-semibold">
                <input type="checkbox" checked={onlyMissing} onChange={(e) => { setOnlyMissing(e.target.checked); setSpread(0); }} className="size-4 accent-[#6d3bf5]" /> {t("binder.onlyMissing")}
              </label>
            </>
          ) : (
            <button onClick={() => setAdding((a) => !a)} className={button({ size: "sm" })}><LuPlus className="size-4" /> {t("binder.addCard")}</button>
          )}
          <button onClick={del} className={button({ variant: "ghost", size: "sm" })}><LuTrash2 className="size-4" /> {t("binder.delete")}</button>
        </div>
      </header>

      {adding && !isSet && (
        <div className="mt-4">
          <AddCards binderId={binder.id} existing={new Set(ids)} onAdded={reload} onClose={() => setAdding(false)} />
        </div>
      )}

      {!my.signedIn ? null : (
        <section aria-label={binder.name} className="mx-auto mt-5 max-w-[1080px] rounded-[20px] p-3 shadow-pop sm:p-5" style={{ background: "linear-gradient(150deg,#3b2392,#1d1150 70%)" }}>
          <div className="relative flex gap-3 sm:gap-6">
            {Array.from({ length: pagesPerView }, (_, k) => view * pagesPerView + k).filter((p) => p < pages).map(page)}
            {wide && (
              <span className="pointer-events-none absolute inset-y-2 left-1/2 flex -translate-x-1/2 flex-col justify-around" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => <span key={i} className="block size-3.5 rounded-full bg-[#0f0930] shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)] ring-2 ring-[#9c8de0]/60" />)}
              </span>
            )}
          </div>
          <div className="mt-3 flex items-center justify-between text-white">
            <button disabled={view === 0} onClick={() => { setSpread(view - 1); setSel(null); }} aria-label={t("binder.prev")} className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"><LuChevronLeft className="size-5" /></button>
            <span className="text-[13px] font-semibold text-white/80">
              {pagesPerView === 2 && view * 2 + 2 <= pages ? t("binder.pagesOf", { a: view * 2 + 1, b: view * 2 + 2, n: pages }) : t("binder.pageOf", { a: view * pagesPerView + 1, n: pages })}
            </span>
            <button disabled={view >= views - 1} onClick={() => { setSpread(view + 1); setSel(null); }} aria-label={t("binder.next")} className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"><LuChevronRight className="size-5" /></button>
          </div>
        </section>
      )}

      {selCard && (
        <div className="sticky bottom-3 z-30 mx-auto mt-4 flex max-w-3xl flex-wrap items-center gap-2 rounded-[14px] border border-line bg-surface p-3 shadow-pop">
          <CardImage src={selCard.image_small} alt="" fit="cover" className="h-14 w-10 rounded-[4px]" />
          <span className="min-w-0 flex-1">
            <b className="block truncate text-[14px]">{localName(selCard, lang)}</b>
            <span className="text-[12.5px] text-muted">#{selCard.number} · {t("binder.owned")}: {my.ownedQty(selCard.id)}</span>
          </span>
          <button onClick={() => my.addOne(selCard.id)} aria-label="+1" className={button({ variant: "outline", size: "sm" })}><LuPlus className="size-4" /> {t("binder.have")}</button>
          <button
            disabled={my.ownedQty(selCard.id) === 0}
            onClick={() => {
              const i = my.items.find((x) => x.card_id === selCard.id && x.condition === "NM" && !x.foil) ?? my.items.find((x) => x.card_id === selCard.id);
              if (i) my.save({ ...i, quantity: i.quantity - 1 });
            }}
            aria-label="−1"
            className={button({ variant: "outline", size: "sm" })}
          >
            <LuMinus className="size-4" />
          </button>
          <button onClick={() => my.toggleWant(selCard.id)} aria-pressed={my.wants.has(selCard.id)} className={cn(button({ variant: "outline", size: "sm" }), my.wants.has(selCard.id) && "border-brand/50 text-brand")}>
            <LuHeart className={cn("size-4", my.wants.has(selCard.id) && "fill-brand")} /> {t("binder.want")}
          </button>
          {!isSet && (
            <>
              <button disabled={busy || selIndex <= 0} onClick={() => move(-1)} aria-label={t("binder.moveLeft")} className={button({ variant: "ghost", size: "sm" })}><LuArrowLeft className="size-4" /></button>
              <button disabled={busy || selIndex >= cards.length - 1} onClick={() => move(1)} aria-label={t("binder.moveRight")} className={button({ variant: "ghost", size: "sm" })}><LuArrowRight className="size-4" /></button>
              <button disabled={busy} onClick={remove} aria-label={t("binder.remove")} className={button({ variant: "ghost", size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuTrash2 className="size-4" />}</button>
            </>
          )}
          <Link to={`/karten/karte/${selCard.id}`} className={button({ size: "sm" })}>{t("binder.open")} <LuExternalLink className="size-4" /></Link>
        </div>
      )}
      {my.error && <p className="mt-3 text-[13px] text-sale">{t("db.saveError")}</p>}
    </div>
  );
}
