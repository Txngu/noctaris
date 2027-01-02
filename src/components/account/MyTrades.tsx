import { useEffect, useState } from "react";
import { LuChevronDown, LuWallet, LuLock, LuLoaderCircle, LuArrowRight, LuFolderOpen, LuMessageCircle } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { cn } from "../../lib/cn";
import { formatPrice } from "../../lib/format";
import { navigate, Link } from "../../lib/router";
import { button, ButtonLink } from "../ui/Button";
import { StateNotice } from "../ui/StateNotice";
import { useQuery } from "../../data/useQuery";
import { loadLocal, saveLocal, newUid } from "../trade/tradeBits";
import {
  fetchMyTrades, fetchMyTrade, fetchBalance, fetchDrafts, decideOffer, cancelTrade, tradeErrorKey, eff,
  type TradeRequest, type TradeItem, type TradeOffer, type TradeEvent,
} from "../../data/trade";

/** Account → My trades (owner spec §21): saved lists, requests, offers, credit. Only the customer's own data (RLS). */
const STATUS_TONE: Record<string, string> = {
  submitted: "bg-tint text-tint-ink", reviewing: "bg-tint text-tint-ink", offer_sent: "bg-low/15 text-low", accepted: "bg-ok/12 text-ok",
  received: "bg-ok/12 text-ok", completed: "bg-ok/15 text-ok", declined: "bg-sunken text-muted", rejected: "bg-sale/10 text-sale", cancelled: "bg-sunken text-muted",
};

export function MyTrades() {
  const { t, lang } = useI18n();
  const [v, setV] = useState(0);
  const q = useQuery(`my-trades-${v}`, fetchMyTrades, { cache: false });
  const bal = useQuery(`my-credit-${v}`, (db) => fetchBalance(db), { cache: false });
  const drafts = useQuery(`my-drafts-${v}`, fetchDrafts, { cache: false });
  const eur = (c: number) => formatPrice(c, lang);
  const b = bal.status === "ok" ? bal.data : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-tile border border-line bg-surface p-4 shadow-tile">
          <p className="flex items-center gap-2 text-[13px] font-bold text-muted"><LuWallet aria-hidden="true" className="size-4" /> {t("trade.creditAvailable")}</p>
          <p className="mt-1 text-[26px] font-extrabold tabular-nums">{b ? eur(b.available_cents) : "–"}</p>
        </div>
        <div className="rounded-tile border border-line bg-surface p-4 shadow-tile">
          <p className="flex items-center gap-2 text-[13px] font-bold text-muted"><LuLock aria-hidden="true" className="size-4" /> {t("trade.creditLocked")}</p>
          <p className="mt-1 text-[26px] font-extrabold tabular-nums">{b ? eur(b.locked_cents) : "–"}</p>
          <p className="text-[12.5px] text-muted">{t("trade.creditLockedText")}</p>
        </div>
      </div>

      {drafts.status === "ok" && drafts.data.length > 0 && (
        <section aria-labelledby="mt-drafts">
          <h3 id="mt-drafts" className="mb-2 text-[16px] font-extrabold">{t("trade.drafts")}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {drafts.data.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => {
                  const cur = loadLocal();
                  if (cur.lines.length && !window.confirm(t("trade.replaceConfirm"))) return;
                  saveLocal({ v: 1, lines: d.items, method: cur.method, submitKey: newUid(), draftId: d.id, draftName: d.name });
                  navigate("/sell-trade");
                }} className="flex w-full items-center gap-3 rounded-tile border border-line bg-surface p-3 text-left hover:border-brand/50">
                  <LuFolderOpen aria-hidden="true" className="size-5 shrink-0 text-link" />
                  <span className="min-w-0 flex-1"><b className="block truncate">{d.name || t("trade.draftDefault")}</b><span className="text-[12.5px] text-muted">{t("trade.draftCards", { n: d.items.length })} · {new Date(d.updated_at).toLocaleDateString()}</span></span>
                  <LuArrowRight aria-hidden="true" className="size-4 text-faint" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="mt-list">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="mt-list" className="text-[16px] font-extrabold">{t("trade.myRequests")}</h3>
          <ButtonLink to="/sell-trade" size="sm" variant="outline">{t("trade.newList")}</ButtonLink>
        </div>
        {q.status === "loading" && <div className="h-24 animate-pulse rounded-tile bg-sunken" />}
        {q.status === "error" && <StateNotice kind="error" title={t("state.error")} />}
        {q.status === "ok" && q.data.length === 0 && <StateNotice kind="empty" title={t("trade.noRequests")} text={t("trade.noRequestsText")} action={<ButtonLink to="/sell-trade">{t("trade.title")}</ButtonLink>} />}
        {q.status === "ok" && q.data.length > 0 && (
          <ul className="space-y-2">{q.data.map((r) => <RequestCard key={r.id} r={r} onChanged={() => setV((x) => x + 1)} />)}</ul>
        )}
      </section>
    </div>
  );
}

function RequestCard({ r, onChanged }: { r: TradeRequest; onChanged: () => void }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(r.status === "offer_sent");
  const [d, setD] = useState<{ items: TradeItem[]; offers: TradeOffer[]; events: TradeEvent[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const eur = (c: number | null | undefined) => (c == null ? "–" : formatPrice(c, lang));
  useEffect(() => { if (open && !d && supabase) void fetchMyTrade(supabase, r.id).then(setD).catch(() => setErr(t("state.error"))); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const offer = d?.offers.find((o) => o.version === r.offer_version) ?? null;
  const est = r.payout_method === "cash" ? r.est_cash_cents : r.est_credit_cents;
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setErr("");
    try { await fn(); onChanged(); } catch (e) { setErr(t(`trade.err_${tradeErrorKey(e instanceof Error ? e.message : "")}`)); } finally { setBusy(false); }
  };
  return (
    <li className="rounded-tile border border-line bg-surface shadow-tile">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 p-4 text-left">
        <span className="font-mono text-[14px] font-bold">{r.ref}</span>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-bold", STATUS_TONE[r.status])}>{t(`trade.st_${r.status}`)}</span>
        <span className="text-[13px] text-muted">{new Date(r.created_at).toLocaleDateString()} · {t("trade.draftCards", { n: r.card_count })}</span>
        <span className="ml-auto text-right text-[14px]"><span className="block text-[12px] text-muted">{r.payout_method === "cash" ? t("trade.cash") : t("trade.credit")}</span><b className="tabular-nums">{eur(offer?.amount_cents ?? est)}</b></span>
        <LuChevronDown aria-hidden="true" className={cn("size-5 text-muted transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t border-line p-4">
          {!d && !err && <p className="flex items-center gap-2 text-[14px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> …</p>}
          {err && <p role="alert" className="mb-2 text-[14px] text-sale">{err}</p>}
          {d && (
            <div className="space-y-4">
              {r.status === "offer_sent" && offer && (
                <div className="rounded-[12px] border border-brand/40 bg-tint/30 p-4">
                  <p className="text-[15px] font-extrabold">{t("trade.offerReady", { v: offer.version })}</p>
                  <dl className="mt-2 grid gap-1 text-[14px] sm:grid-cols-3">
                    <div><dt className="text-[12px] text-muted">{t("trade.finalMarket")}</dt><dd className="font-bold tabular-nums">{eur(offer.market_cents)}</dd></div>
                    <div><dt className="text-[12px] text-muted">{t("trade.finalPct")}</dt><dd className="font-bold tabular-nums">{offer.pct} %</dd></div>
                    <div><dt className="text-[12px] text-muted">{offer.method === "cash" ? t("trade.cash") : t("trade.credit")}</dt><dd className="text-[18px] font-extrabold tabular-nums">{eur(offer.amount_cents)}</dd></div>
                  </dl>
                  {est != null && est !== offer.amount_cents && (
                    <p className="mt-2 rounded-[8px] bg-low/10 px-3 py-2 text-[13.5px] font-semibold text-ink">
                      {t("trade.offerDiff", { est: eur(est), now: eur(offer.amount_cents), d: eur(offer.amount_cents - est) })}
                    </p>
                  )}
                  {offer.comment && <p className="mt-2 whitespace-pre-line text-[14px]">{offer.comment}</p>}
                  {offer.valid_until && <p className="mt-1 text-[12.5px] text-muted">{t("trade.validUntil", { d: new Date(offer.valid_until).toLocaleDateString() })}</p>}
                  {offer.method === "credit" && <p className="mt-2 text-[12.5px] text-muted">{t("trade.creditLockNote")}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => void act(() => decideOffer(supabase!, r.id, offer.version, true))} className={button()}>{t("trade.accept")}</button>
                    <button type="button" disabled={busy} onClick={() => { if (window.confirm(t("trade.declineConfirm"))) void act(() => decideOffer(supabase!, r.id, offer.version, false)); }} className={button({ variant: "outline" })}>{t("trade.decline")}</button>
                    <Link to={`/info/contact?subject=${encodeURIComponent(r.ref)}`} className={button({ variant: "ghost" })}><LuMessageCircle aria-hidden="true" className="size-4" /> {t("trade.contactUs")}</Link>
                  </div>
                </div>
              )}

              <ul className="divide-y divide-line text-[13.5px]">
                {d.items.map((i) => {
                  const e = eff(i);
                  const changed = e.price_cents !== i.price_cents || e.qty !== i.qty || e.condition !== i.condition || e.lang !== i.lang || e.variant !== i.variant;
                  return (
                    <li key={i.id} className={cn("flex gap-3 py-2", i.accepted === false && "opacity-70")}>
                      <span className="min-w-0 flex-1">
                        <b className={cn(i.accepted === false && "line-through")}>{i.name}</b>
                        <span className="block text-[12px] text-muted">{[i.set_name, i.number ? `#${i.number}` : null].filter(Boolean).join(" · ")}</span>
                        <span className="block text-[12px]">{i.lang.toUpperCase()} · {i.condition} · {i.variant} · {i.qty} × {eur(i.price_cents)}</span>
                        {changed && i.accepted !== false && <span className="block text-[12px] font-semibold text-low">→ {e.lang.toUpperCase()} · {e.condition} · {e.variant} · {e.qty} × {eur(e.price_cents)}</span>}
                        {i.accepted === false && <span className="block text-[12px] font-semibold text-sale">{t("trade.itemRejected")}</span>}
                        {i.reason && <span className="block text-[12px] text-muted">{i.reason}</span>}
                      </span>
                      <span className="shrink-0 text-right font-semibold tabular-nums">{i.accepted === false ? "–" : eur(e.price_cents * e.qty)}</span>
                    </li>
                  );
                })}
              </ul>

              <ol className="space-y-1 border-l-2 border-line pl-3 text-[12.5px] text-muted">
                {d.events.map((ev) => <li key={ev.id}><span className="tabular-nums">{new Date(ev.at).toLocaleString()}</span> · {t(`trade.ev_${ev.action}`)}</li>)}
              </ol>

              {["submitted", "reviewing", "offer_sent", "accepted"].includes(r.status) && (
                <button type="button" disabled={busy} onClick={() => { if (window.confirm(t("trade.cancelConfirm"))) void act(() => cancelTrade(supabase!, r.id)); }}
                  className="text-[13px] font-semibold text-muted hover:text-sale">{t("trade.cancelRequest")}</button>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
