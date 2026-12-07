import { useEffect, useMemo, useRef, useState } from "react";
import {
  LuChevronLeft, LuChevronRight, LuChevronsLeft, LuChevronsRight, LuHeart, LuMinus, LuPlus, LuTrash2, LuArrowLeft, LuArrowRight, LuSearch, LuX, LuPencil,
  LuExternalLink, LuLoaderCircle, LuShoppingBag, LuArrowLeftRight, LuLayoutGrid, LuPanelRightClose, LuPanelRightOpen, LuBookOpen, LuMapPin, LuMove,
} from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { Link, navigate } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { useQuery } from "../../data/useQuery";
import { GRIDS, deleteBinder, fetchBinder, optionsOf, removeFromBinder, updateBinder, type Binder, type BinderCard } from "../../data/binders";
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
import { AddCards } from "./AddCards";
import { LangFlag, cardLanguages } from "../../components/ui/LangFlag";
import { cn } from "../../lib/cn";

type Opts = ReturnType<typeof optionsOf>;

/** One pocket: real card image, our price, owned count, "missing" badge. */
function Pocket({ card, owned, wanted, missing, price, opts, picked, onClick, slot, onDragStart, dragging, over, touchMove }: {
  card: BinderCard; owned: number; wanted: boolean; missing: boolean; price: number | null; opts: Opts; picked: boolean; onClick: () => void;
  slot: number; onDragStart?: (e: React.PointerEvent, card: BinderCard) => void; dragging?: boolean; over?: boolean; touchMove?: boolean;
}) {
  const { t, lang } = useI18n();
  const name = localName(card, lang);
  const printings = printingsOf(card.details);
  const dim = missing && opts.dim_missing;
  return (
    <button
      onClick={onClick}
      data-slot={slot}
      onPointerDown={onDragStart ? (e) => onDragStart(e, card) : undefined}
      aria-label={`${name} #${card.number ?? ""} – ${owned ? `×${owned}` : t("binder.missing")}`}
      style={touchMove ? { touchAction: "none" } : undefined}
      className={cn(
        "group relative block aspect-[63/88] select-none overflow-hidden rounded-[4.5%/3.2%] bg-white/5 transition hover:z-10 hover:-translate-y-0.5 hover:shadow-[0_10px_20px_-8px_rgba(0,0,0,0.7)] focus-visible:ring-[3px] focus-visible:ring-brand",
        picked && "ring-[3px] ring-[#facc15]",
        dragging && "opacity-30",
        over && "ring-[3px] ring-[#86efac]",
      )}
    >
      <CardImage src={card.image_small ?? card.image_large} alt="" label={`${name} · #${card.number ?? "—"}`} fit="cover" className={cn("size-full transition", dim && "opacity-30 grayscale")} />
      {!dim && printings.length === 1 && <FinishSheen finish={printings[0]} />}
      {owned > 0 && <span className="absolute left-[4%] top-[3%] rounded-[4px] bg-brand px-1 py-px text-[10px] font-bold leading-tight text-white shadow">×{owned}</span>}
      {wanted && <LuHeart className="absolute right-[4%] top-[3%] size-3.5 fill-[#f472b6] text-white drop-shadow" />}
      {missing && opts.show_badge && <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-black/60 py-0.5 text-center text-[9.5px] font-extrabold uppercase tracking-wider text-white">{t("binder.missing")}</span>}
      {opts.show_prices && price != null && <span className="absolute bottom-[3%] left-[4%] rounded-[4px] bg-[#0b0a16]/85 px-1 py-px text-[10px] font-bold leading-tight text-[#86efac]">{formatPrice(price, lang)}</span>}
    </button>
  );
}

function EmptyPocket({ onAdd, slot, over }: { onAdd?: () => void; slot?: number; over?: boolean }) {
  const { t } = useI18n();
  return onAdd ? (
    <button onClick={onAdd} data-slot={slot} aria-label={t("binder.addCards")} className={cn("grid aspect-[63/88] place-items-center rounded-[4.5%/3.2%] border border-dashed border-white/20 text-white/40 transition hover:border-brand hover:text-white", over && "border-[#86efac] bg-[#86efac]/10")}>
      <LuPlus className="size-5" />
    </button>
  ) : (
    <span data-slot={slot} className={cn("block aspect-[63/88] rounded-[4.5%/3.2%] border border-dashed border-white/10 transition", over && "border-2 border-[#86efac] bg-[#86efac]/10")} aria-hidden="true" />
  );
}

/** First page of the binder: name, numbers, progress. */
function Cover({ binder, cards, owned, inShop }: { binder: Binder; cards: number; owned: number; inShop: number }) {
  const { t, lang } = useI18n();
  const pages = Math.max(1, Math.ceil(cards / binder.slots));
  const pct = cards ? Math.round((owned / cards) * 100) : 0;
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center text-white">
      {binder.category && <span className="mb-3 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white/80">{binder.category}</span>}
      <h2 className="text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">{binder.name}</h2>
      {binder.set && <p className="mt-1 text-[13.5px] text-white/60">{localName(binder.set, lang)}</p>}
      <p className="mt-3 flex items-center gap-4 text-[13.5px] text-white/75">
        <span><b className="text-white">{cards}</b> {t("binder.cardsWord")}</span>
        <span><b className="text-white">{pages}</b> {t("binder.pagesWord")}</span>
      </p>
      {binder.kind !== "custom" && (
        <div className="mt-6 w-full max-w-[260px]">
          <p className="flex justify-between text-[12px] font-semibold text-white/70"><span>{t("binder.ownedOf", { a: owned, b: cards })}</span><span>{pct}%</span></p>
          <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></span>
        </div>
      )}
      {inShop > 0 && <p className="mt-5 rounded-full bg-[#86efac]/15 px-3 py-1 text-[12px] font-semibold text-[#86efac]">{t("binder.inShopN", { n: inShop })}</p>}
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
  // Keep showing the last state while reloading → no flicker, the page stays where it is.
  const data = q.status === "ok" ? q.data : last;
  const cards = useMemo(() => data?.cards ?? [], [data]);
  const ids = useMemo(() => cards.map((c) => c.id), [cards]);
  const my = useMyCards(ids);
  const shop = useShopStock(ids);

  const [view, setView] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [reorder, setReorder] = useState(false);
  // Drag & drop (custom binders): the card being moved, pointer position, slot under the pointer.
  const [drag, setDrag] = useState<{ id: number; img: string | null; x: number; y: number; over: number | null } | null>(null);
  const [moved, setMoved] = useState<Map<number, number>>(new Map()); // optimistic positions until the next reload
  const dragRef = useRef<{ id: number; img: string | null; sx: number; sy: number; started: boolean; pointer: string; over: number | null; turn?: { dir: string; at: number } } | null>(null);
  const justDragged = useRef(false); // the click that follows a drop must not open the card
  const placeRef = useRef<(id: number, slot: number) => void>(() => undefined);
  const goRef = useRef<(d: 1 | -1) => void>(() => undefined);
  useEffect(() => setMoved(new Map()), [data]);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.started) {
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
        d.started = true;
      }
      e.preventDefault();
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const slotEl = el?.closest("[data-slot]") as HTMLElement | null;
      const turnEl = el?.closest("[data-turn]") as HTMLElement | null;
      // Hold over the page arrows → turn the page while dragging.
      if (turnEl) {
        const dir = turnEl.dataset.turn!;
        if (!d.turn || d.turn.dir !== dir) d.turn = { dir, at: Date.now() };
        else if (Date.now() - d.turn.at > 650) { goRef.current(dir === "next" ? 1 : -1); d.turn = { dir, at: Date.now() }; }
      } else d.turn = undefined;
      d.over = slotEl ? Number(slotEl.dataset.slot) : null;
      setDrag({ id: d.id, img: d.img, x: e.clientX, y: e.clientY, over: d.over });
    };
    const up = () => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d?.started) return;
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 80);
      if (d.over != null) placeRef.current(d.id, d.over);
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  }, []);
  const [pick, setPick] = useState<number | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [panel, setPanel] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width: 1024px)").matches);
  const [touchX, setTouchX] = useState<number | null>(null);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [cond, setCond] = useState<Condition>("NM");
  const [cardLang, setCardLang] = useState("");
  const [optsLocal, setOptsLocal] = useState<Opts | null>(null);
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 900px)").matches);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 900px)");
    const f = () => setWide(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPick(null);
      if (open != null || adding || (e.target as HTMLElement)?.closest("input,select,textarea")) { if (e.key === "Escape") setOpen(null); return; }
      if (e.key === "ArrowRight") setView((v) => v + 1);
      if (e.key === "ArrowLeft") setView((v) => Math.max(0, v - 1));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, adding]);

  if (ready && !user) return <div className="container-x py-10"><StateNotice kind="empty" title={t("binder.loginTitle")} text={t("binder.loginText")} action={<ButtonLink to="/konto">{t("db.login")}</ButtonLink>} /></div>;
  if (q.status === "offline") return <div className="container-x py-10"><StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} /></div>;
  if (q.status === "error" && !data) return <div className="container-x py-10"><StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} /></div>;
  if (q.status === "ok" && !q.data) return <Placeholder notFound />;
  if (!data) return <div className="container-x py-10"><div className="mx-auto aspect-[16/9] max-w-[1000px] animate-pulse rounded-[18px] bg-sunken" /></div>;

  const { binder } = data;
  const opts = optsLocal ?? optionsOf(binder);
  const custom = binder.kind === "custom";
  const per = binder.slots;
  const cols = binder.cols || Math.round(Math.sqrt(per));
  const shown = !custom && onlyMissing ? cards.filter((c) => my.ownedQty(c.id) === 0) : cards;
  // Custom binders: every card has its own slot (gaps allowed, like a real binder). Set/Pokémon binders: in order.
  const posOf = (c: BinderCard) => (custom ? moved.get(c.id) ?? c.position : shown.indexOf(c));
  const bySlot = new Map<number, BinderCard>();
  for (const c of shown) bySlot.set(posOf(c), c);
  const maxPos = shown.reduce((m, c) => Math.max(m, posOf(c)), -1);
  const firstFree = (() => { let i = 0; while (bySlot.has(i)) i++; return i; })();
  // Custom: always one free pocket after the last card, and one extra page while dragging (to move cards further back).
  const slotCount = custom ? Math.max(maxPos + 2, firstFree + 1) + (drag || pick != null ? per : 0) : shown.length;
  const pages = Math.max(1, Math.ceil(slotCount / per));
  // Sheets: 0 = cover, 1..pages = pages. Desktop shows two sheets side by side (cover + page 1, page 2 + 3 …).
  const perView = wide ? 2 : 1;
  const sheets = pages + 1;
  const views = Math.ceil(sheets / perView);
  const v = Math.min(view, views - 1);
  const owned = cards.filter((c) => my.ownedQty(c.id) > 0).length;
  const inShop = cards.filter((c) => shop.stock.has(c.id)).length;
  const reload = () => setRev((r) => r + 1);
  const go = (to: number) => { const n = Math.max(0, Math.min(views - 1, to)); setDir(n >= v ? "next" : "prev"); setView(n); };
  const viewOfPage = (p: number) => Math.floor((p + 1) / perView); // page index (0-based) → view
  const firstPageInView = Math.max(0, v * perView - 1); // 0-based page index shown in this view
  const saveOpts = async (patch: Partial<Opts>) => {
    const next = { ...opts, ...patch };
    setOptsLocal(next);
    if (supabase) await updateBinder(supabase, binder.id, { options: next }).catch(() => undefined);
  };
  const setGrid = async (c: number, r: number) => {
    if (!supabase) return;
    await updateBinder(supabase, binder.id, { cols: c, slots: c * r });
    setView(0);
    reload();
  };

  /** Put a card into a slot; a card already there takes the old slot (swap). Saved to the account. */
  const placeCard = async (id: number, slot: number) => {
    const c = cards.find((x) => x.id === id);
    if (!c || !supabase || slot < 0) return;
    const from = posOf(c);
    if (from === slot) return;
    const other = bySlot.get(slot);
    setMoved((m) => { const n = new Map(m); n.set(id, slot); if (other) n.set(other.id, from); return n; });
    setBusy(true);
    try {
      const r1 = await supabase.from("binder_cards").update({ position: slot }).match({ binder_id: binder.id, card_id: id });
      if (r1.error) throw r1.error;
      if (other) {
        const r2 = await supabase.from("binder_cards").update({ position: from }).match({ binder_id: binder.id, card_id: other.id });
        if (r2.error) throw r2.error;
      }
      reload();
    } catch {
      setMoved(new Map());
      reload();
    } finally {
      setBusy(false);
    }
  };
  placeRef.current = placeCard;
  goRef.current = (d) => go(v + d);
  const startDrag = (e: React.PointerEvent, c: BinderCard) => {
    if (!custom || e.button !== 0) return;
    if (e.pointerType !== "mouse" && !reorder) return; // touch: only in "move cards" mode, so scrolling still works
    dragRef.current = { id: c.id, img: c.image_small ?? c.image_large, sx: e.clientX, sy: e.clientY, started: false, pointer: e.pointerType, over: null };
  };

  // Move mode: a card is "in the hand" (pick). The next click on any slot puts it there – an occupied slot swaps.
  const startMove = (c: BinderCard, toPage?: number) => {
    setPick(c.id);
    setOpen(null);
    if (toPage != null && toPage >= 0) {
      // Not clamped by go(): picking a card up adds a free page at the end, which exists from the next render on.
      const target = viewOfPage(toPage);
      if (target !== v) { setDir(target > v ? "next" : "prev"); setView(target); }
    }
  };
  const dropAt = async (slot: number) => {
    const id = pick;
    setPick(null);
    if (id != null) await placeCard(id, slot);
  };
  const clickCard = async (c: BinderCard) => {
    if (justDragged.current) return;
    if (pick != null) return pick === c.id ? setPick(null) : dropAt(posOf(c));
    if (reorder && custom) return setPick(c.id);
    setOpen(c.id);
  };

  const findHits = find && find.trim().length >= 2 ? shown.filter((c) => [c.name, localName(c, lang), c.number ?? ""].some((s) => s.toLowerCase().includes(find.trim().toLowerCase()))) : [];

  const sheet = (s: number) => {
    if (s === 0) return <Cover binder={binder} cards={cards.length} owned={owned} inShop={inShop} />;
    const p = s - 1;
    const start = p * per;
    return (
      <div className="flex h-full flex-col p-2.5 sm:p-3.5">
        <div className="grid flex-1 content-start gap-1.5 sm:gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: per }, (_, i) => {
            const slot = start + i;
            const c = bySlot.get(slot);
            if (!c) {
              if (custom && pick != null) {
                return (
                  <button key={`e${i}`} data-slot={slot} onClick={() => dropAt(slot)} aria-label={t("binder.placeHere", { n: slot + 1 })} className="grid aspect-[63/88] place-items-center rounded-[4.5%/3.2%] border-2 border-dashed border-[#facc15]/60 text-[#facc15] transition hover:bg-[#facc15]/10">
                    <LuMapPin className="size-5" />
                  </button>
                );
              }
              return <EmptyPocket key={`e${i}`} slot={custom ? slot : undefined} over={drag?.over === slot} onAdd={custom && !drag && slot === firstFree ? () => !justDragged.current && setAdding(true) : undefined} />;
            }
            const qty = my.ownedQty(c.id);
            return (
              <div key={c.id} className="group/pocket relative grid">
              <Pocket
                slot={slot}
                onDragStart={custom ? startDrag : undefined}
                dragging={drag?.id === c.id}
                over={drag != null && drag.over === slot && drag.id !== c.id}
                touchMove={custom && reorder}
                card={c}
                owned={qty}
                wanted={my.wants.has(c.id)}
                missing={!custom && my.signedIn && qty === 0}
                price={shop.stock.get(c.id)?.minCents ?? null}
                opts={opts}
                picked={pick === c.id || findHits[0]?.id === c.id}
                onClick={() => clickCard(c)}
              />
              {/* Move to the previous/next page: picks the card up and turns the page – then click the slot. */}
              {custom && pick == null && !drag && (
                <span className="pointer-events-none absolute inset-x-[4%] bottom-[16%] flex justify-between opacity-0 transition group-hover/pocket:opacity-100 group-focus-within/pocket:opacity-100">
                  {p > 0 ? (
                    <button onClick={() => startMove(c, p - 1)} aria-label={t("binder.movePrevPage", { name: localName(c, lang) })} className="pointer-events-auto grid size-7 place-items-center rounded-full bg-[#0b0a16]/85 text-white shadow hover:bg-brand"><LuArrowLeft className="size-4" /></button>
                  ) : <span />}
                  <button onClick={() => startMove(c, p + 1)} aria-label={t("binder.moveNextPage", { name: localName(c, lang) })} className="pointer-events-auto grid size-7 place-items-center rounded-full bg-[#0b0a16]/85 text-white shadow hover:bg-brand"><LuArrowRight className="size-4" /></button>
                </span>
              )}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-center text-[10.5px] font-semibold text-white/40">{t("binder.page", { n: p + 1 })}</p>
      </div>
    );
  };

  // ─── Card preview ─────────────────────────────────────────────
  const card = open != null ? cards.find((c) => c.id === open) ?? null : null;
  const cardSlot = card ? posOf(card) : -1;
  // Keyboard/screen-reader alternative to dragging: one slot left/right (swaps), or the first free slot of a page.
  const freeOnPage = (p: number) => { for (let i = p * per; i < (p + 1) * per; i++) if (!bySlot.has(i)) return i; return -1; };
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
  const items = card ? my.items.filter((i) => i.card_id === card.id) : [];
  const setOf = card ? (binder.kind === "set" ? binder.set : card.set) : null;
  const origLang = card ? (typeof card.details?.orig_lang === "string" ? (card.details.orig_lang as string) : setOf?.region === "as" ? setOf.lang : null) : null;
  const offer = card ? shop.stock.get(card.id) : undefined;
  const cardLangs = card ? cardLanguages(card.game, setOf?.region, setOf?.lang) : [];
  const pickedLang = cardLangs.includes(cardLang) ? cardLang : cardLangs.includes(lang) ? lang : cardLangs[0] ?? "";

  const tool = (label: string, Icon: typeof LuPlus, onClick: () => void, active = false, show = true) =>
    show && (
      <button key={label} onClick={onClick} title={label} aria-label={label} aria-pressed={active} className={cn("grid size-10 place-items-center rounded-[9px] transition", active ? "bg-brand text-white" : "text-white/70 hover:bg-white/10 hover:text-white")}>
        <Icon className="size-[18px]" />
      </button>
    );
  const toggleRow = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1.5 text-[13px]">
      {label}
      <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)} className={cn("relative h-5 w-9 shrink-0 rounded-full transition", value ? "bg-brand" : "bg-line")}>
        <span className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow transition-all", value ? "left-[18px]" : "left-0.5")} />
      </button>
    </label>
  );

  return (
    <div className="bg-[#0f0e1a] text-white">
      <div className="mx-auto max-w-[1600px] px-3 py-4 sm:px-5 md:py-6">
        <nav className="flex items-center gap-1.5 text-[13px] text-white/55" aria-label="Breadcrumb">
          <Link to="/binder" className="hover:text-white">{t("binder.title")}</Link> <LuChevronRight className="size-3.5" /> <span className="truncate text-white">{binder.name}</span>
        </nav>

        <div className={cn("mt-3 grid gap-4", panel ? "lg:grid-cols-[52px_1fr_300px]" : "lg:grid-cols-[52px_1fr]")}>
          {/* Tools */}
          <div className="flex gap-1 self-start rounded-[12px] border border-white/10 bg-white/[0.04] p-1.5 lg:sticky lg:top-[130px] lg:flex-col">
            {tool(t("binder.addCards"), LuPlus, () => setAdding(true), adding, custom)}
            {tool(t("binder.reorder"), LuArrowLeftRight, () => { setReorder((r) => !r); setPick(null); }, reorder, custom)}
            {tool(t("binder.searchIn"), LuSearch, () => setFind((f) => (f == null ? "" : null)), find != null)}
            {tool(t("binder.overview"), LuLayoutGrid, () => go(0))}
            <span className="flex-1" />
            {tool(panel ? t("binder.hidePanel") : t("binder.showPanel"), panel ? LuPanelRightClose : LuPanelRightOpen, () => setPanel((p) => !p))}
          </div>

          {/* Binder */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button disabled={v === 0} onClick={() => go(0)} aria-label={t("binder.first")} className="grid size-9 place-items-center rounded-[8px] border border-white/10 hover:bg-white/10 disabled:opacity-30"><LuChevronsLeft className="size-4" /></button>
              <button disabled={v === 0} onClick={() => go(v - 1)} aria-label={t("binder.prev")} className="grid size-9 place-items-center rounded-[8px] border border-white/10 hover:bg-white/10 disabled:opacity-30"><LuChevronLeft className="size-4" /></button>
              <select value={v} onChange={(e) => go(Number(e.target.value))} aria-label={t("binder.jump")} className="h-9 rounded-[8px] border border-white/10 bg-[#1a1830] px-2.5 text-[13px] font-semibold text-white">
                {Array.from({ length: views }, (_, i) => {
                  const a = i * perView, b = Math.min(sheets - 1, a + perView - 1);
                  const label = (s: number) => (s === 0 ? t("binder.coverShort") : String(s));
                  return <option key={i} value={i}>{a === b ? label(a) : `${label(a)}–${label(b)}`} / {pages}</option>;
                })}
              </select>
              <button disabled={v >= views - 1} onClick={() => go(v + 1)} aria-label={t("binder.next")} className="grid size-9 place-items-center rounded-[8px] border border-white/10 hover:bg-white/10 disabled:opacity-30"><LuChevronRight className="size-4" /></button>
              <button disabled={v >= views - 1} onClick={() => go(views - 1)} aria-label={t("binder.last")} className="grid size-9 place-items-center rounded-[8px] border border-white/10 hover:bg-white/10 disabled:opacity-30"><LuChevronsRight className="size-4" /></button>
            </div>

            {find != null && (
              <div className="mx-auto mt-3 flex max-w-[480px] items-center gap-2">
                <label className="relative flex-1">
                  <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-white/40" />
                  <input autoFocus value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && findHits[0]) go(viewOfPage(Math.floor(posOf(findHits[0]) / per))); }} placeholder={t("binder.searchInPh")} className="h-10 w-full rounded-[8px] border border-white/15 bg-[#1a1830] pl-9 pr-3 text-[13.5px] text-white placeholder:text-white/40" />
                </label>
                {findHits.length > 0 && <button onClick={() => go(viewOfPage(Math.floor(posOf(findHits[0]) / per)))} className={button({ size: "sm" })}>{t("binder.goTo")}</button>}
                {find.trim().length >= 2 && <span className="text-[12px] text-white/60">{findHits.length ? t("binder.hitsN", { n: findHits.length }) : t("binder.noHits")}</span>}
              </div>
            )}
            {pick != null && (() => {
              const mc = cards.find((x) => x.id === pick);
              return (
                <div role="status" className="sticky top-[124px] z-20 mx-auto mt-3 flex max-w-[620px] items-center gap-3 rounded-[12px] border border-[#facc15]/50 bg-[#2a2410] px-3 py-2 text-[13px] text-[#fde68a] shadow-lg">
                  <CardImage src={mc?.image_small ?? null} alt="" fit="cover" className="h-12 w-9 shrink-0 rounded-[3px]" />
                  <span className="min-w-0 flex-1"><b className="block truncate text-white">{mc ? localName(mc, lang) : ""}</b>{t("binder.movingHint")}</span>
                  <button onClick={() => setPick(null)} className="rounded-[8px] border border-[#facc15]/40 px-2.5 py-1.5 font-semibold hover:bg-[#facc15]/10">{t("binder.cancel")}</button>
                </div>
              );
            })()}
            {reorder && pick == null && <p className="mt-3 text-center text-[13px] font-semibold text-[#facc15]">{t("binder.reorderHint1")}</p>}
            {custom && !reorder && cards.length > 1 && <p className="mt-3 hidden text-center text-[12px] text-white/45 lg:block">{t("binder.dragHint")}</p>}

            <div className="relative mt-4 flex items-center gap-2">
              <button data-turn="prev" disabled={v === 0} onClick={() => go(v - 1)} aria-label={t("binder.prev")} className="hidden size-10 shrink-0 place-items-center rounded-[10px] border border-white/10 hover:bg-white/10 disabled:opacity-20 sm:grid"><LuChevronLeft className="size-5" /></button>
              <section
                aria-label={binder.name}
                className="min-w-0 flex-1 touch-pan-y"
                onTouchStart={(e) => setTouchX(e.touches[0].clientX)}
                onTouchEnd={(e) => {
                  if (touchX == null) return;
                  const dx = e.changedTouches[0].clientX - touchX;
                  setTouchX(null);
                  if (Math.abs(dx) > 50) go(dx < 0 ? v + 1 : v - 1); // swipe to turn the page
                }}
              >
                <div key={`${v}-${perView}-${onlyMissing}-${cols}`} className={cn("grid gap-3", perView === 2 ? "grid-cols-2" : "grid-cols-1", dir === "next" ? "anim-next" : "anim-prev")}>
                  {Array.from({ length: perView }, (_, k) => v * perView + k).map((s) => (
                    <div key={s} className={cn("min-h-[300px] rounded-[12px] border border-white/10 bg-[#17152a] shadow-[0_20px_40px_-20px_rgba(0,0,0,0.8)]", s >= sheets && "opacity-0")}>
                      {s < sheets && sheet(s)}
                    </div>
                  ))}
                </div>
              </section>
              <button data-turn="next" disabled={v >= views - 1} onClick={() => go(v + 1)} aria-label={t("binder.next")} className="hidden size-10 shrink-0 place-items-center rounded-[10px] border border-white/10 hover:bg-white/10 disabled:opacity-20 sm:grid"><LuChevronRight className="size-5" /></button>
            </div>
            {my.error && <p className="mt-3 text-center text-[13px] text-[#fca5a5]">{t("db.saveError")}</p>}
            {busy && <p className="mt-2 flex justify-center"><LuLoaderCircle className="size-5 animate-spin text-white/60" /></p>}
          </div>

          {/* Side panel */}
          {panel && (
            <aside className="space-y-4 self-start rounded-[12px] border border-white/10 bg-[#17152a] p-4 text-white lg:sticky lg:top-[130px]">
              <div>
                {editing ? (
                  <span className="flex items-center gap-2">
                    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label={t("binder.name")} className="h-10 min-w-0 flex-1 rounded-[8px] border border-white/15 bg-[#0f0e1a] px-2.5 text-[15px] font-bold text-white" />
                    <button onClick={saveName} className={button({ size: "sm" })}>{t("binder.save")}</button>
                  </span>
                ) : (
                  <h1 className="flex items-start justify-between gap-2 text-[19px] font-extrabold leading-tight">
                    {binder.name}
                    <button onClick={() => { setName(binder.name); setEditing(true); }} aria-label={t("binder.rename")} className="grid size-8 shrink-0 place-items-center rounded-[7px] text-white/50 hover:bg-white/10 hover:text-white"><LuPencil className="size-4" /></button>
                  </h1>
                )}
                {binder.kind === "set" && binder.set && <Link to={`/karten/set/${binder.set.id}`} className="mt-1 inline-flex items-center gap-1 text-[12.5px] text-white/60 hover:text-white"><LuBookOpen className="size-3.5" /> {localName(binder.set, lang)}</Link>}
              </div>

              <section>
                <p className="text-[11px] font-bold uppercase tracking-wide text-white/45">{t("binder.overviewTitle")}</p>
                {binder.kind !== "custom" ? (
                  <>
                    <p className="mt-2 flex justify-between text-[13px]"><span>{t("binder.ownedOf", { a: owned, b: cards.length })}</span><b>{cards.length ? Math.round((owned / cards.length) * 100) : 0}%</b></p>
                    <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-brand transition-[width]" style={{ width: `${cards.length ? (owned / cards.length) * 100 : 0}%` }} /></span>
                    <div className="mt-2">{toggleRow(t("binder.onlyMissing"), onlyMissing, (x) => { setOnlyMissing(x); setView(0); })}</div>
                  </>
                ) : <p className="mt-2 text-[13px]">{t("binder.cardsN", { n: cards.length })}</p>}
                <p className="mt-1 text-[12.5px] text-[#86efac]">{t("binder.inShopN", { n: inShop })}</p>
              </section>

              <section>
                <p className="text-[11px] font-bold uppercase tracking-wide text-white/45">{t("binder.gridSize")}</p>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {GRIDS.map(([c, r]) => (
                    <button key={`${c}x${r}`} onClick={() => setGrid(c, r)} aria-pressed={cols === c && per === c * r} className={cn("h-8 rounded-[7px] border text-[12.5px] font-semibold", cols === c && per === c * r ? "border-brand bg-brand/20 text-white" : "border-white/10 text-white/70 hover:bg-white/10")}>{c}×{r}</button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11.5px] text-white/45">{t("binder.perPage", { n: per })}</p>
              </section>

              <section>
                <p className="text-[11px] font-bold uppercase tracking-wide text-white/45">{t("binder.display")}</p>
                <div className="mt-1">
                  {binder.kind !== "custom" && toggleRow(t("binder.dimMissing"), opts.dim_missing, (x) => saveOpts({ dim_missing: x }))}
                  {binder.kind !== "custom" && toggleRow(t("binder.showBadge"), opts.show_badge, (x) => saveOpts({ show_badge: x }))}
                  {toggleRow(t("binder.showPrices"), opts.show_prices, (x) => saveOpts({ show_prices: x }))}
                </div>
              </section>

              <button onClick={del} className="flex items-center gap-2 text-[13px] font-semibold text-[#fca5a5] hover:underline"><LuTrash2 className="size-4" /> {t("binder.delete")}</button>
            </aside>
          )}
        </div>
      </div>

      {drag && (
        <div className="pointer-events-none fixed z-[80] w-[90px] -translate-x-1/2 -translate-y-1/2 rotate-[-4deg] overflow-hidden rounded-[6px] shadow-[0_16px_30px_-8px_rgba(0,0,0,0.7)] ring-2 ring-[#86efac]" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <CardImage src={drag.img} alt="" fit="cover" className="aspect-[63/88]" />
        </div>
      )}
      <p className="sr-only" aria-live="polite">{drag ? t("binder.dragging") : ""}</p>

      {adding && custom && (
        <AddCards binderId={binder.id} existing={new Set(ids)} pageStart={firstPageInView * per} onAdded={reload} onClose={() => setAdding(false)} />
      )}

      {/* Card preview – above the binder, the page stays where it is */}
      {card && (
        <div role="dialog" aria-modal="true" aria-label={localName(card, lang)} className="fixed inset-0 z-[70] grid place-items-center bg-[#0b0a16]/70 p-3 text-ink backdrop-blur-[2px]" onClick={() => setOpen(null)}>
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
                      <li key={`${i.condition}-${i.foil}-${i.lang}`} className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="flex items-center gap-1.5 font-semibold">{i.lang ? <LangFlag code={i.lang} /> : <span className="font-normal text-faint">{t("coll.langUnknown")}</span>} {i.condition}{i.foil ? ` · ${t("db.foil")}` : ""}</span>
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
                  {cardLangs.length > 1 && (
                    <select value={pickedLang} onChange={(e) => setCardLang(e.target.value)} aria-label={t("coll.cardLanguage")} className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]">
                      {cardLangs.map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
                    </select>
                  )}
                  <select value={cond} onChange={(e) => setCond(e.target.value as Condition)} aria-label={t("db.condition")} className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]">
                    {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <button
                    onClick={() => {
                      const cur = items.find((i) => i.condition === cond && !i.foil && (i.lang ?? "") === pickedLang);
                      my.save({ card_id: card.id, condition: cond, foil: false, lang: pickedLang, quantity: (cur?.quantity ?? 0) + 1 });
                    }}
                    className={button({ variant: "outline", size: "sm" })}
                  >
                    <LuPlus className="size-4" /> {t("binder.have")}
                  </button>
                  <button onClick={() => my.toggleWant(card.id)} aria-pressed={my.wants.has(card.id)} className={cn(button({ variant: "outline", size: "sm" }), my.wants.has(card.id) && "border-brand/50 text-brand")}>
                    <LuHeart className={cn("size-4", my.wants.has(card.id) && "fill-brand")} /> {t("binder.want")}
                  </button>
                </div>
                <Link to="/zustaende" className="mt-2 inline-block text-[12px] font-semibold text-brand hover:underline">{t("cond.whichMine")}</Link>
              </div>

              {offer && (
                <Link to={`/karten/karte/${card.id}`} className="mt-3 flex items-center gap-2 rounded-[10px] bg-ok/12 px-3 py-2 text-[13px] font-bold text-ok hover:bg-ok/20">
                  <LuShoppingBag className="size-4" /> {t("wish.inShop", { price: formatPrice(offer.minCents, lang) })}
                </Link>
              )}

              {custom && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
                  <button disabled={busy} onClick={() => startMove(card)} className={button({ variant: "outline", size: "sm" })}><LuMove className="size-4" /> {t("binder.moveCard")}</button>
                  <button disabled={busy || cardSlot <= 0} onClick={() => card && placeCard(card.id, cardSlot - 1)} aria-label={t("binder.moveLeft")} className={button({ variant: "ghost", size: "sm" })}><LuArrowLeft className="size-4" /></button>
                  <button disabled={busy} onClick={() => card && placeCard(card.id, cardSlot + 1)} aria-label={t("binder.moveRight")} className={button({ variant: "ghost", size: "sm" })}><LuArrowRight className="size-4" /></button>
                  <label className="flex items-center gap-1.5">
                    {t("binder.moveToPage")}
                    <select value={Math.floor(cardSlot / per)} disabled={busy} onChange={(e) => { const f = freeOnPage(Number(e.target.value)); if (card && f >= 0) placeCard(card.id, f); }} className="h-9 rounded-[8px] border border-line bg-surface px-2">
                      {Array.from({ length: Math.max(1, Math.ceil((maxPos + 2) / per)) }, (_, p) => {
                        const full = p !== Math.floor(cardSlot / per) && freeOnPage(p) < 0;
                        return <option key={p} value={p} disabled={full}>{t("binder.page", { n: p + 1 })}{full ? ` (${t("binder.full")})` : ""}</option>;
                      })}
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
