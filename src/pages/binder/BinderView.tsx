// Binder editor: left tools, binder pages in the middle, settings on the right (drawers on small screens).
// All edits change a draft; "Save" writes everything in one transaction, "Revert" returns to the last save.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  LuPlus, LuLayers, LuInbox, LuSearch, LuArrowLeftRight, LuPalette, LuPrinter, LuTrash2, LuChevronLeft, LuChevronRight, LuChevronsLeft, LuChevronsRight,
  LuListX, LuLock, LuLockOpen, LuEllipsisVertical, LuPencil, LuSave, LuUndo2, LuLoaderCircle, LuSettings2, LuX, LuRotateCw, LuEyeOff, LuEye, LuMove,
  LuExternalLink, LuCheck, LuImage, LuHistory, LuChartPie, LuLayoutGrid, LuSparkles, LuArrowDownUp, LuFiles, LuCircleAlert,
} from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { Link } from "../../lib/router";
import { formatPrice } from "../../lib/format";
import { cn } from "../../lib/cn";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { useDismiss } from "../../components/ui/useDismiss";
import { COLORS, GRIDS3, ORGANIZE, pageOf, variantsOf, type BinderColor, type CardInfo, type Draft, type Organize, type Slot, type Variant } from "../../data/binder3";
import * as Ops from "../../data/binderOps";
import { useBinderEditor } from "./useBinderEditor";
import { supabase } from "../../lib/supabase";
import { findPokemon } from "../../data/binders";
import { useTray } from "./useTray";
import { Confirm, Dialog, Section, Switch, useRelTime } from "./ui";
import { AddCards3, type AddTab, type PlaceResult } from "./AddCards3";

const TURN_MS = 1500; // hold a dragged card over the arrow this long to turn the page

function useWide() {
  const q = "(min-width: 1024px)";
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export function BinderView({ id }: { id: string }) {
  const { t } = useI18n();
  const { user, ready } = useAuth();
  if (!ready) return <div className="container-x py-16"><div className="h-[60vh] animate-pulse rounded-tile bg-sunken" /></div>;
  if (!user) return <div className="container-x py-16"><StateNotice kind="empty" title={t("bnd.loginTitle")} text={t("bnd.loginText")} action={<ButtonLink to="/konto">{t("bnd.login")}</ButtonLink>} /></div>;
  return <Editor id={id} />;
}

function Editor({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const ed = useBinderEditor(id);
  const tray = useTray();
  const wide = useWide();
  const perView = wide ? 2 : 1;
  const [view, setView] = useState(0);
  const [curPage, setCurPage] = useState(0);
  const [panel, setPanel] = useState(false); // right panel drawer on small screens
  const [addTab, setAddTab] = useState<AddTab | null>(null);
  const [search, setSearch] = useState(false);
  const [reorder, setReorder] = useState(false);
  const [pick, setPick] = useState<number | null>(null); // tap-to-move: position of the card in the hand
  const [open, setOpen] = useState<number | null>(null); // card dialog: position
  const [flash, setFlash] = useState<number | null>(null);
  const [note, setNote] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  // Removal mode: its own state – normal clicks, reorder and adding never select cards for removal,
  // and leaving the mode always forgets the selection.
  const [removeMode, setRemoveMode] = useState(false);
  const [removeSel, setRemoveSel] = useState<Set<number>>(new Set());
  const [removing, setRemoving] = useState(false);
  const exitRemove = () => { setRemoveMode(false); setRemoveSel(new Set()); };
  const [ask, setAsk] = useState<null | { kind: "removeSel" } | { kind: "clear" } | { kind: "revert" } | { kind: "grid"; cols: number; slots: number } | { kind: "organize"; key: Organize } | { kind: "pageFull"; run: (mode: "next" | "newPage") => void }>(null);
  const [colorOpen, setColorOpen] = useState(false);
  const colorBtn = useRef<HTMLDivElement>(null);

  const d = ed.draft;
  const per = d?.slots ?? 9;
  const views = d ? (perView === 2 ? Math.ceil((d.pages + 1) / 2) : d.pages) : 1;
  const sides = (v: number) => (perView === 2 ? [2 * v - 1, 2 * v] : [v]);
  const viewOfPage = useCallback((p: number) => (perView === 2 ? Math.floor((p + 1) / 2) : p), [perView]);
  const go = useCallback((v: number) => {
    const n = Math.max(0, Math.min(views - 1, v));
    setView(n);
    const s = perView === 2 ? [2 * n - 1, 2 * n] : [n];
    setCurPage((c) => (s.includes(c) ? c : Math.max(0, s.find((x) => x >= 0) ?? 0)));
  }, [views, perView]);
  const goPage = useCallback((p: number) => { setCurPage(p); setView(viewOfPage(p)); }, [viewOfPage]);
  useEffect(() => { if (view > views - 1) setView(Math.max(0, views - 1)); }, [view, views]);
  useEffect(() => { setView(viewOfPage(curPage)); }, [perView]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (kind: "error" | "ok", text: string) => { setNote({ kind, text }); window.setTimeout(() => setNote((n) => (n?.text === text ? null : n)), 4000); };
  const opErr = (e: Ops.OpError) => say("error", t(`bnd.op.${e}`, { cards: ed.limits.binder_max_cards, pages: ed.limits.binder_max_pages }));
  const run = (r: Ops.OpResult, ev?: Parameters<typeof ed.change>[1]) => { if (!r.ok) { opErr(r.error); return false; } ed.change(r.draft, ev); return true; };

  // ─── Drag & drop (mouse always, touch in reorder mode) ─────────────────────
  const [drag, setDrag] = useState<{ pos: number; img: string | null; w: number; x: number; y: number; over: number | null; ok: boolean; turn: { dir: "prev" | "next"; start: number } | null } | null>(null);
  const beginRef = useRef<() => void>(() => {});
  const dragRef = useRef<{ hold?: number; pos: number; img: string | null; w: number; sx: number; sy: number; started: boolean; over: number | null; ok: boolean; turn: { dir: "prev" | "next"; start: number } | null } | null>(null);
  const justDragged = useRef(false);
  const draftRef = useRef(d);
  draftRef.current = d;
  const viewRef = useRef(view);
  viewRef.current = view;
  const goRef = useRef(go);
  goRef.current = go;
  const canMoveFrom = (dr: Draft, pos: number) => { const s = Ops.slotAt(dr, pos); return !!s && !s.locked && !Ops.pageLocked(dr, pageOf(pos, dr.slots)); };
  const canDropOn = (dr: Draft, pos: number) => { const s = Ops.slotAt(dr, pos); return !(s?.locked) && !Ops.pageLocked(dr, pageOf(pos, dr.slots)) && pos < Ops.capacity(dr); };

  const startDrag = (e: React.PointerEvent, s: Slot) => {
    // Mouse/pen: press and drag straight away. Touch: in Reorder mode straight away, otherwise hold the card a moment
    // (0.25 s) so the page can still be scrolled with a finger.
    if (removeMode || e.button !== 0 || !d || !canMoveFrom(d, s.pos)) return;
    const touchHold = e.pointerType === "touch" && !reorder;
    const ref = { pos: s.pos, img: ed.cards.get(s.card_id)?.image_large ?? ed.cards.get(s.card_id)?.image_small ?? null, w: (e.currentTarget as HTMLElement).getBoundingClientRect().width, sx: e.clientX, sy: e.clientY, started: false, over: null, ok: false, turn: null, x: e.clientX, y: e.clientY } as NonNullable<typeof dragRef.current> & { x: number; y: number };
    if (touchHold) ref.hold = window.setTimeout(() => { if (dragRef.current === ref) { navigator.vibrate?.(15); beginRef.current(); } }, 250);
    dragRef.current = ref;
  };
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const r = dragRef.current;
      if (r?.turn && Date.now() - r.turn.start >= TURN_MS) {
        goRef.current(viewRef.current + (r.turn.dir === "next" ? 1 : -1));
        r.turn = { ...r.turn, start: Date.now() }; // keep holding → next page after another 2 s
      }
      if (r?.started) setDrag({ pos: r.pos, img: r.img, w: r.w, x: (r as unknown as { x: number }).x, y: (r as unknown as { y: number }).y, over: r.over, ok: r.ok, turn: r.turn });
      raf = requestAnimationFrame(tick);
    };
    beginRef.current = () => {
      const r = dragRef.current;
      if (!r || r.started) return;
      r.started = true;
      raf = requestAnimationFrame(tick);
    };
    const move = (e: PointerEvent) => {
      const r = dragRef.current;
      if (!r) return;
      if (!r.started) {
        if (Math.hypot(e.clientX - r.sx, e.clientY - r.sy) < 6) return;
        if (r.hold) { window.clearTimeout(r.hold); dragRef.current = null; return; } // finger moved before the hold: it is a scroll
        beginRef.current();
      }
      e.preventDefault();
      Object.assign(r, { x: e.clientX, y: e.clientY });
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const turnEl = el?.closest("[data-turn]") as HTMLElement | null;
      const slotEl = el?.closest("[data-pos]") as HTMLElement | null;
      if (turnEl) {
        const dir = turnEl.dataset.turn as "prev" | "next";
        if (!r.turn || r.turn.dir !== dir) r.turn = { dir, start: Date.now() };
      } else r.turn = null;
      r.over = slotEl ? Number(slotEl.dataset.pos) : null;
      r.ok = r.over != null && !!draftRef.current && canDropOn(draftRef.current, r.over);
    };
    const up = () => {
      const r = dragRef.current;
      dragRef.current = null;
      if (r?.hold) window.clearTimeout(r.hold);
      cancelAnimationFrame(raf);
      if (!r?.started) return;
      justDragged.current = true;
      window.setTimeout(() => { justDragged.current = false; }, 50);
      setDrag(null);
      const dr = draftRef.current;
      if (dr && r.over != null && r.over !== r.pos) {
        const target = Ops.slotAt(dr, r.over);
        const res = Ops.moveCard(dr, r.pos, r.over);
        if (!res.ok) opErr(res.error);
        else ed.change(res.draft, { action: "card_moved", detail: { from: r.pos, to: r.over, swap: !!target } });
      }
    };
    // While a card is dragged with a finger, the page must not scroll.
    const noScroll = (e: TouchEvent) => { if (dragRef.current?.started) e.preventDefault(); };
    document.addEventListener("touchmove", noScroll, { passive: false });
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => { document.removeEventListener("touchmove", noScroll); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); cancelAnimationFrame(raf); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setPick(null); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);

  if (ed.status === "loading" || (ed.status === "ok" && !d)) return <div className="container-x py-16"><div className="h-[60vh] animate-pulse rounded-tile bg-sunken" /></div>;
  if (ed.status === "missing") return <div className="container-x py-16"><StateNotice kind="empty" title={t("bnd.notFound")} action={<ButtonLink to="/binder">{t("bnd.backToList")}</ButtonLink>} /></div>;
  if (ed.status === "error" || !d || !ed.binder) return <div className="container-x py-16"><StateNotice kind="error" title={t("bnd.loadError")} action={<button onClick={ed.reload} className={button()}>{t("bnd.retry")}</button>} /></div>;

  const color = COLORS[d.color] ?? COLORS.theme;
  // Binder size follows the screen height: a whole page (rows × card height + page padding) fits into the
  // visible area below the header, so nobody has to scroll to see the bottom row. Cards keep their 63:88 shape.
  const rows = Math.max(1, Math.ceil(d.slots / Math.max(1, d.cols)));
  const spreadRatio = (perView * d.cols * 63) / (rows * 88);
  const spreadMax = `max(300px, calc((100dvh - 260px) * ${spreadRatio.toFixed(4)} + ${perView * 36}px))`;
  const cap = Ops.capacity(d);
  const missing = d.items.filter((s) => s.missing).length;
  const collected = d.items.length - missing;
  const pct = d.items.length ? Math.round((collected / d.items.length) * 100) : 0;
  const value = d.items.reduce((sum, s) => sum + (!s.missing ? ed.priceOf(s)?.price_cents ?? 0 : 0), 0);
  const priced = d.items.filter((s) => ed.priceOf(s)).length;
  const label = (p: number) => d.page_meta.find((m) => m.page === p)?.label ?? "";

  // ─── Actions ──────────────────────────────────────────────────────────────
  const clickSlot = (pos: number) => {
    if (justDragged.current) return;
    setCurPage(pageOf(pos, per));
    const s = Ops.slotAt(d, pos);
    if (removeMode) {
      if (!s) return;
      if (s.locked || Ops.pageLocked(d, pageOf(pos, per))) return opErr(s.locked ? "lockedCard" : "lockedPage");
      setRemoveSel((cur) => { const n = new Set(cur); if (n.has(pos)) n.delete(pos); else n.add(pos); return n; });
      return;
    }
    if (pick != null) {
      if (pick === pos) return setPick(null);
      const target = Ops.slotAt(d, pos);
      const res = Ops.moveCard(d, pick, pos);
      setPick(null);
      if (!res.ok) return opErr(res.error);
      return ed.change(res.draft, { action: "card_moved", detail: { from: pick, to: pos, swap: !!target } });
    }
    if (!s) return setAddTab("single");
    if (reorder) return canMoveFrom(d, pos) ? setPick(pos) : opErr(s.locked ? "lockedCard" : "lockedPage");
    setOpen(pos);
  };

  /** Place cards: "Add to current page" → only the current page (ask when full), else next free positions (new pages if needed). */
  /** Result of adding cards: saved, failed (binder unchanged, selection kept) or asked (a dialog takes over). */
  const savedMsg = (n: number) => say("ok", t("bnd.addedSaved", { n }));
  const commitAdd = async (next: Draft, evs: Parameters<typeof ed.change>[1], n: number, page: number): Promise<PlaceResult> => {
    const ok = await ed.commit(next, evs);
    if (!ok) { say("error", t("bnd.addFailed")); return { status: "failed" }; }
    goPage(page);
    savedMsg(n);
    return { status: "saved", n };
  };
  const place = async (list: Ops.NewCard[]): Promise<PlaceResult> => {
    const n = list.reduce((a, c) => a + c.qty, 0);
    if (!n) return { status: "failed" };
    ed.learn(list.map((c) => c.card));
    const evs = list.map((c) => ({ action: c.qty > 1 ? "qty_changed" : "card_added", detail: { card_id: c.card.id, name: c.card.name, qty: c.qty, variant: c.variant } }));
    if (d.options.add_current_page) {
      const r = Ops.placeCards(d, list, ed.limits, { onlyPage: curPage });
      if (r.ok) return commitAdd(r.draft, evs, n, curPage);
      if (r.error !== "noSpace") { opErr(r.error); return { status: "failed" }; }
      setAsk({
        kind: "pageFull",
        run: (mode) => {
          let base = d;
          const extra: { action: string; detail?: Record<string, unknown> }[] = [];
          if (mode === "newPage") {
            const ins = Ops.insertPageAfter(d, curPage, ed.limits);
            if (!ins.ok) return opErr(ins.error);
            base = ins.draft;
            extra.push({ action: "page_created", detail: { page: curPage + 2 } });
          }
          const r2 = Ops.placeCards(base, list, ed.limits, { fromPage: curPage + 1, grow: true });
          if (!r2.ok) return opErr(r2.error);
          void commitAdd(r2.draft, [...extra, ...evs], n, pageOf(r2.placed?.[0] ?? 0, per));
        },
      });
      return { status: "asked" };
    }
    const r = Ops.placeCards(d, list, ed.limits, { grow: true });
    if (!r.ok) { opErr(r.error); return { status: "failed" }; }
    const newPages = r.draft.pages - d.pages;
    return commitAdd(r.draft, [...evs, ...(newPages > 0 ? [{ action: "page_created", detail: { n: newPages } }] : [])], n, pageOf(r.placed?.[0] ?? 0, per));
  };

  const applySet = async (plan: Ops.SetPlan, placement: Ops.Placement, buffer: number, setName: string, lng: string): Promise<PlaceResult> => {
    ed.learn(plan.copies.map((c) => c.card));
    const r = Ops.applySet(d, plan, placement, buffer, lng, ed.limits);
    if (!r.ok) { opErr(r.error); return { status: "failed" }; }
    return commitAdd(r.draft, { action: "set_added", detail: { set: setName, cards: plan.copies.length, placement } }, plan.copies.length, placement === "end" ? Ops.lastUsedPage(d) + 1 + buffer : 0);
  };

  /** Remove exactly the selected cards (only binder positions – the card itself stays in the card database). */
  const removeSelected = async () => {
    const chosen = [...removeSel].filter((pos) => { const s = Ops.slotAt(d, pos); return s && !s.locked && !Ops.pageLocked(d, pageOf(pos, per)); });
    if (!chosen.length) return;
    const gone = new Set(chosen);
    const next = { ...d, items: d.items.filter((x) => !gone.has(x.pos)) };
    setRemoving(true);
    const ok = await ed.commit(next, chosen.map((pos) => ({ action: "card_removed", detail: { pos, card_id: Ops.slotAt(d, pos)?.card_id } })));
    setRemoving(false);
    setAsk(null);
    if (!ok) return say("error", t("bnd.removeFailed"));
    exitRemove();
    say("ok", t(chosen.length === 1 ? "bnd.removedOne" : "bnd.removedN", { n: chosen.length }));
  };

  const slotCard = open != null ? Ops.slotAt(d, open) : undefined;
  const pageOptions = Array.from({ length: d.pages }, (_, p) => p);

  return (
    <div className="bg-night text-white">
      {/* Save bar */}
      <div className="sticky top-[104px] z-30 border-b border-white/10 bg-night/95 backdrop-blur md:top-[124px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-5 lg:px-6">
          <Link to="/binder" className="text-[13px] text-white/60 hover:text-white">{t("bnd.myBinders")}</Link>
          <LuChevronRight className="size-3.5 text-white/30" />
          <h1 className="min-w-0 truncate text-[15px] font-bold">{d.name}</h1>
          <span className="ml-auto flex items-center gap-2">
            {ed.saveMsg && (
              <span role="status" className={cn("flex items-center gap-1.5 text-[12.5px]", ed.saveMsg.kind === "ok" ? "text-ok-soft" : "text-sale-soft")}>
                {ed.saveMsg.kind === "ok" ? <LuCheck className="size-4" /> : <LuCircleAlert className="size-4" />}{t(ed.saveMsg.key)}
                {ed.saveMsg.key === "bnd.errConflict" && <button onClick={ed.reload} className="underline">{t("bnd.reload")}</button>}
              </span>
            )}
            {ed.dirty && !ed.saving && <span className="flex items-center gap-1.5 rounded-full bg-low/15 px-2.5 py-1 text-[12px] font-semibold text-low-soft"><span className="size-1.5 rounded-full bg-low" />{t("bnd.unsaved")}</span>}
            <button disabled={!ed.dirty || ed.saving} onClick={() => setAsk({ kind: "revert" })} className="flex h-9 items-center gap-1.5 rounded-[8px] border border-white/15 px-3 text-[13px] font-semibold hover:bg-white/10 disabled:opacity-40"><LuUndo2 className="size-4" />{t("bnd.revert")}</button>
            <button disabled={!ed.dirty || ed.saving} onClick={ed.save} className="flex h-9 items-center gap-1.5 rounded-[8px] bg-brand px-3.5 text-[13px] font-semibold hover:bg-brand-hover disabled:opacity-40">
              {ed.saving ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuSave className="size-4" />}{ed.saving ? t("bnd.saving") : t("bnd.save")}
            </button>
            <button onClick={() => setPanel(true)} className="grid size-9 place-items-center rounded-[8px] border border-white/15 lg:hidden" aria-label={t("bnd.settings")}><LuSettings2 className="size-4" /></button>
          </span>
        </div>
        {ed.restore && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 bg-low/15 px-5 py-2 text-[13px] text-low-soft">
            <LuCircleAlert className="size-4" />{t("bnd.restoreText")}
            <button onClick={ed.applyRestore} className="rounded-[6px] bg-low px-2.5 py-1 font-semibold text-night">{t("bnd.restore")}</button>
            <button onClick={ed.dropRestore} className="rounded-[6px] border border-low/40 px-2.5 py-1">{t("bnd.discard")}</button>
          </div>
        )}
      </div>

      <div className="grid gap-5 px-2 py-4 sm:px-4 lg:grid-cols-[76px_1fr_380px] lg:pl-6 lg:pr-0">
        {/* Left tools */}
        <nav aria-label={t("bnd.tools")} className="no-scrollbar flex gap-1 overflow-x-auto rounded-[12px] border border-white/10 bg-white/[0.03] p-1.5 lg:sticky lg:top-[190px] lg:flex-col lg:self-start lg:overflow-visible">
          <Tool icon={<LuPlus />} label={t("bnd.addCards")} onClick={() => { exitRemove(); setAddTab("single"); }} primary />
          <Tool icon={<LuLayers />} label={t("bnd.sets")} onClick={() => setAddTab("sets")} />
          <Tool icon={<LuInbox />} label={t("bnd.tray")} onClick={() => setAddTab("tray")} badge={tray.count || undefined} />
          <Tool icon={<LuSearch />} label={t("bnd.searchBinder")} onClick={() => setSearch((v) => !v)} active={search} />
          <Tool icon={<LuArrowLeftRight />} label={t("bnd.reorder")} onClick={() => { exitRemove(); setReorder((v) => !v); setPick(null); }} active={reorder} />
          <Tool icon={<LuListX />} label={t("bnd.removeMode")} onClick={() => { if (removeMode) exitRemove(); else { setRemoveMode(true); setReorder(false); setPick(null); } }} active={removeMode} danger />
          <div ref={colorBtn} className="relative">
            <Tool icon={<LuPalette />} label={t("bnd.color")} onClick={() => setColorOpen((v) => !v)} active={colorOpen} />
          </div>
          {colorOpen && <ColorPop anchor={colorBtn} value={d.color} busy={ed.colorBusy} onClose={() => setColorOpen(false)} onPick={(c) => ed.setColor(c)} />}
          <Tool icon={<LuPrinter />} label={t("bnd.exportPdf")} onClick={() => (ed.dirty ? say("error", t("bnd.saveBeforePrint")) : window.open(`#/binder/${id}/print`, "_blank"))} />
          <Tool icon={<LuTrash2 />} label={t("bnd.clear")} onClick={() => setAsk({ kind: "clear" })} danger />
        </nav>

        {/* Center */}
        <div className="min-w-0">
          <PageBar
            view={view} views={views} go={go} curPage={curPage} pages={pageOptions} label={label} goPage={goPage}
            onAddPage={() => { if (run(Ops.addPage(d, ed.limits), { action: "page_created", detail: { page: d.pages + 1 } })) goPage(d.pages); }}
          />
          {removeMode && (
            <div role="status" className="mx-auto mt-3 flex max-w-[720px] flex-wrap items-center gap-3 rounded-[10px] border border-sale-soft/60 bg-sale/25 px-3 py-2 text-[13px]">
              <LuListX className="size-4 shrink-0 text-sale-soft" />
              <span className="flex-1">{removeSel.size ? t("bnd.removeSelected", { n: removeSel.size }) : t("bnd.removeModeHint")}</span>
              {removeSel.size > 0 && <button onClick={() => setRemoveSel(new Set())} className="rounded-[7px] px-2 py-1 font-semibold text-white/80 hover:bg-white/10">{t("bnd.clearSel")}</button>}
              <button disabled={!removeSel.size} onClick={() => setAsk({ kind: "removeSel" })} className="rounded-[7px] bg-sale px-2.5 py-1 font-semibold text-white hover:bg-sale/85 disabled:opacity-40">{t("bnd.removeSelectedBtn", { n: removeSel.size })}</button>
              <button onClick={exitRemove} className="rounded-[7px] bg-white/10 px-2.5 py-1 font-semibold hover:bg-white/20">{t("bnd.cancel")}</button>
            </div>
          )}
          {reorder && (
            <div role="status" className="mx-auto mt-3 flex max-w-[720px] items-center gap-3 rounded-[10px] border border-brand/50 bg-brand/15 px-3 py-2 text-[13px]">
              <LuArrowLeftRight className="size-4 shrink-0 text-glow" />
              <span className="flex-1">{pick == null ? t("bnd.reorderOn") : t("bnd.reorderPicked")}</span>
              <button onClick={() => { setReorder(false); setPick(null); }} className="rounded-[7px] bg-white/10 px-2.5 py-1 font-semibold hover:bg-white/20">{t("bnd.reorderExit")}</button>
            </div>
          )}
          {pick != null && !reorder && (
            <div role="status" className="mx-auto mt-3 flex max-w-[720px] items-center gap-3 rounded-[10px] border border-brand/50 bg-brand/15 px-3 py-2 text-[13px]">
              <LuMove className="size-4 shrink-0" /><span className="flex-1">{t("bnd.reorderPicked")}</span>
              <button onClick={() => setPick(null)} className="rounded-[7px] bg-white/10 px-2.5 py-1 font-semibold">{t("bnd.cancel")}</button>
            </div>
          )}
          {note && <p role="status" className={cn("mx-auto mt-3 max-w-[720px] rounded-[10px] px-3 py-2 text-center text-[13px]", note.kind === "error" ? "bg-sale/50 text-sale-soft" : "bg-ok/50 text-ok-soft")}>{note.text}</p>}
          {search && <BinderSearch d={d} cards={ed.cards} onPick={(pos) => { goPage(pageOf(pos, per)); setFlash(pos); window.setTimeout(() => setFlash(null), 2400); }} onClose={() => setSearch(false)} />}

          <div className="relative mt-3 flex items-center justify-center gap-2 sm:gap-3">
            <TurnArrow dir="prev" disabled={view === 0} onClick={() => go(view - 1)} progress={drag?.turn?.dir === "prev" ? drag.turn : null} />
            <div className={cn("grid min-w-0 flex-1 gap-3", perView === 2 ? "grid-cols-2" : "grid-cols-1")} style={{ maxWidth: spreadMax }}>
              {sides(view).map((p) =>
                p < 0 ? (
                  <Cover key="cover" d={d} color={color} collected={collected} missing={missing} pct={pct} />
                ) : p >= d.pages ? (
                  <div key={`none${p}`} className="rounded-[14px] border border-dashed border-white/10" />
                ) : (
                  <PageSide
                    key={p} page={p} d={d} color={color} cards={ed.cards} current={p === curPage} label={label(p)} locked={Ops.pageLocked(d, p)}
                    onFocus={() => setCurPage(p)} drag={drag} pick={pick} flash={flash} reorder={reorder} priceOf={ed.priceOf} removing={removeMode ? removeSel : null}
                    onSlot={clickSlot} onDragStart={startDrag}
                    onRename={(lab) => ed.change(Ops.setPageMeta(d, p, { label: lab }), { action: "page_renamed", detail: { page: p + 1, label: lab } })}
                    onLock={(v) => ed.change(Ops.setPageMeta(d, p, { locked: v }), { action: v ? "page_locked" : "page_unlocked", detail: { page: p + 1 } })}
                    onInsertAfter={() => { if (run(Ops.insertPageAfter(d, p, ed.limits), { action: "page_created", detail: { page: p + 2 } })) goPage(p + 1); }}
                    onRemove={() => { const r = Ops.removeEmptyPage(d, p); if (r) ed.change(r, { action: "settings_changed", detail: { removedPage: p + 1 } }); else say("error", t("bnd.pageNotEmpty")); }}
                  />
                ),
              )}
            </div>
            <TurnArrow dir="next" disabled={view >= views - 1} onClick={() => go(view + 1)} progress={drag?.turn?.dir === "next" ? drag.turn : null} />
          </div>
          <p className="mt-3 hidden text-center text-[12px] text-white/40 lg:block">{t("bnd.dragHint")}</p>
        </div>

        {/* Right panel (drawer on small screens) */}
        <aside className={cn("lg:sticky lg:top-[172px] lg:self-start", panel ? "fixed inset-0 z-[75] flex justify-end bg-black/60" : "hidden lg:block")} onClick={() => setPanel(false)}>
          <div className="no-scrollbar h-full w-[360px] max-w-[92vw] overflow-y-auto rounded-l-[18px] border-white/10 bg-night-2 px-5 py-3 text-[14.5px] lg:w-auto lg:border lg:border-r-0 lg:shadow-[-8px_0_30px_rgb(0_0_0/0.25)]" style={wide ? { height: "calc(100dvh - 180px)" } : undefined} onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setPanel(false)} className="ml-auto mt-1 grid size-9 place-items-center rounded-full hover:bg-white/10 lg:hidden" aria-label={t("bnd.close")}><LuX className="size-5" /></button>
            <SidePanel
              d={d} ed={ed} cap={cap} collected={collected} missing={missing} pct={pct} value={value} priced={priced} goPage={goPage}
              onGrid={(cols, slots) => setAsk({ kind: "grid", cols, slots })}
              onOrganize={(key) => (key === "custom" ? ed.change({ ...d, options: { ...d.options, organize: "custom" } }) : setAsk({ kind: "organize", key }))}
              run={run}
            />
            {/* Save at the very end of the panel too (like the top bar) */}
            <div className="-mx-4 mt-2 border-t border-white/10 px-4 pb-2 pt-3">
              {ed.dirty && <p className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-low-soft"><LuCircleAlert className="size-4" />{t("bnd.unsaved")}</p>}
              <div className="flex gap-2">
                <button disabled={!ed.dirty || ed.saving} onClick={ed.save} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-brand text-[13.5px] font-semibold text-on-brand hover:bg-brand-hover disabled:opacity-40">
                  {ed.saving ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuSave className="size-4" />}{ed.saving ? t("bnd.saving") : t("bnd.save")}
                </button>
                <button disabled={!ed.dirty || ed.saving} onClick={() => setAsk({ kind: "revert" })} aria-label={t("bnd.revert")} title={t("bnd.revert")} className="grid size-10 place-items-center rounded-[8px] border border-white/15 hover:bg-white/10 disabled:opacity-40"><LuUndo2 className="size-4" /></button>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {drag && (
        <div className="pointer-events-none fixed z-[90] -translate-x-1/2 -translate-y-1/2 rotate-[-3deg] opacity-75 drop-shadow-2xl" style={{ left: drag.x, top: drag.y, width: Math.min(260, Math.max(80, drag.w)) }}>
          <CardImage src={drag.img} alt="" fit="cover" className="aspect-[63/88] w-full rounded-[5px]" />
        </div>
      )}

      {addTab && (
        <AddCards3
          tab={addTab} setTab={setAddTab} onClose={() => setAddTab(null)} tray={tray} draft={d} limits={ed.limits} curPage={curPage}
          addCurrentPage={d.options.add_current_page}
          setAddCurrentPage={(v) => ed.change({ ...d, options: { ...d.options, add_current_page: v } })}
          onPlace={place} onApplySet={applySet}
        />
      )}

      {slotCard && (
        <CardDialog
          slot={slotCard} perPage={per} card={ed.cards.get(slotCard.card_id)} price={ed.priceOf(slotCard)} pageLocked={Ops.pageLocked(d, pageOf(slotCard.pos, per))}
          isCover={d.options.cover_pos === slotCard.pos} onClose={() => setOpen(null)}
          onPatch={(patch, ev) => { ed.change(Ops.updateSlot(d, slotCard.pos, patch), ev); }}
          onCover={(v) => ed.change({ ...d, options: { ...d.options, cover_pos: v ? slotCard.pos : null } }, { action: "settings_changed", detail: { cover: v } })}
          onMove={() => { setPick(slotCard.pos); setOpen(null); }}
          onRemove={() => { const c = ed.cards.get(slotCard.card_id); if (run(Ops.removeCard(d, slotCard.pos), { action: "card_removed", detail: { card_id: slotCard.card_id, name: c?.name, pos: slotCard.pos } })) setOpen(null); }}
        />
      )}

      {ask?.kind === "removeSel" && (
        <Confirm danger title={t("bnd.removeTitle", { n: removeSel.size })} text={t("bnd.removeText", { n: removeSel.size })} confirm={removing ? t("bnd.removing") : t("bnd.removeYes", { n: removeSel.size })}
          onNo={() => !removing && setAsk(null)} onYes={() => { if (!removing) void removeSelected(); }} />
      )}
      {ask?.kind === "clear" && (
        <Confirm danger title={t("bnd.clearTitle")} text={t("bnd.clearText")} confirm={t("bnd.clearYes")} onNo={() => setAsk(null)}
          onYes={() => { const r = Ops.clearBinder(d); ed.change(r.draft, { action: "cleared", detail: { removed: d.items.length - r.kept } }); setAsk(null); if (r.kept) say("ok", t("bnd.clearKept", { n: r.kept })); }} />
      )}
      {ask?.kind === "revert" && <Confirm title={t("bnd.revertTitle")} text={t("bnd.revertText")} confirm={t("bnd.revert")} onNo={() => setAsk(null)} onYes={() => { ed.revert(); setAsk(null); }} />}
      {ask?.kind === "grid" && (
        <Confirm title={t("bnd.gridTitle")} text={t("bnd.gridText", { n: ask.slots })} confirm={t("bnd.apply")} onNo={() => setAsk(null)}
          onYes={() => { run(Ops.changeGrid(d, ask.cols, ask.slots, ed.limits), { action: "grid_changed", detail: { grid: `${ask.cols}x${ask.slots / ask.cols}` } }); setAsk(null); }} />
      )}
      {ask?.kind === "organize" && (
        <Confirm title={t("bnd.organizeTitle")} text={t("bnd.organizeText", { by: t(`bnd.org.${ask.key}`) })} confirm={t("bnd.organizeYes")} onNo={() => setAsk(null)}
          onYes={() => {
            const next = Ops.organize(d, ask.key, ed.cards, (s) => ed.priceOf(s)?.price_cents ?? null);
            ed.change({ ...next, options: { ...next.options, organize: ask.key } }, { action: "sorted", detail: { by: ask.key } });
            setAsk(null);
          }} />
      )}
      {ask?.kind === "pageFull" && (
        <Dialog title={t("bnd.pageFullTitle", { page: curPage + 1 })} onClose={() => setAsk(null)} footer={<>
          <button onClick={() => setAsk(null)} className={button({ variant: "ghost", size: "sm" })}>{t("bnd.cancel")}</button>
          <button onClick={() => { ask.run("newPage"); setAsk(null); }} className={button({ variant: "outline", size: "sm" })}>{t("bnd.pageFullNew")}</button>
          <button onClick={() => { ask.run("next"); setAsk(null); }} className={button({ size: "sm" })}>{t("bnd.pageFullNext")}</button>
        </>}>
          <p className="text-muted">{t("bnd.pageFullText")}</p>
        </Dialog>
      )}
    </div>
  );
}

function Tool({ icon, label, onClick, active, primary, danger, badge }: { icon: ReactNode; label: string; onClick: () => void; active?: boolean; primary?: boolean; danger?: boolean; badge?: number }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} aria-pressed={active}
      className={cn("group relative flex shrink-0 flex-col items-center gap-1 rounded-[10px] px-2 py-2.5 text-[11.5px] font-semibold leading-tight text-white/70 transition hover:bg-white/10 hover:text-white lg:w-full [&_svg]:size-[22px]",
        primary && "bg-brand text-white hover:bg-brand-hover", active && "bg-white/15 text-white", danger && "text-sale-soft hover:bg-sale/40")}>
      {icon}<span className="max-w-[64px] text-center">{label}</span>
      {badge ? <span className="absolute right-1 top-1 min-w-4 rounded-full bg-low px-1 text-[10px] font-bold text-night">{badge}</span> : null}
    </button>
  );
}

/**
 * Binder colours. Drawn in a layer on top of the whole page (portal), so it can never end up behind the binder
 * or be cut off by the toolbar; positioned next to the colour button and kept inside the screen.
 */
function ColorPop({ anchor, value, busy, onPick, onClose }: { anchor: React.RefObject<HTMLDivElement | null>; value: BinderColor; busy: boolean; onPick: (c: BinderColor) => void; onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = useCallback(() => onClose(), [onClose]);
  useEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const w = 236, h = 168, gap = 8;
      const wide = window.innerWidth >= 1024;
      let left = wide ? r.right + gap : r.left;
      let top = wide ? r.top : r.bottom + gap;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [anchor]);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (ref.current?.contains(n) || anchor.current?.contains(n)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [anchor, close]);
  if (!pos) return null;
  return createPortal(
    <div ref={ref} role="dialog" aria-label={t("bnd.color")} style={{ top: pos.top, left: pos.left }} className="fixed z-[90] w-[236px] rounded-[12px] border border-white/15 bg-night-3 p-3 text-white shadow-[0_18px_40px_-10px_rgba(0,0,0,.6)]">
      <p className="mb-2 flex items-center justify-between text-[12.5px] font-semibold text-white/80">
        {t("bnd.color")}
        {busy && <LuLoaderCircle className="size-3.5 animate-spin" aria-label={t("bnd.saving")} />}
      </p>
      <div className="grid grid-cols-5 gap-2">
        {(Object.keys(COLORS) as BinderColor[]).map((c) => (
          <button key={c} onClick={() => onPick(c)} disabled={busy} title={t(`bnd.colors.${c}`)} aria-label={t(`bnd.colors.${c}`)} aria-pressed={value === c}
            className={cn("grid size-9 place-items-center rounded-full ring-1 ring-white/25 transition hover:scale-110 disabled:cursor-wait", value === c && "ring-[3px] ring-accent")} style={{ background: COLORS[c] }}>
            {value === c && <LuCheck className="size-4 text-white drop-shadow" />}
          </button>
        ))}
      </div>
      <p className="mt-2.5 text-[12px] text-white/60">{t(`bnd.colors.${value}`)} · {t("bnd.colorAuto")}</p>
    </div>,
    document.body,
  );
}

function PageBar({ view, views, go, curPage, pages, label, goPage, onAddPage }: { view: number; views: number; go: (v: number) => void; curPage: number; pages: number[]; label: (p: number) => string; goPage: (p: number) => void; onAddPage: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const list = pages.filter((p) => !q.trim() || String(p + 1) === q.trim() || label(p).toLowerCase().includes(q.trim().toLowerCase()));
  const nav = "grid size-9 place-items-center rounded-[8px] border border-white/15 hover:bg-white/10 disabled:opacity-30";
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      <button className={nav} disabled={view === 0} onClick={() => go(0)} aria-label={t("bnd.firstPage")}><LuChevronsLeft className="size-4" /></button>
      <button className={nav} disabled={view === 0} onClick={() => go(view - 1)} aria-label={t("bnd.prevPage")}><LuChevronLeft className="size-4" /></button>
      <div ref={ref} className="relative">
        <button onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} className="flex h-9 min-w-[170px] items-center justify-between gap-2 rounded-[8px] border border-white/15 bg-white/5 px-3 text-[13px] font-semibold">
          <span className="truncate">{t("bnd.pageN", { n: curPage + 1 })}{label(curPage) ? ` · ${label(curPage)}` : ""} <span className="font-normal text-white/50">/ {pages.length}</span></span>
          <LuChevronRight className={cn("size-4 transition", open ? "-rotate-90" : "rotate-90")} />
        </button>
        {open && (
          <div className="absolute left-1/2 top-full z-40 mt-1 w-[260px] -translate-x-1/2 rounded-[10px] border border-white/15 bg-night-3 p-2 shadow-xl">
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("bnd.pageSearch")} className="mb-1.5 h-9 w-full rounded-[7px] border border-white/15 bg-night px-2.5 text-[13px] text-white placeholder:text-white/40" />
            <ul role="listbox" className="max-h-[280px] overflow-y-auto">
              {list.map((p) => (
                <li key={p}>
                  <button role="option" aria-selected={p === curPage} onClick={() => { goPage(p); setOpen(false); setQ(""); }} className={cn("flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[13px] hover:bg-white/10", p === curPage && "bg-brand/30")}>
                    <span className="w-14 shrink-0 text-white/60">{t("bnd.pageN", { n: p + 1 })}</span><span className="truncate">{label(p)}</span>
                  </button>
                </li>
              ))}
              {!list.length && <li className="px-2.5 py-2 text-[12.5px] text-white/50">{t("bnd.noMatch")}</li>}
            </ul>
          </div>
        )}
      </div>
      <button className={nav} disabled={view >= views - 1} onClick={() => go(view + 1)} aria-label={t("bnd.nextPage")}><LuChevronRight className="size-4" /></button>
      <button className={nav} disabled={view >= views - 1} onClick={() => go(views - 1)} aria-label={t("bnd.lastPage")}><LuChevronsRight className="size-4" /></button>
      <button onClick={onAddPage} className="ml-1 flex h-9 items-center gap-1.5 rounded-[8px] border border-white/15 px-3 text-[13px] font-semibold hover:bg-white/10"><LuPlus className="size-4" />{t("bnd.addPage")}</button>
    </div>
  );
}

function TurnArrow({ dir, disabled, onClick, progress }: { dir: "prev" | "next"; disabled: boolean; onClick: () => void; progress: { start: number } | null }) {
  const { t } = useI18n();
  const pct = progress ? Math.min(1, (Date.now() - progress.start) / TURN_MS) : 0;
  return (
    <button data-turn={disabled ? undefined : dir} disabled={disabled} onClick={onClick} aria-label={dir === "prev" ? t("bnd.prevPage") : t("bnd.nextPage")}
      className={cn("relative grid size-10 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.06] text-white/70 transition hover:bg-white/15 hover:text-white disabled:opacity-20 sm:size-12", progress && "scale-110 border-glow bg-brand/30 text-white")}>
      {progress && (
        <svg className="absolute -inset-1 size-[calc(100%+8px)]" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="17" fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="3" />
          <circle cx="20" cy="20" r="17" fill="none" stroke="var(--color-glow)" strokeWidth="3" strokeDasharray={`${pct * 106.8} 106.8`} transform="rotate(-90 20 20)" />
        </svg>
      )}
      {dir === "prev" ? <LuChevronLeft className="size-6" /> : <LuChevronRight className="size-6" />}
    </button>
  );
}

function Cover({ d, color, collected, missing, pct }: { d: Draft; color: string; collected: number; missing: number; pct: number }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center rounded-[14px] border border-white/10 px-6 py-10 text-center shadow-[inset_0_0_80px_rgba(0,0,0,.35)]" style={{ background: color }}>
      <h2 className="text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">{d.name}</h2>
      {d.description && <p className="mt-2 max-w-[340px] text-[13.5px] text-white/70">{d.description}</p>}
      <p className="mt-4 flex gap-4 text-[13px] text-white/75"><span><b className="text-white">{d.items.length}</b> {t("bnd.cardsWord")}</span><span><b className="text-white">{d.pages}</b> {t("bnd.pagesWord")}</span></p>
      <div className="mt-5 w-full max-w-[260px]">
        <p className="flex justify-between text-[12px] font-semibold text-white/70"><span>{t("bnd.collectedOf", { a: collected, b: d.items.length })}</span><span>{pct}%</span></p>
        <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-black/30"><span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></span>
        {missing > 0 && <p className="mt-2 text-[12px] text-sale-soft">{t("bnd.missingN", { n: missing })}</p>}
      </div>
    </div>
  );
}

type DragState = { pos: number; over: number | null; ok: boolean } | null;
function PageSide(p: {
  page: number; d: Draft; color: string; cards: Map<number, CardInfo>; current: boolean; label: string; locked: boolean; drag: DragState; pick: number | null; flash: number | null; reorder: boolean;
  /** Removal mode: positions selected for removal (null = mode off). */
  removing?: Set<number> | null;
  priceOf: (s: Slot) => { price_cents: number } | null; onFocus: () => void; onSlot: (pos: number) => void; onDragStart: (e: React.PointerEvent, s: Slot) => void;
  onRename: (l: string) => void; onLock: (v: boolean) => void; onInsertAfter: () => void; onRemove: () => void;
}) {
  const { t, lang } = useI18n();
  const { d, page } = p;
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(p.label);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, menu, () => setMenu(false));
  useEffect(() => setVal(p.label), [p.label]);
  const commit = () => { setEditing(false); if (val.trim() !== p.label) p.onRename(val.trim().slice(0, 40)); };
  const start = page * d.slots;
  const bySlot = useMemo(() => new Map(d.items.filter((s) => s.pos >= start && s.pos < start + d.slots).map((s) => [s.pos, s])), [d.items, start, d.slots]);
  return (
    <section aria-label={t("bnd.pageN", { n: page + 1 })} onPointerDown={p.onFocus}
      className={cn("rounded-[14px] border p-2.5 shadow-[inset_0_0_60px_rgba(0,0,0,.35)] sm:p-3", p.current ? "border-brand/60" : "border-white/10")} style={{ background: p.color }}>
      <header className="mb-2 flex items-center gap-2 px-0.5">
        {editing ? (
          <input autoFocus value={val} maxLength={40} onChange={(e) => setVal(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") { setVal(p.label); setEditing(false); } }}
            placeholder={t("bnd.pageLabelPh")} aria-label={t("bnd.pageLabel")} className="h-7 min-w-0 flex-1 rounded-[6px] border border-white/20 bg-black/30 px-2 text-[12.5px] text-white" />
        ) : (
          <button onClick={() => setEditing(true)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12.5px] font-semibold text-white/80 hover:text-white" title={t("bnd.renamePage")}>
            <span className="shrink-0 text-white/50">{t("bnd.pageN", { n: page + 1 })}</span>
            <span className="truncate">{p.label || <span className="font-normal italic text-white/35">{t("bnd.addLabel")}</span>}</span>
            <LuPencil className="size-3 shrink-0 opacity-50" />
          </button>
        )}
        {p.locked && <LuLock className="size-3.5 text-low" aria-label={t("bnd.pageLocked")} />}
        <div ref={ref} className="relative">
          <button onClick={() => setMenu(!menu)} aria-haspopup="menu" aria-expanded={menu} aria-label={t("bnd.pageActions")} className="grid size-7 place-items-center rounded-[6px] hover:bg-white/10"><LuEllipsisVertical className="size-4" /></button>
          {menu && (
            <div role="menu" className="absolute right-0 top-full z-40 mt-1 w-[220px] rounded-[10px] border border-white/15 bg-night-3 p-1 text-[13px] shadow-xl">
              <MenuItem icon={<LuPencil />} onClick={() => { setMenu(false); setEditing(true); }}>{t("bnd.renamePage")}</MenuItem>
              <MenuItem icon={p.locked ? <LuLockOpen /> : <LuLock />} onClick={() => { setMenu(false); p.onLock(!p.locked); }}>{p.locked ? t("bnd.unlockPage") : t("bnd.lockPage")}</MenuItem>
              <MenuItem icon={<LuPlus />} onClick={() => { setMenu(false); p.onInsertAfter(); }}>{t("bnd.insertPage")}</MenuItem>
              <MenuItem icon={<LuTrash2 />} onClick={() => { setMenu(false); p.onRemove(); }} danger>{t("bnd.removeEmptyPage")}</MenuItem>
            </div>
          )}
        </div>
      </header>
      <div className="grid gap-[3.5%] sm:gap-2" style={{ gridTemplateColumns: `repeat(${d.cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: d.slots }, (_, i) => {
          const pos = start + i;
          const s = bySlot.get(pos);
          const over = p.drag?.over === pos;
          if (!s) {
            return (
              <button key={pos} data-pos={pos} onClick={() => p.onSlot(pos)} aria-label={p.pick != null ? t("bnd.dropHere") : t("bnd.emptySlot", { n: i + 1 })}
                className={cn("relative grid aspect-[63/88] place-items-center rounded-[5px] border border-dashed border-white/15 text-white/25 transition hover:border-white/40 hover:text-white/70",
                  (p.pick != null || p.drag) && !p.locked && "border-glow/60 text-glow", over && (p.drag?.ok ? "border-2 border-solid border-glow bg-glow/20" : "border-sale-soft bg-sale-soft/10"))}>
                {over ? <span className="text-[10.5px] font-bold uppercase">{p.drag?.ok ? t("bnd.dropHere") : <LuLock className="size-4" />}</span> : <LuPlus className="size-4" />}
              </button>
            );
          }
          const c = p.cards.get(s.card_id);
          const price = d.options.show_prices ? p.priceOf(s)?.price_cents ?? null : null;
          const dim = (s.missing && d.options.dim_missing) || (!s.missing && d.options.dim_collected);
          const name = c ? (c.names?.[lang] ?? c.name) : "";
          return (
            <button key={pos} data-pos={pos} onClick={() => p.onSlot(pos)} onPointerDown={(e) => p.onDragStart(e, s)} onDragStart={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}
              aria-label={`${name} #${c?.number ?? ""}${s.missing ? ` – ${t("bnd.missing")}` : ""}`}
              aria-pressed={p.removing ? p.removing.has(pos) : undefined}
              style={p.reorder ? { touchAction: "none" } : undefined}
              className={cn("group relative block aspect-[63/88] cursor-grab select-none overflow-hidden rounded-[5px] bg-black/20 transition [-webkit-touch-callout:none] active:cursor-grabbing hover:z-10 hover:-translate-y-0.5 focus-visible:ring-[3px] focus-visible:ring-brand",
                p.drag?.pos === pos && "opacity-30", p.pick === pos && "ring-[3px] ring-glow", p.flash === pos && "animate-pulse ring-[3px] ring-low",
                over && (p.drag?.ok ? "ring-[3px] ring-glow" : "ring-[3px] ring-sale-soft"),
                p.removing && "cursor-pointer active:cursor-pointer", p.removing?.has(pos) && "ring-[3px] ring-sale")}>
              <CardImage src={c?.image_small ?? c?.image_large ?? null} alt="" label={`${name} · #${c?.number ?? "—"}`} fit="cover" className={cn("size-full transition", s.flipped && "rotate-180", dim && (s.missing ? "opacity-60 brightness-75 grayscale" : "opacity-60"))} />
              {s.missing && <span className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-[4px] bg-sale px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wide text-white shadow"><LuEyeOff className="size-3" />{t("bnd.missing")}</span>}
              {s.variant !== "normal" && <VariantBadge v={s.variant} />}
              {s.locked && <LuLock className="absolute left-[4%] top-[3%] size-4 rounded bg-black/70 p-0.5 text-low" aria-label={t("bnd.locked")} />}
              {p.removing && !s.locked && !p.locked && (
                <span aria-hidden="true" className={cn("absolute right-[5%] top-[4%] grid size-6 place-items-center rounded-full border-2 shadow", p.removing.has(pos) ? "border-white bg-sale text-white" : "border-white/80 bg-black/45")}>
                  {p.removing.has(pos) && <LuCheck className="size-3.5" />}
                </span>
              )}
              {p.removing?.has(pos) && <span aria-hidden="true" className="absolute inset-0 bg-sale/25" />}
              {price != null && <span className="absolute bottom-[3%] left-[4%] rounded-[4px] bg-night/85 px-1 py-px text-[10px] font-bold leading-tight text-ok-soft">{formatPrice(price, lang)}</span>}
              {over && <span className="absolute inset-x-0 bottom-0 bg-brand/90 py-0.5 text-center text-[9.5px] font-bold uppercase text-white">{p.drag?.ok ? t("bnd.swapHere") : t("bnd.locked")}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Small square badge like on real binder apps: H = holo, R = reverse holo, 1st = first edition, W = stamped promo. */
const VARIANT_BADGE: Record<Exclude<Variant, "normal">, { short: string; cls: string }> = {
  holo: { short: "H", cls: "bg-special text-white" },
  reverse: { short: "R", cls: "bg-brand text-on-brand" },
  firstEdition: { short: "1st", cls: "bg-legendary text-on-accent" },
  wPromo: { short: "W", cls: "bg-night-3 text-night-ink" },
};
function VariantBadge({ v }: { v: Variant }) {
  const { t } = useI18n();
  if (v === "normal") return null;
  const b = VARIANT_BADGE[v];
  return <span title={t(`bnd.var.${v}`)} aria-label={t(`bnd.var.${v}`)} className={cn("absolute right-[4%] top-[3%] grid h-5 min-w-5 place-items-center rounded-[5px] px-1 text-[10px] font-extrabold shadow", b.cls)}>{b.short}</span>;
}

function MenuItem({ icon, children, onClick, danger }: { icon: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return <button role="menuitem" onClick={onClick} className={cn("flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-white/10 [&_svg]:size-4", danger && "text-sale-soft")}>{icon}{children}</button>;
}

function BinderSearch({ d, cards, onPick, onClose }: { d: Draft; cards: Map<number, CardInfo>; onPick: (pos: number) => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  // English/German/French Pokémon name → Pokédex number(s), so Japanese printings are found too.
  const [nameDex, setNameDex] = useState<number[]>([]);
  useEffect(() => {
    if (!supabase || s.length < 3) return setNameDex([]);
    const h = window.setTimeout(() => findPokemon(supabase!, s).then((r) => setNameDex(r.map((x) => x.dex))).catch(() => setNameDex([])), 250);
    return () => window.clearTimeout(h);
  }, [s]);
  // Matches the name in every language the card has (so "Mewtwo" also finds ミュウツー) and, through the Pokédex
  // number, every printing of a Pokémon once one of them matches.
  const hits = useMemo(() => {
    if (!s) return [];
    const names = (c: CardInfo) => [c.name, ...Object.values(c.names ?? {})].filter(Boolean).map((x) => String(x).toLowerCase());
    const direct = (c: CardInfo) => names(c).some((n) => n.includes(s)) || (c.number ?? "").toLowerCase() === s || c.set_name.toLowerCase().includes(s) || (c.set_code ?? "").toLowerCase() === s;
    const dex = new Set<number>(nameDex);
    for (const c of cards.values()) if (names(c).some((n) => n.includes(s))) for (const n of c.details?.dex_id ?? []) dex.add(n);
    return d.items.filter((x) => { const c = cards.get(x.card_id); return !!c && (direct(c) || (c.details?.dex_id ?? []).some((n) => dex.has(n))); }).slice(0, 80);
  }, [s, d.items, cards, nameDex]);
  return (
    <div className="mx-auto mt-3 max-w-[720px] rounded-[12px] border border-white/15 bg-night-3 p-3">
      <div className="flex items-center gap-2">
        <LuSearch className="size-4 text-white/50" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("bnd.searchBinderPh")} aria-label={t("bnd.searchBinder")} className="h-9 min-w-0 flex-1 rounded-[7px] border border-white/15 bg-night px-2.5 text-[13.5px] placeholder:text-white/40" />
        <button onClick={onClose} aria-label={t("bnd.close")} className="grid size-8 place-items-center rounded-full hover:bg-white/10"><LuX className="size-4" /></button>
      </div>
      {s && (
        <ul className="mt-2 max-h-[240px] overflow-y-auto">
          {hits.map((x) => { const c = cards.get(x.card_id)!; return (
            <li key={x.pos}><button onClick={() => onPick(x.pos)} className="flex w-full items-center gap-3 rounded-[7px] px-2 py-1.5 text-left text-[13px] hover:bg-white/10">
              <CardImage src={c.image_small} alt="" fit="cover" className="h-10 w-7 shrink-0 rounded-[3px]" />
              <span className="min-w-0 flex-1"><b className="block truncate">{c.names?.[lang] ?? c.name}</b><span className="text-white/50">{c.set_name} · #{c.number}</span></span>
              <span className="shrink-0 text-[12px] text-white/60">{t("bnd.pagePos", { page: pageOf(x.pos, d.slots) + 1, pos: (x.pos % d.slots) + 1 })}</span>
            </button></li>
          ); })}
          {!hits.length && <li className="px-2 py-2 text-[13px] text-white/50">{t("bnd.noMatch")}</li>}
        </ul>
      )}
    </div>
  );
}

function CardDialog({ slot, perPage, card, price, pageLocked, isCover, onClose, onPatch, onCover, onMove, onRemove }: {
  slot: Slot; perPage: number; card?: CardInfo; price: { price_cents: number; condition: string | null; updated_at: string } | null; pageLocked: boolean; isCover: boolean; onClose: () => void;
  onPatch: (patch: Partial<Slot>, ev: { action: string; detail?: Record<string, unknown> }) => void; onCover: (v: boolean) => void; onMove: () => void; onRemove: () => void;
}) {
  const { t, lang } = useI18n();
  const rel = useRelTime();
  if (!card) return null;
  const name = card.names?.[lang] ?? card.name;
  const variants = variantsOf(card);
  const blocked = slot.locked || pageLocked;
  const row = (k: string, v: ReactNode) => (v ? <div className="flex justify-between gap-3 border-b border-line py-1.5 last:border-0"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div> : null);
  return (
    <Dialog title={name} onClose={onClose} wide>
      <div className="grid gap-5 sm:grid-cols-[240px_1fr]">
        <div className="relative">
          <CardImage src={card.image_large ?? card.image_small} alt={name} className={cn("aspect-[63/88] w-full rounded-[10px]", slot.flipped && "rotate-180", slot.missing && "opacity-50 grayscale")} />
          {slot.missing && <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-sale py-1 text-center text-[12px] font-extrabold uppercase tracking-wider text-white">{t("bnd.missing")}</span>}
        </div>
        <div>
          <dl className="text-[13.5px]">
            {row(t("bnd.f.set"), card.set_name)}
            {row(t("bnd.f.number"), `${card.number ?? "–"}${card.set_total ? ` / ${card.set_total}` : ""}`)}
            {row(t("bnd.f.rarity"), card.rarity)}
            {row(t("bnd.f.artist"), card.details?.illustrator)}
            {row(t("bnd.f.type"), card.details?.types?.join(", "))}
            {row(t("bnd.f.position"), t("bnd.pagePos", { page: pageOf(slot.pos, perPage) + 1, pos: (slot.pos % perPage) + 1 }))}
          </dl>
          <label className="mt-2 flex items-center justify-between gap-3 text-[13.5px]">
            <span className="text-muted">{t("bnd.f.variant")}</span>
            <select disabled={blocked} value={slot.variant} onChange={(e) => onPatch({ variant: e.target.value as Variant }, { action: "settings_changed", detail: { card_id: card.id, variant: e.target.value } })} className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]">
              {[...new Set([slot.variant, ...variants])].map((v) => <option key={v} value={v}>{t(`bnd.var.${v}`)}</option>)}
            </select>
          </label>
          <div className="mt-3 rounded-[10px] bg-sunken p-3 text-[13.5px]">
            {price ? (
              <>
                <p className="flex items-baseline justify-between"><span className="text-muted">{t("bnd.ourPrice")}</span><b className="text-[17px]">{formatPrice(price.price_cents, lang)}</b></p>
                <p className="mt-0.5 text-[12px] text-muted">{price.condition ? `${price.condition} · ` : ""}<span title={rel(price.updated_at).exact}>{t("bnd.priceUpdated", { when: rel(price.updated_at).rel })}</span></p>
              </>
            ) : <p className="text-muted">{t("bnd.notStocked")}</p>}
            <Link to={`/karten/karte/${card.id}`} className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-link hover:underline">{t("bnd.cardPage")} <LuExternalLink className="size-3.5" /></Link>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button onClick={() => onPatch({ missing: !slot.missing }, { action: slot.missing ? "card_collected" : "card_missing", detail: { card_id: card.id, name: card.name } })}
              className={cn(button({ variant: "outline", size: "sm" }), !slot.missing && "border-sale-soft text-sale hover:text-sale")}>
              {slot.missing ? <><LuEye className="size-4" />{t("bnd.markCollected")}</> : <><LuEyeOff className="size-4" />{t("bnd.markMissing")}</>}
            </button>
            <button onClick={() => onPatch({ flipped: !slot.flipped }, { action: "card_flipped", detail: { card_id: card.id, flipped: !slot.flipped } })} className={button({ variant: "outline", size: "sm" })}><LuRotateCw className="size-4" />{slot.flipped ? t("bnd.flipBack") : t("bnd.flip")}</button>
            <button onClick={() => onPatch({ locked: !slot.locked }, { action: slot.locked ? "card_unlocked" : "card_locked", detail: { card_id: card.id } })} className={button({ variant: "outline", size: "sm" })}>{slot.locked ? <><LuLockOpen className="size-4" />{t("bnd.unlockCard")}</> : <><LuLock className="size-4" />{t("bnd.lockCard")}</>}</button>
            <button disabled={blocked} onClick={onMove} className={button({ variant: "outline", size: "sm" })}><LuMove className="size-4" />{t("bnd.move")}</button>
            <button onClick={() => onCover(!isCover)} className={button({ variant: "outline", size: "sm" })}><LuImage className="size-4" />{isCover ? t("bnd.coverRemove") : t("bnd.coverSet")}</button>
            <button disabled={blocked} onClick={onRemove} className={cn(button({ variant: "outline", size: "sm" }), "text-sale hover:border-sale-soft hover:text-sale")}><LuTrash2 className="size-4" />{t("bnd.remove")}</button>
          </div>
          {blocked && <p className="mt-2 text-[12px] text-muted">{slot.locked ? t("bnd.cardLockedHint") : t("bnd.pageLockedHint")}</p>}
          <p className="mt-2 text-[12px] text-muted">{t("bnd.removeHint")}</p>
        </div>
      </div>
    </Dialog>
  );
}

function SidePanel({ d, ed, cap, collected, missing, pct, value, priced, goPage, onGrid, onOrganize, run }: {
  d: Draft; ed: ReturnType<typeof useBinderEditor>; cap: number; collected: number; missing: number; pct: number; value: number; priced: number; goPage: (p: number) => void;
  onGrid: (cols: number, slots: number) => void; onOrganize: (k: Organize) => void; run: (r: Ops.OpResult, ev?: { action: string; detail?: Record<string, unknown> }) => boolean;
}) {
  const { t, lang } = useI18n();
  const rel = useRelTime();
  const [name, setName] = useState(d.name);
  const [org, setOrg] = useState<Organize>(d.options.organize);
  useEffect(() => setName(d.name), [d.name]);
  const commitName = () => {
    const n = name.trim().slice(0, 60);
    if (!n) return setName(d.name);
    if (n !== d.name) ed.change({ ...d, name: n }, { action: "renamed", detail: { name: n } });
  };
  const opt = (patch: Partial<Draft["options"]>, ev?: { action: string; detail?: Record<string, unknown> }) => ed.change({ ...d, options: { ...d.options, ...patch } }, ev);
  const usedPages = new Set(d.items.map((s) => pageOf(s.pos, d.slots)));
  const stat = (k: string, v: ReactNode, cls?: string) => <div className="rounded-[8px] bg-white/[0.05] px-2.5 py-2"><p className="text-[11px] text-white/50">{k}</p><p className={cn("text-[15px] font-bold", cls)}>{v}</p></div>;
  return (
    <div className="text-[13.5px]">
      <Section title={t("bnd.binder")} icon={<LuPencil className="size-3.5" />}>
        <label className="block text-[12px] text-white/55">{t("bnd.name")}
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => { if (e.key === "Enter") { commitName(); (e.target as HTMLInputElement).blur(); } }}
            className="mt-1 h-9 w-full rounded-[7px] border border-white/15 bg-night px-2.5 text-[14px] font-semibold text-white" />
        </label>
        <label className="mt-2 block text-[12px] text-white/55">{t("bnd.description")}
          <textarea value={d.description} maxLength={300} rows={2} onChange={(e) => ed.change({ ...d, description: e.target.value })} className="mt-1 w-full rounded-[7px] border border-white/15 bg-night px-2.5 py-1.5 text-[13px] text-white" />
        </label>
        <p className="mt-1.5 text-[11.5px] text-white/40">{t("bnd.private")} · {t("bnd.updated", { when: rel(ed.binder!.updated_at).rel })}</p>
      </Section>

      <Section title={t("bnd.overview")} icon={<LuChartPie className="size-3.5" />}>
        <div className="grid grid-cols-2 gap-2">
          {stat(t("bnd.value"), ed.priceStatus === "error" ? "—" : ed.priceStatus === "loading" || ed.priceStatus === "idle" ? <LuLoaderCircle className="size-4 animate-spin" aria-label={t("bnd.priceLoading")} /> : formatPrice(value, lang))}
          {stat(t("bnd.collected"), collected, "text-ok-soft")}
          {stat(t("bnd.missingLabel"), missing, missing ? "text-sale-soft" : undefined)}
          {stat(t("bnd.empty"), cap - d.items.length)}
        </div>
        <p className="mt-2 flex justify-between text-[12px] text-white/60"><span>{t("bnd.collectedOf", { a: collected, b: d.items.length })}</span><span>{pct}%</span></p>
        <span className="mt-1 block h-2 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></span>
        {ed.priceStatus === "error" ? (
          <p className="mt-2 text-[11.5px] text-sale-soft">
            {t("bnd.priceError")} <button onClick={ed.reloadPrices} className="font-semibold underline">{t("state.retry")}</button>
          </p>
        ) : (
          <p className="mt-2 text-[11.5px] text-white/45">
            {d.items.length === 0 ? t("bnd.valueEmpty") : priced === 0 && ed.priceStatus === "ok" ? t("bnd.valueNone") : t("bnd.valueNote", { n: priced, m: d.items.length })}
          </p>
        )}
      </Section>

      <Section title={t("bnd.layout")} icon={<LuLayoutGrid className="size-3.5" />}>
        <div className="grid grid-cols-4 gap-1.5">
          {GRIDS3.map(([c, r]) => (
            <button key={`${c}x${r}`} aria-pressed={d.cols === c && d.slots === c * r} onClick={() => (d.cols === c && d.slots === c * r ? undefined : onGrid(c, c * r))}
              className={cn("h-8 rounded-[7px] border text-[12.5px] font-semibold", d.cols === c && d.slots === c * r ? "border-brand bg-brand/30" : "border-white/15 hover:bg-white/10")}>{c}×{r}</button>
          ))}
        </div>
        <p className="mt-1.5 text-[12px] text-white/50">{t("bnd.perPage", { n: d.slots })}</p>
      </Section>

      <Section title={t("bnd.display")} icon={<LuEye className="size-3.5" />}>
        <Switch dark checked={d.options.dim_missing} onChange={(v) => opt({ dim_missing: v })} label={t("bnd.dimMissing")} />
        <Switch dark checked={d.options.dim_collected} onChange={(v) => opt({ dim_collected: v })} label={t("bnd.dimCollected")} />
        <Switch dark checked={d.options.show_prices} onChange={(v) => opt({ show_prices: v }, { action: "prices_toggled", detail: { on: v } })} label={t("bnd.showPrices")} hint={t("bnd.showPricesHint")} />
      </Section>

      <Section title={t("bnd.organize")} icon={<LuArrowDownUp className="size-3.5" />}>
        <div className="flex gap-2">
          <select value={org} onChange={(e) => setOrg(e.target.value as Organize)} aria-label={t("bnd.organize")} className="h-9 min-w-0 flex-1 rounded-[7px] border border-white/15 bg-night px-2 text-[13px] text-white">
            {ORGANIZE.map((k) => <option key={k} value={k}>{t(`bnd.org.${k}`)}</option>)}
          </select>
          <button onClick={() => onOrganize(org)} className="h-9 rounded-[7px] bg-white/10 px-3 text-[13px] font-semibold hover:bg-white/20">{t("bnd.apply")}</button>
        </div>
        <p className="mt-1.5 text-[11.5px] text-white/45">{t("bnd.organizeHint")}</p>
      </Section>

      <Section title={t("bnd.pages")} icon={<LuFiles className="size-3.5" />}>
        <div className="grid grid-cols-2 gap-2">
          {stat(t("bnd.cardsCap"), `${d.items.length}/${ed.limits.binder_max_cards}`)}
          {stat(t("bnd.pagesCap"), `${d.pages}/${ed.limits.binder_max_pages}`)}
        </div>
        <button onClick={() => { if (run(Ops.addPage(d, ed.limits), { action: "page_created", detail: { page: d.pages + 1 } })) goPage(d.pages); }} className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-[7px] border border-white/15 text-[13px] font-semibold hover:bg-white/10"><LuPlus className="size-4" />{t("bnd.addPage")}</button>
        <ul className="mt-2 max-h-[180px] overflow-y-auto">
          {Array.from({ length: d.pages }, (_, p) => (
            <li key={p}><button onClick={() => goPage(p)} className="flex w-full items-center gap-2 rounded-[6px] px-2 py-1 text-left text-[12.5px] hover:bg-white/10">
              <span className="w-14 shrink-0 text-white/50">{t("bnd.pageN", { n: p + 1 })}</span>
              <span className="min-w-0 flex-1 truncate">{d.page_meta.find((m) => m.page === p)?.label}</span>
              {Ops.pageLocked(d, p) && <LuLock className="size-3 text-low" />}
              <span className={cn("size-1.5 rounded-full", usedPages.has(p) ? "bg-ok-soft" : "bg-white/20")} />
            </button></li>
          ))}
        </ul>
      </Section>

      <Section title={t("bnd.thumbnail")} icon={<LuImage className="size-3.5" />} defaultOpen={false}>
        <p className="text-[12.5px] text-white/70">{d.options.cover_pos != null ? t("bnd.thumbChosen", { page: pageOf(d.options.cover_pos, d.slots) + 1 }) : t("bnd.thumbPreview")}</p>
        {d.options.cover_pos != null && <button onClick={() => opt({ cover_pos: null })} className="mt-1.5 text-[12.5px] font-semibold text-glow hover:underline">{t("bnd.thumbUsePreview")}</button>}
        <p className="mt-1 text-[11.5px] text-white/45">{t("bnd.thumbHint")}</p>
      </Section>

      <Section title={t("bnd.history")} icon={<LuHistory className="size-3.5" />} defaultOpen={false}>
        {ed.history.length ? (
          <ul className="max-h-[260px] space-y-1 overflow-y-auto">
            {ed.history.map((h) => { const r = rel(h.at); return (
              <li key={h.id} className="flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className="min-w-0 truncate">{t(`bnd.h.${h.action}`, { name: String(h.detail?.name ?? h.detail?.set ?? ""), n: String(h.detail?.cards ?? h.detail?.qty ?? h.detail?.removed ?? ""), page: String(h.detail?.page ?? "") })}</span>
                <time dateTime={h.at} title={r.exact} className="shrink-0 text-white/45">{r.rel}</time>
              </li>
            ); })}
          </ul>
        ) : <p className="text-[12.5px] text-white/50">{t("bnd.noHistory")}</p>}
        <p className="mt-1.5 text-[11.5px] text-white/40">{t("bnd.historyHint")}</p>
      </Section>
      <p className="flex items-center gap-1.5 py-3 text-[11.5px] text-white/40"><LuSparkles className="size-3.5" />{t("bnd.pricesOnlyOurs")}</p>
    </div>
  );
}

