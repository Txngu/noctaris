import { useEffect, useState, type FormEvent } from "react";
import { LuExternalLink, LuPackage, LuSearch, LuTruck } from "react-icons/lu";
import { supabase } from "../../lib/supabase";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { useLocation } from "../../lib/router";
import { PageHero } from "../../components/layout/PageHero";
import { button, ButtonLink } from "../../components/ui/Button";
import { formatPrice } from "../../lib/format";
import { cn } from "../../lib/cn";

// Parcel tracking: the admin adds the tracking number when marking an order as shipped (Admin → To pack / Orders).
// Signed-in customers see their orders in the account; guests use order number + e-mail (shop37.sql, order_tracking).

type Tracked = { number: number; status: string; created_at: string; shipped_at: string | null; tracking_number: string | null; tracking_carrier: string | null; tracking_link: string | null };
type Settings = { tracking_url_template: string | null; tracking_carrier: string | null };

const STEPS = ["paid", "shipped"] as const;

/** Status, steps and the tracking number/link of one order. */
function OrderStatus({ o, total }: { o: Tracked; total?: number }) {
  const { t, lang } = useI18n();
  const day = (s: string) => new Date(s).toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" });
  const reached = o.status === "shipped" ? 2 : o.status === "paid" ? 1 : 0;
  const stopped = o.status === "cancelled" || o.status === "refunded";
  return (
    <div className="rounded-tile border border-line bg-surface p-4 shadow-tile">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[15px] font-extrabold">{t("track.order")} #{o.number}</p>
        <p className="text-[12.5px] text-muted">{t("track.orderedOn", { date: day(o.created_at) })}{total != null ? ` · ${formatPrice(total, lang)}` : ""}</p>
      </div>
      {stopped ? (
        <p className="mt-2 text-[14px] font-semibold text-sale">{t(`track.status_${o.status}`)}</p>
      ) : (
        <ol className="mt-3 grid grid-cols-2 gap-2" aria-label={t(`track.status_${o.status}`)}>
          {STEPS.map((s, i) => (
            <li key={s} className={cn("flex items-center gap-2 rounded-[8px] px-3 py-2 text-[13px] font-semibold", i < reached ? "bg-ok/12 text-ok" : "bg-sunken text-faint")} aria-current={i === reached - 1 ? "step" : undefined}>
              {s === "paid" ? <LuPackage className="size-4 shrink-0" /> : <LuTruck className="size-4 shrink-0" />} {t(`track.status_${s}`)}
            </li>
          ))}
        </ol>
      )}
      {o.status === "shipped" && o.shipped_at && <p className="mt-2 text-[13px] text-muted">{t("track.shippedOn", { date: day(o.shipped_at) })}</p>}
      {!stopped && (o.tracking_number ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
          <span className="text-[13px]">{t("track.trackingNo")}{o.tracking_carrier ? ` (${o.tracking_carrier})` : ""}: <b className="font-mono">{o.tracking_number}</b></span>
          {o.tracking_link && /^https:\/\//i.test(o.tracking_link) && (
            <a href={o.tracking_link} target="_blank" rel="noopener noreferrer" className={button({ size: "sm", variant: "outline" })}><LuExternalLink className="size-4" /> {t("track.trackParcel")}</a>
          )}
        </div>
      ) : o.status === "paid" && <p className="mt-3 border-t border-line pt-3 text-[13px] text-muted">{t("track.noTracking")}</p>)}
    </div>
  );
}

const link = (code: string | null, own: string | null, s: Settings | null) =>
  !code ? null : own || (s?.tracking_url_template ? s.tracking_url_template.replaceAll("{code}", encodeURIComponent(code)) : null);

/** Account page: the customer's own orders (RLS: only their own). */
export function MyOrders({ className = "mt-8" }: { className?: string } = {}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [list, setList] = useState<(Tracked & { total_cents: number })[] | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!supabase || !user) return;
    (async () => {
      const [o, s] = await Promise.all([
        supabase!.from("orders").select("number,status,created_at,shipped_at,tracking_number,tracking_carrier,tracking_url,total_cents").neq("status", "pending").order("created_at", { ascending: false }).limit(50),
        supabase!.from("shop_settings").select("tracking_url_template,tracking_carrier").eq("id", 1).maybeSingle(),
      ]);
      if (o.error) {
        // before shop37.sql: without the tracking columns
        const old = await supabase!.from("orders").select("number,status,created_at,total_cents").neq("status", "pending").order("created_at", { ascending: false }).limit(50);
        if (old.error) return setErr(true);
        return setList((old.data ?? []).map((x) => ({ ...(x as Tracked & { total_cents: number }), shipped_at: null, tracking_number: null, tracking_carrier: null, tracking_link: null })));
      }
      const st = (s.data as Settings | null) ?? null;
      setList(((o.data ?? []) as (Tracked & { tracking_url: string | null; total_cents: number })[]).map((x) => ({ ...x, tracking_carrier: x.tracking_carrier ?? st?.tracking_carrier ?? null, tracking_link: link(x.tracking_number, x.tracking_url, st) })));
    })();
  }, [user]);
  if (!user) return null;
  return (
    <section className={className} aria-labelledby="my-orders">
      <h2 id="my-orders" className="text-[20px] font-extrabold tracking-tight">{t("track.myOrders")}</h2>
      {err ? <p className="mt-3 text-[14px] text-sale">{t("track.error")}</p>
        : !list ? <div className="mt-3 h-24 animate-pulse rounded-tile bg-sunken" />
        : !list.length ? <div className="mt-3 rounded-tile border border-dashed border-line px-5 py-8 text-center"><p className="text-[14.5px] text-muted">{t("track.noOrders")}</p><ButtonLink to="/einzelkarten" variant="outline" className="mt-4">{t("cart.continue")}</ButtonLink></div>
        : <div className="mt-3 space-y-3">{list.map((o) => <OrderStatus key={o.number} o={o} total={o.total_cents} />)}</div>}
    </section>
  );
}

/** /bestellung/verfolgen – guests (and anyone) with order number + e-mail. */
export function TrackPage() {
  const { t } = useI18n();
  const { query } = useLocation();
  const [num, setNum] = useState(query.get("order") ?? "");
  const [email, setEmail] = useState("");
  const [res, setRes] = useState<Tracked | null | "none" | "error">(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = Number(num.replace(/[^0-9]/g, ""));
    if (!supabase || !n || !email.trim()) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("order_tracking", { p_number: n, p_email: email.trim() });
    setBusy(false);
    if (error) return setRes("error");
    const row = Array.isArray(data) ? (data[0] as Tracked | undefined) : undefined;
    setRes(row ?? "none");
  };
  const input = "mt-1 block h-11 w-full rounded-[8px] border border-line bg-surface px-3 text-[14.5px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";
  return (
    <>
      <PageHero crumbs={[{ label: t("track.title") }]} titleA="" titleB={t("track.title")} text={t("track.intro")} compact />
      <div className="container-x max-w-xl py-8">
        <form onSubmit={submit} className="grid gap-3 rounded-tile border border-line bg-surface p-5 shadow-tile sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
          <label className="text-[13px] font-semibold">{t("track.number")}<input inputMode="numeric" required value={num} onChange={(e) => setNum(e.target.value)} placeholder="1042" className={input} /></label>
          <label className="text-[13px] font-semibold">{t("track.email")}<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} /></label>
          <button disabled={busy} className={cn(button(), "h-11")}><LuSearch className="size-4" /> {t("track.find")}</button>
        </form>
        <div className="mt-5" aria-live="polite">
          {res === "none" && <p className="text-[14px] text-sale">{t("track.notFound")}</p>}
          {res === "error" && <p className="text-[14px] text-sale">{t("track.error")}</p>}
          {res && typeof res === "object" && <OrderStatus o={res} />}
        </div>
      </div>
    </>
  );
}
