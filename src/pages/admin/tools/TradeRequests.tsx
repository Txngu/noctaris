import { useEffect, useMemo, useState } from "react";
import { LuArrowLeft, LuSearch, LuLoaderCircle, LuCheck, LuX, LuExternalLink, LuDownload, LuSend, LuPackageCheck, LuCircleCheck, LuBan, LuWallet, LuRefreshCw } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { button } from "../../../components/ui/Button";
import { CardImage } from "../../../components/ui/CardImage";
import { tradePayout, parsePrice } from "../../../shared/tradeMath.mjs";
import { VARIANTS, OTHER_VARIANT } from "../../../components/trade/tradeBits";
import { CONDITIONS } from "../../../data/types";
import {
  adminList, adminGet, adminItem, adminNote, adminOffer, adminStep, adminComplete, adminStats, adminAdjustCredit, photoUrl, eff,
  type AdminRow, type AdminTrade, type TradeItem, type TradeGame,
} from "../../../data/trade";

/**
 * Admin → Sell & Trade requests (owner spec §13–18, 2 Jan 2027).
 * Nothing is paid or credited automatically: the customer accepts the offer, you mark the cards as received and
 * checked, and only "Complete" unlocks the credit (or records the cash paid in person). Every step is in the history.
 */
const eur = (c: number | null | undefined) => (c == null ? "–" : formatPrice(Number(c), "en"));
const STATUS: Record<string, string> = {
  submitted: "New", reviewing: "Reviewing", offer_sent: "Waiting for customer", accepted: "Accepted – cards not here yet",
  received: "Cards received – check", completed: "Completed", declined: "Declined by customer", rejected: "Rejected", cancelled: "Cancelled",
};
const TONE: Record<string, string> = {
  submitted: "bg-brand/12 text-link", reviewing: "bg-brand/12 text-link", offer_sent: "bg-low/15 text-low", accepted: "bg-ok/12 text-ok",
  received: "bg-ok/12 text-ok", completed: "bg-ok/15 text-ok", declined: "bg-sunken text-muted", rejected: "bg-sale/10 text-sale", cancelled: "bg-sunken text-muted",
};
const pill = (s: string) => <span className={cn("whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-bold", TONE[s])}>{STATUS[s] ?? s}</span>;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^(trade|credit)_/, "").replace(/_/g, " ");

export function TradeRequests() {
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("trade"));
  if (openId) return <TradeDetail id={openId} onBack={() => setOpenId(null)} />;
  return <TradeListView onOpen={setOpenId} />;
}

function TradeListView({ onOpen }: { onOpen: (id: string) => void }) {
  const [status, setStatus] = useState("open");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"new" | "old" | "value">("new");
  const [rows, setRows] = useState<AdminRow[] | null>(null);
  const [err, setErr] = useState("");
  const [stats, setStats] = useState<Awaited<ReturnType<typeof adminStats>> | null>(null);
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const h = window.setTimeout(() => {
      setErr("");
      adminList(supabase!, status, q).then((r) => alive && setRows(r)).catch((e) => alive && setErr(/trade_admin_list|function/.test(String(e)) ? "Run supabase/shop46.sql first." : errText(e)));
    }, 250);
    return () => { alive = false; window.clearTimeout(h); };
  }, [status, q]);
  useEffect(() => { if (supabase) void adminStats(supabase).then(setStats).catch(() => undefined); }, []);
  const sorted = useMemo(() => {
    const r = [...(rows ?? [])];
    if (sort === "old") r.reverse();
    if (sort === "value") r.sort((a, b) => Number(b.est_market_cents) - Number(a.est_market_cents));
    return r;
  }, [rows, sort]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-extrabold tracking-tight">Sell &amp; Trade requests</h1>
        <p className="text-[14px] text-muted">Customers' lists. Estimates are not money – only completed trades count as paid or credited.</p>
      </div>
      {stats && (
        <dl className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {[
            ["To review", stats.to_review], ["Open", stats.open], ["Completed", stats.by_status.completed ?? 0],
            ["Cash paid (real)", eur(stats.cash_paid_cents)], ["Credit issued (real)", eur(stats.credit_issued_cents)], ["Credit locked", eur(stats.credit_locked_cents)],
            ["Cards acquired", stats.cards_acquired], ["Average completed", eur(stats.avg_completed_cents)], ["Avg. time to complete", stats.avg_hours == null ? "–" : `${stats.avg_hours} h`],
            ["Cash / credit requests", `${stats.method.cash ?? 0} / ${stats.method.credit ?? 0}`], ["Rejected", stats.by_status.rejected ?? 0],
            ["Top game", Object.entries(stats.games).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "–"],
          ].map(([k, v]) => (
            <div key={String(k)} className="rounded-tile border border-line bg-surface px-3.5 py-2.5"><dt className="text-[12px] text-muted">{k}</dt><dd className="text-[18px] font-extrabold tabular-nums">{v}</dd></div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search</span>
          <LuSearch aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, customer, e-mail or card" className="h-10 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
        </label>
        <label><span className="sr-only">Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[14px]">
            <option value="open">All open</option><option value="">Everything</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
        <label><span className="sr-only">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[14px]">
            <option value="new">Newest first</option><option value="old">Oldest first</option><option value="value">Highest value</option>
          </select></label>
      </div>
      <div aria-live="polite">
        {err && <p role="alert" className="text-[14px] text-sale">{err}</p>}
        {!rows && !err && <p className="flex items-center gap-2 text-[14px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Loading…</p>}
        {rows && rows.length === 0 && <p className="rounded-tile border border-dashed border-line p-8 text-center text-[14px] text-muted">No requests here.</p>}
      </div>
      {sorted.length > 0 && (
        <div className="overflow-x-auto rounded-tile border border-line bg-surface">
          <table className="w-full min-w-[860px] text-[13.5px]">
            <thead className="bg-sunken text-left text-[12px] text-muted">
              <tr>{["Reference", "Customer", "Sent", "Cards", "Customer value", "Method", "Estimate", "Offer", "Status"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sorted.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-sunken/60" onClick={() => onOpen(r.id)}>
                  <td className="px-3 py-2"><button type="button" onClick={(e) => { e.stopPropagation(); onOpen(r.id); }} className="font-mono font-bold text-link hover:underline">{r.ref}</button></td>
                  <td className="px-3 py-2"><b className="block">{r.contact?.name || r.contact?.full_name || "—"}</b><span className="text-[12px] text-muted">{r.contact?.email}</span></td>
                  <td className="px-3 py-2 tabular-nums">{new Date(r.created_at).toLocaleDateString()}</td>
                  <td className="px-3 py-2 tabular-nums">{r.item_count} / {r.card_count}</td>
                  <td className="px-3 py-2 tabular-nums">{eur(r.est_market_cents)}</td>
                  <td className="px-3 py-2">{r.payout_method === "cash" ? "Cash" : "Credit"} <span className="text-muted">{r.payout_method === "cash" ? r.cash_pct : r.credit_pct}%</span></td>
                  <td className="px-3 py-2 tabular-nums">{eur(r.payout_method === "cash" ? r.est_cash_cents : r.est_credit_cents)}</td>
                  <td className="px-3 py-2 tabular-nums">{r.offer ? `${eur(r.offer.amount_cents)} (v${r.offer.version})` : "—"}</td>
                  <td className="px-3 py-2">{pill(r.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PhotoThumb({ path }: { path: string }) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { if (supabase) void photoUrl(supabase, path).then(setU); }, [path]);
  return u ? <a href={u} target="_blank" rel="noopener noreferrer"><img src={u} alt="Customer photo" width={56} height={56} className="size-14 rounded-[6px] border border-line object-cover" /></a> : <span className="size-14 rounded-[6px] bg-sunken" />;
}

/** One card: customer value on the left, your check on the right. Saved with "Save card". */
function ItemRow({ i, locked, onSaved }: { i: TradeItem; locked: boolean; onSaved: () => void }) {
  const e = eff(i);
  const [f, setF] = useState({ lang: e.lang, condition: e.condition, variant: e.variant, qty: String(e.qty), price: (e.price_cents / 100).toFixed(2), accepted: i.accepted, reason: i.reason ?? "", note: i.a_note ?? "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const price = parsePrice(f.price);
  const qty = Number(f.qty);
  const dirty = f.lang !== e.lang || f.condition !== e.condition || f.variant !== e.variant || qty !== e.qty || price !== e.price_cents || f.accepted !== i.accepted || f.reason !== (i.reason ?? "") || f.note !== (i.a_note ?? "");
  const save = async (over?: Partial<typeof f>) => {
    const v = { ...f, ...over };
    const p = parsePrice(v.price); const q = Number(v.qty);
    if (p == null || !Number.isInteger(q) || q < 0 || q > 999) return setMsg("Check price and quantity.");
    setBusy(true); setMsg("");
    try {
      await adminItem(supabase!, i.id, {
        a_lang: v.lang !== i.lang ? v.lang : null, a_condition: v.condition !== i.condition ? v.condition : null, a_variant: v.variant !== i.variant ? v.variant : null,
        a_qty: q !== i.qty ? q : null, a_price_cents: p !== i.price_cents ? p : null, accepted: v.accepted, reason: v.reason, a_note: v.note,
      });
      onSaved();
    } catch (err) { setMsg(errText(err)); } finally { setBusy(false); }
  };
  const inp = "h-8 rounded-[6px] border border-line bg-surface px-1.5 text-[13px] disabled:opacity-60";
  return (
    <li className={cn("grid gap-3 p-3 lg:grid-cols-[52px_minmax(0,1fr)_minmax(0,1.5fr)]", f.accepted === false && "bg-sale/5", f.accepted === true && "bg-ok/5")}>
      <CardImage src={i.image} alt="" label={i.name} className="aspect-[63/88] w-[52px] rounded-[4px]" />
      <div className="min-w-0 text-[13px]">
        <b className="block text-[14px]">#{i.pos} {i.name}</b>
        <span className="block text-muted">{[i.game, i.set_name, i.set_code, i.number ? `#${i.number}` : null, i.card_id ? `card ${i.card_id}` : "not in catalogue"].filter(Boolean).join(" · ")}</span>
        <span className="mt-1 block"><span className="text-muted">Customer:</span> {i.lang.toUpperCase()} · {i.condition} · {i.variant} · {i.qty} × {eur(i.price_cents)} = <b>{eur(i.price_cents * i.qty)}</b></span>
        {i.cm_url && <a href={i.cm_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-0.5 inline-flex items-center gap-1 text-link hover:underline">Cardmarket link <LuExternalLink className="size-3.5" /></a>}
        {i.note && <span className="mt-0.5 block italic text-muted">“{i.note}”</span>}
        {i.photos.length > 0 && <span className="mt-1.5 flex gap-1.5">{i.photos.map((p) => <PhotoThumb key={p} path={p} />)}</span>}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-end gap-1.5 text-[12px]">
          <label>Lang.<br /><input value={f.lang} disabled={locked} onChange={(x) => setF({ ...f, lang: x.target.value.toLowerCase().slice(0, 10) })} className={cn(inp, "w-16")} /></label>
          <label>Cond.<br /><select value={f.condition} disabled={locked} onChange={(x) => setF({ ...f, condition: x.target.value })} className={inp}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Variant<br /><select value={f.variant} disabled={locked} onChange={(x) => setF({ ...f, variant: x.target.value })} className={inp}>
            {[...new Set([f.variant, ...(VARIANTS[i.game as TradeGame] ?? ["Normal"]), OTHER_VARIANT])].map((v) => <option key={v}>{v}</option>)}</select></label>
          <label>Qty<br /><input value={f.qty} disabled={locked} inputMode="numeric" onChange={(x) => setF({ ...f, qty: x.target.value.replace(/\D/g, "").slice(0, 3) })} className={cn(inp, "w-12 text-right")} /></label>
          <label>Price €<br /><input value={f.price} disabled={locked} inputMode="decimal" onChange={(x) => setF({ ...f, price: x.target.value })} aria-invalid={price == null} className={cn(inp, "w-20 text-right", price == null && "border-sale")} /></label>
          <span className="pb-1.5 font-bold tabular-nums">= {price == null || !Number.isFinite(qty) ? "–" : eur(price * qty)}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <input value={f.reason} disabled={locked} onChange={(x) => setF({ ...f, reason: x.target.value.slice(0, 1000) })} placeholder="Explanation for the customer (why changed / rejected)" className={cn(inp, "min-w-[200px] flex-1")} />
          <input value={f.note} disabled={locked} onChange={(x) => setF({ ...f, note: x.target.value.slice(0, 1000) })} placeholder="Internal note" className={cn(inp, "min-w-[140px] flex-1")} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={locked || busy} onClick={() => { setF({ ...f, accepted: true }); void save({ accepted: true }); }} className={cn(button({ size: "sm", variant: f.accepted === true ? "primary" : "outline" }))}><LuCheck className="size-4" /> Accept</button>
          <button type="button" disabled={locked || busy} onClick={() => { setF({ ...f, accepted: false }); void save({ accepted: false }); }} className={cn(button({ size: "sm", variant: "outline" }), f.accepted === false && "border-sale text-sale")}><LuX className="size-4" /> Reject</button>
          {dirty && <button type="button" disabled={locked || busy} onClick={() => void save()} className={button({ size: "sm", variant: "ghost" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : null} Save card</button>}
          {i.accepted == null && <span className="text-[12px] font-semibold text-low">Not decided</span>}
          {msg && <span role="alert" className="text-[12px] text-sale">{msg}</span>}
        </div>
      </div>
    </li>
  );
}

function TradeDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<AdminTrade | null>(null);
  const [err, setErr] = useState("");
  const [v, setV] = useState(0);
  const [note, setNote] = useState("");
  const [comment, setComment] = useState("");
  const [pct, setPct] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payNote, setPayNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!supabase) return;
    void adminGet(supabase, id).then((x) => { setD(x); setNote(x.admin_note ?? ""); }).catch((e) => setErr(errText(e)));
  }, [id, v]);
  if (err) return <div className="space-y-3"><Back onBack={onBack} /><p role="alert" className="text-sale">{err}</p></div>;
  if (!d) return <p className="flex items-center gap-2 text-[14px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Loading…</p>;

  const final = ["completed", "rejected", "cancelled", "declined"].includes(d.status);
  const offer = d.offers.find((o) => o.version === d.offer_version) ?? null;
  const savedPct = d.payout_method === "cash" ? d.cash_pct : d.credit_pct;
  const usePct = pct.trim() ? Number(pct.replace(",", ".")) : savedPct;
  const market = d.items.filter((i) => i.accepted).reduce((s, i) => s + eff(i).price_cents * eff(i).qty, 0);
  const preview = usePct != null && Number.isFinite(usePct) ? tradePayout(market, usePct) : null;
  const undecided = d.items.filter((i) => i.accepted == null).length;
  const est = d.payout_method === "cash" ? d.est_cash_cents : d.est_credit_cents;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: ok }); setV((x) => x + 1); } catch (e) { setMsg({ ok: false, text: errText(e) }); } finally { setBusy(false); }
  };
  const csv = () => {
    // Accepted cards for the Excel workflow. How the purchase cost is booked is still your decision – not in this file.
    const rows = [["Reference", "Pos", "Game", "Name", "Set", "Set code", "Number", "Language", "Condition", "Variant", "Quantity", "Verified market price EUR", "Catalogue card id"],
      ...d.items.filter((i) => i.accepted).map((i) => { const e = eff(i); return [d.ref, i.pos, i.game, i.name, i.set_name ?? "", i.set_code ?? "", i.number ?? "", e.lang, e.condition, e.variant, e.qty, (e.price_cents / 100).toFixed(2), i.card_id ?? ""]; })];
    const text = rows.map((r) => r.map((c) => { const s = String(c); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }));
    a.download = `${d.ref}-accepted-cards.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-5">
      <Back onBack={onBack} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-[24px] font-extrabold">{d.ref}</h1>{pill(d.status)}
        <button type="button" onClick={() => setV((x) => x + 1)} className={button({ variant: "ghost", size: "sm" })}><LuRefreshCw className="size-4" /> Reload</button>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Box title="Customer">
          <b className="block">{d.contact?.name || d.contact?.full_name || "—"}</b>
          <span className="block">{d.contact?.email ?? "—"}</span><span className="block">{d.contact?.phone ?? ""}</span>
          {d.user_id == null && <span className="block font-semibold text-sale">Account deleted</span>}
          {d.credit && <span className="mt-1 block text-[12.5px] text-muted">Credit: {eur(d.credit.available_cents)} available · {eur(d.credit.locked_cents)} locked</span>}
        </Box>
        <Box title="Request">
          <span className="block">Sent {new Date(d.created_at).toLocaleString()}</span>
          <span className="block">{d.item_count} cards · {d.card_count} pieces · customer value <b>{eur(d.est_market_cents)}</b></span>
          <span className="block">Wants <b>{d.payout_method === "cash" ? "cash" : "store credit"}</b> at {savedPct}% → estimate <b>{eur(est)}</b></span>
          <span className="block text-[12px] text-muted">Percent saved with the request: cash {d.cash_pct ?? "off"} / credit {d.credit_pct ?? "off"}</span>
          {d.customer_note && <span className="mt-1 block italic">“{d.customer_note}”</span>}
        </Box>
        <Box title="Internal note (customer never sees it)">
          <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 4000))} rows={3} className="w-full rounded-[8px] border border-line bg-surface p-2 text-[13px]" />
          {note !== (d.admin_note ?? "") && <button type="button" disabled={busy} onClick={() => void run(() => adminNote(supabase!, d.id, note), "Note saved.")} className={cn(button({ size: "sm", variant: "outline" }), "mt-1")}>Save note</button>}
        </Box>
      </div>

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[17px] font-extrabold">Cards {undecided > 0 && <span className="text-[13px] font-semibold text-low">· {undecided} not decided</span>}</h2>
          <button type="button" onClick={csv} disabled={!d.items.some((i) => i.accepted)} className={button({ variant: "outline", size: "sm" })}><LuDownload className="size-4" /> Accepted cards (CSV for Excel)</button>
        </div>
        <ul className="divide-y divide-line rounded-tile border border-line bg-surface">{d.items.map((i) => <ItemRow key={`${i.id}-${v}`} i={i} locked={final} onSaved={() => setV((x) => x + 1)} />)}</ul>
      </section>

      {msg && <p role={msg.ok ? "status" : "alert"} className={cn("text-[14px] font-semibold", msg.ok ? "text-ok" : "text-sale")}>{msg.text}</p>}

      {!final && (
        <section className="grid gap-3 lg:grid-cols-2">
          <Box title={offer ? `Send a new offer (now v${offer.version})` : "Send the offer"}>
            <p className="text-[13px]">Accepted cards: <b>{eur(market)}</b> × {usePct ?? "–"}% = <b className="text-[16px]">{eur(preview)}</b>
              {est != null && preview != null && preview !== est && <span className="ml-1 font-semibold text-low">({preview > est ? "+" : ""}{eur(preview - est)} vs. estimate)</span>}</p>
            <label className="mt-2 block text-[12px]">Other percent for this trade only (empty = {savedPct}% saved with the request)
              <input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" placeholder={String(savedPct ?? "")} className="mt-0.5 h-9 w-28 rounded-[8px] border border-line bg-surface px-2 text-[14px]" /></label>
            <label className="mt-2 block text-[12px]">Message to the customer
              <textarea value={comment} onChange={(e) => setComment(e.target.value.slice(0, 4000))} rows={2} className="mt-0.5 w-full rounded-[8px] border border-line bg-surface p-2 text-[13px]" /></label>
            {offer?.decision === "accepted" && <p className="mt-1 text-[12.5px] font-semibold text-low">The customer already accepted v{offer.version}. A new offer needs a new yes{d.payout_method === "credit" ? " – the locked credit is released until then" : ""}.</p>}
            <button type="button" disabled={busy || undecided > 0} onClick={() => void run(() => adminOffer(supabase!, d.id, comment, pct.trim() ? Number(pct.replace(",", ".")) : null), "Offer sent – the customer sees it in their account.")}
              className={cn(button({ size: "sm" }), "mt-2")}><LuSend className="size-4" /> {offer ? "Send revised offer" : "Send offer"}</button>
            {undecided > 0 && <p className="mt-1 text-[12px] text-muted">Accept or reject every card first.</p>}
          </Box>
          <Box title="Next steps">
            {d.status === "accepted" && (
              <button type="button" disabled={busy} onClick={() => { if (window.confirm("The cards are here and you will check them now?")) void run(() => adminStep(supabase!, d.id, "received"), "Marked as received."); }}
                className={button({ size: "sm" })}><LuPackageCheck className="size-4" /> Cards received</button>
            )}
            {d.status === "received" && offer && (
              <div className="space-y-2">
                <p className="text-[13px]">Check every card. If something is different, change the card above and send a revised offer. If all is right:</p>
                {offer.method === "cash" ? (
                  <>
                    <input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Receipt / reference (optional)" className="h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[13px]" />
                    <input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Note, e.g. paid in cash at the stand" className="h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[13px]" />
                    <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Record ${eur(offer.amount_cents)} as PAID IN PERSON? This can only be done once.`)) void run(() => adminComplete(supabase!, d.id, payRef, payNote), "Completed – cash payment recorded."); }}
                      className={button({ size: "sm" })}><LuCircleCheck className="size-4" /> Complete: paid {eur(offer.amount_cents)} in person</button>
                    <p className="text-[12px] text-muted">The website never sends money. This only records that you paid.</p>
                  </>
                ) : (
                  <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Unlock ${eur(offer.amount_cents)} store credit for the customer? This can only be done once.`)) void run(() => adminComplete(supabase!, d.id, "", ""), "Completed – credit unlocked."); }}
                    className={button({ size: "sm" })}><LuWallet className="size-4" /> Complete: unlock {eur(offer.amount_cents)} credit</button>
                )}
              </div>
            )}
            {!["accepted", "received"].includes(d.status) && <p className="text-[13px] text-muted">{d.status === "offer_sent" ? "Waiting for the customer to accept or decline." : "Check the cards and send the offer."}</p>}
            <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
              <button type="button" disabled={busy} onClick={() => { const r = window.prompt("Reason for the customer (rejecting the whole request):"); if (r != null) void run(() => adminStep(supabase!, d.id, "reject", r), "Request rejected."); }}
                className={cn(button({ size: "sm", variant: "outline" }), "text-sale")}><LuBan className="size-4" /> Reject request</button>
              <button type="button" disabled={busy} onClick={() => { const r = window.prompt("Why is it cancelled?"); if (r != null) void run(() => adminStep(supabase!, d.id, "cancel", r), "Request cancelled."); }}
                className={button({ size: "sm", variant: "ghost" })}>Cancel request</button>
            </div>
          </Box>
        </section>
      )}
      {d.status === "completed" && (
        <p className="rounded-tile border border-ok/30 bg-ok/8 p-3 text-[14px]">Completed {d.completed_at ? new Date(d.completed_at).toLocaleString() : ""}.
          {d.paid_at && <> Cash recorded as paid {new Date(d.paid_at).toLocaleString()}{d.paid_ref ? ` · ref ${d.paid_ref}` : ""}{d.paid_note ? ` · ${d.paid_note}` : ""}.</>}</p>
      )}
      {d.user_id && <CreditAdjust user={d.user_id} onDone={() => setV((x) => x + 1)} />}

      <section className="grid gap-3 lg:grid-cols-2">
        <Box title="Offers">
          {d.offers.length === 0 ? <p className="text-[13px] text-muted">No offer yet.</p> : (
            <ul className="space-y-1.5 text-[13px]">{d.offers.map((o) => (
              <li key={o.id}><b>v{o.version}</b> · {new Date(o.created_at).toLocaleString()} · {eur(o.market_cents)} × {o.pct}% = <b>{eur(o.amount_cents)}</b> · {o.decision ? `${o.decision} ${o.decided_at ? new Date(o.decided_at).toLocaleString() : ""}` : o.version === d.offer_version ? "open" : "replaced"}{o.comment ? <span className="block text-muted">“{o.comment}”</span> : null}</li>
            ))}</ul>
          )}
        </Box>
        <Box title="History (complete, never changed)">
          <ol className="max-h-72 space-y-1 overflow-auto text-[12.5px]">{d.events.map((e) => (
            <li key={e.id}><span className="tabular-nums text-muted">{new Date(e.at).toLocaleString()}</span> · <b>{e.role}</b> · {e.action}{!e.visible && <span className="text-faint"> (internal)</span>}
              {Object.keys(e.detail ?? {}).length > 0 && <span className="block truncate font-mono text-[11px] text-faint">{JSON.stringify(e.detail)}</span>}</li>
          ))}</ol>
        </Box>
      </section>
    </div>
  );
}

function CreditAdjust({ user, onDone }: { user: string; onDone: () => void }) {
  const [amt, setAmt] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const cents = (() => { const neg = amt.trim().startsWith("-"); const p = parsePrice(amt.replace(/^[-+]/, "")); return p == null ? null : neg ? -p : p; })();
  return (
    <details className="rounded-tile border border-line bg-surface p-4">
      <summary className="cursor-pointer text-[14px] font-bold">Correct this customer's available credit</summary>
      <p className="mt-1 text-[12.5px] text-muted">For example when credit was used in person. Negative = take off. It can never go below 0. Every change is saved with your name and reason.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="-12,50 or 5" inputMode="decimal" className="h-9 w-32 rounded-[8px] border border-line bg-surface px-2 text-[13px]" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason (needed)" className="h-9 min-w-[220px] flex-1 rounded-[8px] border border-line bg-surface px-2 text-[13px]" />
        <button type="button" disabled={busy || cents == null || cents === 0 || note.trim().length < 3} onClick={async () => {
          if (!window.confirm(`${cents! > 0 ? "Add" : "Take off"} ${eur(Math.abs(cents!))}?`)) return;
          setBusy(true); setMsg("");
          try { const b = await adminAdjustCredit(supabase!, user, cents!, note.trim(), key); setMsg(`Saved. Now ${eur(b.available_cents)} available.`); setAmt(""); setNote(""); setKey(crypto.randomUUID()); onDone(); }
          catch (e) { setMsg(errText(e)); } finally { setBusy(false); }
        }} className={button({ size: "sm", variant: "outline" })}>Save</button>
      </div>
      {msg && <p role="status" className="mt-1 text-[13px]">{msg}</p>}
    </details>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-tile border border-line bg-surface p-4 text-[13.5px]"><h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-muted">{title}</h3>{children}</div>;
}
function Back({ onBack }: { onBack: () => void }) {
  return <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-link hover:underline"><LuArrowLeft className="size-4" /> All requests</button>;
}
