import { useEffect, useMemo, useRef, useState } from "react";
import { LuWallet, LuBanknote, LuSend, LuSave, LuTrash2, LuFolderOpen, LuCircleCheck, LuLoaderCircle, LuChevronDown, LuInfo, LuX, LuLogIn } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { cn } from "../../lib/cn";
import { formatPrice } from "../../lib/format";
import { PageHero } from "../../components/layout/PageHero";
import { StateNotice } from "../../components/ui/StateNotice";
import { RichText } from "../../components/ui/RichText";
import { button, ButtonLink } from "../../components/ui/Button";
import { useQuery } from "../../data/useQuery";
import { tradeTotals } from "../../shared/tradeMath.mjs";
import { CardPicker } from "../../components/trade/CardPicker";
import { TradeList } from "../../components/trade/TradeList";
import { loadLocal, saveLocal, newUid, languagesFor, type LocalState } from "../../components/trade/tradeBits";
import {
  fetchTradeSettings, tradeOpen, submitTrade, saveDraft, fetchDrafts, deleteDraft, tradeErrorKey,
  type TradeLine, type TradeGame, type Method, type CardHit, type Draft,
} from "../../data/trade";

/**
 * Sell & Trade (owner, 2 Jan 2027). Anyone can prepare a list and see the estimate; sending needs an account.
 * The list is kept in this browser all the time (reload / closing the tab loses nothing) and can be saved to the account.
 */
export function SellTrade() {
  const { t, lang } = useI18n();
  const { user, ready } = useAuth();
  const sq = useQuery("trade-settings", fetchTradeSettings, { cache: false });
  const s = sq.status === "ok" ? sq.data : null;
  const open = tradeOpen(s);
  const [st, setSt] = useState<LocalState>(() => loadLocal());
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<{ ref: string } | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => saveLocal(st), [st]);
  // Only methods that are switched on can be chosen.
  const method: Method | null = st.method && open[st.method] ? st.method : open.credit ? "credit" : open.cash ? "cash" : null;
  const lines = st.lines;
  const tot = useMemo(() => tradeTotals(lines, open.cash ? s!.cash_pct : null, open.credit ? s!.credit_pct : null), [lines, open.cash, open.credit, s]);
  const eur = (c: number | null) => (c == null ? "–" : formatPrice(c, lang));
  const set = (patch: Partial<LocalState>) => setSt((x) => ({ ...x, ...patch }));

  const addCard = (c: CardHit, game: TradeGame) => {
    const base = { game, region: c.region, set_lang: c.set_lang };
    const l: TradeLine = {
      uid: newUid(), card_id: c.id, game, name: c.name, set_name: c.set_name, set_code: c.set_code, number: c.number, image: c.image_small,
      set_lang: c.set_lang, region: c.region, lang: languagesFor(base)[0] ?? "en", condition: s?.conditions.includes("NM") ? "NM" : s?.conditions[0] ?? "NM",
      variant: "Normal", qty: 1, price_cents: null, cm_url: "", note: "", photos: [],
    };
    setSt((x) => ({ ...x, lines: [...x.lines, l] }));
    setFocusUid(l.uid);
  };
  const addManual = (game: TradeGame) => {
    const l: TradeLine = {
      uid: newUid(), card_id: null, game, name: "", set_name: null, set_code: null, number: null, image: null, set_lang: null, region: null,
      lang: "en", condition: s?.conditions.includes("NM") ? "NM" : s?.conditions[0] ?? "NM", variant: "Normal", qty: 1, price_cents: null, cm_url: "", note: "", photos: [],
    };
    setSt((x) => ({ ...x, lines: [...x.lines, l] }));
    window.setTimeout(() => listRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 50);
  };
  const change = (uid: string, patch: Partial<TradeLine>) => setSt((x) => ({ ...x, lines: x.lines.map((l) => (l.uid === uid ? { ...l, ...patch } : l)) }));
  const remove = (uid: string) => setSt((x) => ({ ...x, lines: x.lines.filter((l) => l.uid !== uid) }));
  const clearAll = () => {
    if (!window.confirm(t("trade.clearConfirm"))) return;
    setSt({ v: 1, lines: [], method: st.method, submitKey: newUid(), draftId: null, draftName: "" });
  };

  // Problems that stop sending (shown in the summary)
  const problems: string[] = [];
  if (s) {
    if (lines.some((l) => !l.name.trim())) problems.push(t("trade.pNoName"));
    if (tot.missing) problems.push(t("trade.pNoPrice", { n: tot.missing }));
    if (lines.some((l) => l.cm_url.trim() && !/^https:\/\/([a-z0-9-]+\.)*cardmarket\.com(\/|$)/i.test(l.cm_url.trim()))) problems.push(t("trade.cmLinkBad"));
    if (s.max_items != null && lines.length > s.max_items) problems.push(t("trade.pMaxItems", { n: s.max_items }));
    if (s.min_card_cents != null && lines.some((l) => l.price_cents != null && l.price_cents < s.min_card_cents!)) problems.push(t("trade.pMinCard", { v: eur(s.min_card_cents) }));
    if (s.min_total_cents != null && tot.market < s.min_total_cents) problems.push(t("trade.pMinTotal", { v: eur(s.min_total_cents) }));
    if (s.max_total_cents != null && tot.market > s.max_total_cents) problems.push(t("trade.pMaxTotal", { v: eur(s.max_total_cents) }));
    if (lines.some((l) => !s.games.includes(l.game))) problems.push(t("trade.pGame"));
  }
  const canSend = open.accepting && !!method && lines.length > 0 && problems.length === 0;

  if (sq.status === "loading") return <Shell><div className="h-64 animate-pulse rounded-tile bg-sunken" /></Shell>;
  if (sq.status !== "ok") return <Shell><StateNotice kind={sq.status === "offline" ? "offline" : "error"} title={sq.status === "offline" ? t("state.notConnectedTitle") : t("state.error")} /></Shell>;
  if (!s || !open.on) {
    return (
      <Shell>
        <StateNotice kind="empty" title={t("trade.closedTitle")} text={s?.unavailable_msg?.trim() || t("trade.closedText")} action={<ButtonLink to="/">{t("trade.toShop")}</ButtonLink>} />
      </Shell>
    );
  }
  if (done) {
    return (
      <Shell>
        <div className="mx-auto max-w-xl rounded-tile border border-line bg-surface p-7 text-center shadow-tile sm:p-10" role="status">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-ok/12 text-ok"><LuCircleCheck className="size-8" /></span>
          <h2 className="mt-4 text-[24px] font-extrabold tracking-tight">{t("trade.sentTitle")}</h2>
          <p className="mt-2 text-[15px] text-muted">{t("trade.sentText")}</p>
          <p className="mt-4 inline-block rounded-[10px] bg-sunken px-4 py-2 font-mono text-[18px] font-bold tracking-wide">{done.ref}</p>
          {s.confirm_md.trim() && <RichText text={s.confirm_md} className="mt-5 text-left" />}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <ButtonLink to="/account?tab=trades">{t("trade.toMyTrades")}</ButtonLink>
            <button type="button" onClick={() => setDone(null)} className={button({ variant: "outline" })}>{t("trade.newList")}</button>
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <Shell intro={s.intro_md} pcts={{ cash: open.cash ? s.cash_pct : null, credit: open.credit ? s.credit_pct : null }}>
      {s.paused && (
        <p role="status" className="mb-5 flex gap-2.5 rounded-tile border border-low/40 bg-low/8 p-4 text-[14.5px]">
          <LuInfo aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-low" />
          <span><b className="block">{t("trade.pausedTitle")}</b>{s.unavailable_msg.trim() || t("trade.pausedText")}</span>
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="min-w-0 space-y-6">
          <Instructions title={s.instructions_title || t("trade.howTitle")} md={s.instructions_md} />

          <section aria-labelledby="tr-add" className="rounded-tile border border-line bg-surface p-4 shadow-tile sm:p-5">
            <h2 id="tr-add" className="text-[18px] font-extrabold tracking-tight">{t("trade.step1")}</h2>
            <p className="mb-3 text-[13.5px] text-muted">{t("trade.step1Text")}</p>
            <CardPicker games={s.games.filter((g): g is TradeGame => ["pokemon", "onepiece", "yugioh", "magic", "riftbound"].includes(g))} onAdd={addCard} onManual={addManual} />
          </section>

          <section aria-labelledby="tr-list" ref={listRef}>
            <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="tr-list" className="text-[18px] font-extrabold tracking-tight">{t("trade.step2")} <span className="text-muted">({lines.length})</span></h2>
                <p className="text-[13.5px] text-muted">{t("trade.step2Text")}</p>
              </div>
              <Drafts lines={lines} st={st} onLoad={(d) => setSt((x) => ({ ...x, lines: d.items, draftId: d.id, draftName: d.name, submitKey: newUid() }))}
                onSaved={(id, name) => set({ draftId: id, draftName: name })} onMsg={setMsg} />
            </div>
            {msg && <p role={msg.kind === "err" ? "alert" : "status"} className={cn("mb-2 text-[13.5px]", msg.kind === "err" ? "text-sale" : "text-ok")}>{msg.text}</p>}
            {lines.length === 0 ? (
              <div className="rounded-tile border border-dashed border-line bg-surface px-6 py-10 text-center text-[14px] text-muted">{t("trade.emptyList")}</div>
            ) : (
              <>
                <TradeList lines={lines} conditions={s.conditions} cashPct={open.cash ? s.cash_pct : null} creditPct={open.credit ? s.credit_pct : null}
                  userId={user?.id ?? null} submitKey={st.submitKey} focusUid={focusUid} onChange={change} onRemove={remove} />
                <button type="button" onClick={clearAll} className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-sale">
                  <LuTrash2 aria-hidden="true" className="size-4" /> {t("trade.clear")}
                </button>
              </>
            )}
          </section>

          {s.faq.length > 0 && (
            <section aria-labelledby="tr-faq">
              <h2 id="tr-faq" className="mb-2 text-[18px] font-extrabold tracking-tight">{t("trade.faq")}</h2>
              <div className="divide-y divide-line rounded-tile border border-line bg-surface">
                {s.faq.map((f, i) => (
                  <details key={i} className="group p-4">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-bold">{f.q}<LuChevronDown aria-hidden="true" className="size-4 shrink-0 transition group-open:rotate-180" /></summary>
                    <RichText text={f.a} className="mt-2 text-[14.5px]" />
                  </details>
                ))}
              </div>
            </section>
          )}
          {s.contact_md.trim() && <RichText text={s.contact_md} className="rounded-tile border border-line bg-surface p-4 text-[14px]" />}
        </div>

        {/* Summary */}
        <aside aria-labelledby="tr-sum" className="rounded-tile border border-line bg-surface p-5 shadow-tile lg:sticky lg:top-24">
          <h2 id="tr-sum" className="text-[17px] font-extrabold tracking-tight">{t("trade.summary")}</h2>
          <dl className="mt-3 space-y-1.5 text-[14px]" aria-live="polite">
            <Row k={t("trade.sumItems")} v={String(tot.items)} />
            <Row k={t("trade.sumCards")} v={String(tot.cards)} />
            <Row k={t("trade.sumMarket")} v={eur(tot.market)} strong />
          </dl>
          <fieldset className="mt-4 space-y-2">
            <legend className="mb-1.5 text-[13px] font-bold">{t("trade.payout")}</legend>
            {open.credit && <MethodBox on={method === "credit"} onPick={() => set({ method: "credit" })} icon={LuWallet} title={t("trade.credit")} pct={s.credit_pct!} amount={eur(tot.credit)} hint={t("trade.creditHint")} />}
            {open.cash && <MethodBox on={method === "cash"} onPick={() => set({ method: "cash" })} icon={LuBanknote} title={t("trade.cash")} pct={s.cash_pct!} amount={eur(tot.cash)} hint={t("trade.cashHint")} />}
          </fieldset>
          {tot.diff != null && tot.market > 0 && <p className="mt-2 text-[12.5px] text-muted">{t("trade.diff", { v: eur(Math.abs(tot.diff)), m: tot.diff >= 0 ? t("trade.credit") : t("trade.cash") })}</p>}
          <p className="mt-3 rounded-[10px] bg-sunken px-3 py-2 text-[12.5px] leading-snug text-muted">{t("trade.estimateNote")}</p>
          {problems.length > 0 && lines.length > 0 && (
            <ul className="mt-3 space-y-1 text-[12.5px] text-sale">{problems.map((p) => <li key={p}>• {p}</li>)}</ul>
          )}
          {!ready ? null : !user ? (
            <div className="mt-4">
              <ButtonLink to="/account" className="w-full"><LuLogIn aria-hidden="true" className="size-4" /> {t("trade.signInToSend")}</ButtonLink>
              <p className="mt-1.5 text-center text-[12px] text-muted">{t("trade.listKept")}</p>
            </div>
          ) : (
            <button type="button" disabled={!canSend} onClick={() => setConfirm(true)} className={cn(button({ size: "lg" }), "mt-4 w-full")}>
              <LuSend aria-hidden="true" className="size-4" /> {s.paused ? t("trade.pausedShort") : t("trade.review")}
            </button>
          )}
        </aside>
      </div>
      {confirm && method && (
        <ConfirmDialog lines={lines} method={method} pct={method === "cash" ? s.cash_pct! : s.credit_pct!} market={tot.market} amount={method === "cash" ? tot.cash! : tot.credit!}
          instructions={s.confirm_md} email={user?.email ?? ""} submitKey={st.submitKey}
          onClose={() => setConfirm(false)}
          onSent={(ref) => {
            setConfirm(false);
            setDone({ ref });
            setSt({ v: 1, lines: [], method: st.method, submitKey: newUid(), draftId: null, draftName: "" });
            if (st.draftId && supabase) void deleteDraft(supabase, st.draftId).catch(() => undefined);
          }} />
      )}
    </Shell>
  );
}

function Shell({ children, intro, pcts }: { children: React.ReactNode; intro?: string; pcts?: { cash: number | null; credit: number | null } }) {
  const { t, lang } = useI18n();
  const pct = (n: number) => `${n.toLocaleString(lang === "en" ? "en-IE" : `${lang}-LU`, { maximumFractionDigits: 2 })} %`;
  return (
    <>
      <PageHero crumbs={[{ label: t("nav.sellTrade") }]} titleA="" titleB={t("trade.title")} text={t("trade.heroText")} catalog={{ game: null }} compact>
        {pcts && (pcts.cash != null || pcts.credit != null) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {pcts.credit != null && <span className="rounded-full bg-white/12 px-3.5 py-1.5 text-[14px] font-bold ring-1 ring-white/20">{t("trade.credit")} · {pct(pcts.credit)}</span>}
            {pcts.cash != null && <span className="rounded-full bg-white/12 px-3.5 py-1.5 text-[14px] font-bold ring-1 ring-white/20">{t("trade.cash")} · {pct(pcts.cash)}</span>}
          </div>
        )}
      </PageHero>
      <div className="container-x py-8">
        {intro?.trim() && <RichText text={intro} className="mb-6 max-w-3xl" />}
        {children}
      </div>
    </>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted">{k}</dt><dd className={cn("tabular-nums", strong && "font-extrabold")}>{v}</dd></div>;
}

function MethodBox({ on, onPick, icon: Icon, title, pct, amount, hint }: { on: boolean; onPick: () => void; icon: typeof LuWallet; title: string; pct: number; amount: string; hint: string }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-[12px] border p-3 transition", on ? "border-brand bg-tint/40 ring-1 ring-brand" : "border-line hover:border-brand/40")}>
      <input type="radio" name="trade-method" checked={on} onChange={onPick} className="mt-1 accent-[var(--color-brand)]" />
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-link" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2"><b className="text-[14.5px]">{title} <span className="font-semibold text-muted">{pct} %</span></b><b className="text-[16px] tabular-nums">{amount}</b></span>
        <span className="block text-[12px] text-muted">{hint}</span>
      </span>
    </label>
  );
}

function Instructions({ title, md }: { title: string; md: string }) {
  const [open, setOpen] = useState(true);
  if (!md.trim()) return null;
  return (
    <section aria-labelledby="tr-how" className="rounded-tile border border-line bg-surface p-4 shadow-tile sm:p-5">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="tr-how-body" className="flex w-full items-center justify-between gap-3 text-left">
        <h2 id="tr-how" className="text-[18px] font-extrabold tracking-tight">{title}</h2>
        <LuChevronDown aria-hidden="true" className={cn("size-5 shrink-0 text-muted transition", open && "rotate-180")} />
      </button>
      {open && <div id="tr-how-body" className="mt-3"><RichText text={md} /></div>}
    </section>
  );
}

function Drafts({ lines, st, onLoad, onSaved, onMsg }: { lines: TradeLine[]; st: LocalState; onLoad: (d: Draft) => void; onSaved: (id: string, name: string) => void; onMsg: (m: { kind: "ok" | "err"; text: string } | null) => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [list, setList] = useState<Draft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  if (!user || !supabase) return null;
  const save = async () => {
    const name = window.prompt(t("trade.draftName"), st.draftName || new Date().toLocaleDateString());
    if (name == null) return;
    setBusy(true); onMsg(null);
    try {
      const id = await saveDraft(supabase!, user.id, { id: st.draftId ?? undefined, name: name.trim() || t("trade.draftDefault"), items: lines });
      onSaved(id, name.trim());
      onMsg({ kind: "ok", text: t("trade.draftSaved") });
      setList(null);
    } catch (e) {
      onMsg({ kind: "err", text: t(`trade.err_${tradeErrorKey(e instanceof Error ? e.message : "")}`) });
    } finally { setBusy(false); }
  };
  const openList = async () => {
    setShow(!show);
    if (!list) setList(await fetchDrafts(supabase!));
  };
  return (
    <div className="relative flex gap-1.5">
      <button type="button" onClick={() => void openList()} aria-expanded={show} className={button({ variant: "outline", size: "sm" })}><LuFolderOpen aria-hidden="true" className="size-4" /> {t("trade.drafts")}</button>
      <button type="button" onClick={() => void save()} disabled={busy || !lines.length} className={button({ variant: "outline", size: "sm" })}>
        {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuSave aria-hidden="true" className="size-4" />} {t("trade.saveDraft")}
      </button>
      {show && (
        <div className="absolute right-0 top-11 z-30 w-72 rounded-[12px] border border-line bg-surface p-2 shadow-tile">
          {!list ? <p className="p-2 text-[13px] text-muted">…</p> : list.length === 0 ? <p className="p-2 text-[13px] text-muted">{t("trade.noDrafts")}</p> : (
            <ul>
              {list.map((d) => (
                <li key={d.id} className="flex items-center gap-1">
                  <button type="button" onClick={() => { if (!lines.length || window.confirm(t("trade.replaceConfirm"))) { onLoad(d); setShow(false); } }}
                    className="min-w-0 flex-1 rounded-[8px] px-2 py-2 text-left text-[13.5px] hover:bg-sunken">
                    <b className="block truncate">{d.name || t("trade.draftDefault")}</b>
                    <span className="text-[12px] text-muted">{t("trade.draftCards", { n: d.items.length })} · {new Date(d.updated_at).toLocaleDateString()}</span>
                  </button>
                  <button type="button" aria-label={t("trade.draftDelete")} onClick={async () => { if (!window.confirm(t("trade.draftDeleteConfirm"))) return; await deleteDraft(supabase!, d.id).catch(() => undefined); setList(list.filter((x) => x.id !== d.id)); }}
                    className="grid size-8 place-items-center rounded-full text-muted hover:bg-sale/10 hover:text-sale"><LuTrash2 className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function ConfirmDialog({ lines, method, pct, market, amount, instructions, email, submitKey, onClose, onSent }: {
  lines: TradeLine[]; method: Method; pct: number; market: number; amount: number; instructions: string; email: string; submitKey: string;
  onClose: () => void; onSent: (ref: string) => void;
}) {
  const { t, lang } = useI18n();
  const [ok, setOk] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const eur = (c: number) => formatPrice(c, lang);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); prev?.focus?.(); };
  }, [busy, onClose]);
  const send = async () => {
    if (!supabase || busy) return;
    setBusy(true); setErr("");
    try {
      // The same key on every try: a double click or a network retry can never create two requests.
      const r = await submitTrade(supabase, submitKey, method, note, lines);
      onSent(r.ref);
    } catch (e) {
      setErr(t(`trade.err_${tradeErrorKey(e instanceof Error ? e.message : "")}`));
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center overscroll-contain bg-black/50 p-3 sm:p-6">
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tr-confirm" className="flex max-h-full w-full max-w-2xl flex-col rounded-tile bg-surface shadow-[0_30px_80px_-20px_rgb(0_0_0/0.5)] outline-none">
        <div className="flex items-center justify-between gap-3 border-b border-line p-5">
          <h2 id="tr-confirm" className="text-[20px] font-extrabold tracking-tight">{t("trade.confirmTitle")}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("trade.close")} className="grid size-9 place-items-center rounded-full text-muted hover:bg-sunken"><LuX className="size-5" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-auto overscroll-contain p-5">
          <table className="w-full text-[13.5px]">
            <caption className="sr-only">{t("trade.step2")}</caption>
            <thead><tr className="text-left text-[12px] text-muted"><th className="pb-1 font-semibold">{t("trade.cardName")}</th><th className="pb-1 font-semibold">{t("trade.qty")}</th><th className="pb-1 text-right font-semibold">{t("trade.total")}</th></tr></thead>
            <tbody className="divide-y divide-line">
              {lines.map((l) => (
                <tr key={l.uid}>
                  <td className="py-1.5 pr-2"><b>{l.name}</b><span className="block text-[12px] text-muted">{[l.set_name, l.number ? `#${l.number}` : null, l.lang.toUpperCase(), l.condition, l.variant !== "Normal" ? l.variant : null].filter(Boolean).join(" · ")}</span></td>
                  <td className="py-1.5 tabular-nums">{l.qty} × {eur(l.price_cents ?? 0)}</td>
                  <td className="py-1.5 text-right font-semibold tabular-nums">{eur((l.price_cents ?? 0) * l.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="space-y-1 rounded-[12px] bg-sunken p-3 text-[14px]">
            <Row k={t("trade.sumMarket")} v={eur(market)} />
            <Row k={`${method === "cash" ? t("trade.cash") : t("trade.credit")} (${pct} %)`} v={eur(amount)} strong />
            <Row k={t("trade.contact")} v={email} />
          </dl>
          <p className="text-[13px] text-muted">{method === "credit" ? t("trade.creditLockNote") : t("trade.cashNote")}</p>
          {instructions.trim() && <RichText text={instructions} className="text-[14px]" />}
          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold">{t("trade.noteToUs")}</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 2000))} rows={2} className="w-full rounded-[10px] border border-line bg-surface p-2.5 text-[14px] outline-none focus:border-brand focus-visible:ring-2 focus-visible:ring-brand/30" />
          </label>
          <label className="flex items-start gap-2.5 text-[14px]">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1 size-4 accent-[var(--color-brand)]" />
            <span>{t("trade.accurate")}</span>
          </label>
          {err && <p role="alert" className="text-[14px] font-semibold text-sale">{err}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-line p-4">
          <button type="button" onClick={onClose} disabled={busy} className={button({ variant: "outline" })}>{t("trade.back")}</button>
          <button type="button" onClick={() => void send()} disabled={!ok || busy} className={button()}>
            {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuSend aria-hidden="true" className="size-4" />} {t("trade.send")}
          </button>
        </div>
      </div>
    </div>
  );
}
