import { useEffect, useState } from "react";
import { LuExternalLink, LuPackage, LuTruck, LuCircleCheck, LuReceipt, LuChevronDown } from "react-icons/lu";
import { supabase } from "../../lib/supabase";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { Link } from "../../lib/router";
import { button, ButtonLink } from "../ui/Button";
import { formatPrice } from "../../lib/format";
import { cn } from "../../lib/cn";
import { CardImage } from "../ui/CardImage";

/**
 * Account → Orders (owner, 30 Dec 2026: "you only see paid, being packed – not what you ordered").
 * Every order shows what was bought (picture, name, quantity, price), the totals, the steps and the parcel link.
 * RLS: a customer only ever gets their own orders and order lines.
 */

type Line = { name: string; unit_cents: number; qty: number; product_id: string | null };
type Order = {
  id: string; number: number; status: string; created_at: string; shipped_at: string | null;
  tracking_number: string | null; tracking_carrier: string | null; tracking_url: string | null;
  subtotal_cents: number | null; shipping_cents: number | null; total_cents: number; order_items: Line[];
};
type Pic = { id: string; slug: string; image: string | null };
type Settings = { tracking_url_template: string | null; tracking_carrier: string | null };

const FIELDS = "id,number,status,created_at,shipped_at,tracking_number,tracking_carrier,tracking_url,subtotal_cents,shipping_cents,total_cents,order_items(name,unit_cents,qty,product_id)";

export function OrdersList() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [pics, setPics] = useState<Map<string, Pic>>(new Map());
  const [settings, setSettings] = useState<Settings | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    if (!supabase || !user) return;
    let live = true;
    (async () => {
      const [o, s] = await Promise.all([
        supabase!.from("orders").select(FIELDS).neq("status", "pending").order("created_at", { ascending: false }).limit(50),
        supabase!.from("shop_settings").select("tracking_url_template,tracking_carrier").eq("id", 1).maybeSingle(),
      ]);
      if (!live) return;
      if (o.error) return setErr(true);
      const list = (o.data ?? []) as unknown as Order[];
      setOrders(list);
      setSettings((s.data as Settings | null) ?? null);
      // Pictures and links of the bought products (products that were removed simply show no picture).
      const ids = [...new Set(list.flatMap((x) => x.order_items.map((l) => l.product_id)).filter((x): x is string => !!x))];
      if (!ids.length) return;
      const { data } = await supabase!.from("product_cards").select("id,slug,card_image,images").in("id", ids.slice(0, 300));
      if (!live) return;
      setPics(new Map(((data ?? []) as { id: string; slug: string; card_image: string | null; images: string[] | null }[]).map((p) => [p.id, { id: p.id, slug: p.slug, image: p.images?.[0] ?? p.card_image }])));
    })();
    return () => { live = false; };
  }, [user]);

  if (err) return <p className="text-[14px] text-sale" role="alert">{t("track.error")}</p>;
  if (!orders) return <div className="space-y-3" aria-busy="true">{[0, 1].map((i) => <div key={i} className="h-40 animate-pulse rounded-tile bg-sunken" />)}</div>;
  if (!orders.length) {
    return (
      <div className="rounded-tile border border-dashed border-line px-5 py-12 text-center">
        <LuReceipt aria-hidden="true" className="mx-auto size-8 text-faint" />
        <p className="mt-3 text-[15px] font-semibold">{t("track.noOrders")}</p>
        <ButtonLink to="/singles" variant="outline" className="mt-4">{t("cart.continue")}</ButtonLink>
      </div>
    );
  }
  return <div className="space-y-4">{orders.map((o, i) => <OrderCard key={o.id} o={o} pics={pics} settings={settings} open={i === 0} />)}</div>;
}

const STEPS = ["ordered", "packing", "shipped"] as const;

function OrderCard({ o, pics, settings, open: startOpen }: { o: Order; pics: Map<string, Pic>; settings: Settings | null; open: boolean }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(startOpen);
  const day = (s: string) => new Date(s).toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" });
  const stopped = o.status === "cancelled" || o.status === "refunded";
  const reached = o.status === "shipped" ? 3 : o.status === "paid" ? 2 : 1;
  const count = o.order_items.reduce((n, l) => n + l.qty, 0);
  const carrier = o.tracking_carrier ?? settings?.tracking_carrier ?? null;
  const parcel = !o.tracking_number ? null : o.tracking_url || (settings?.tracking_url_template ? settings.tracking_url_template.replaceAll("{code}", encodeURIComponent(o.tracking_number)) : null);
  const thumbs = o.order_items.slice(0, 4);

  return (
    <article className="overflow-hidden rounded-tile border border-line bg-surface shadow-tile">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 text-left transition hover:bg-sunken/50 sm:px-5">
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-extrabold">{t("track.order")} #{o.number}</span>
          <span className="block text-[13px] text-muted">{day(o.created_at)} · {t(count === 1 ? "account.item" : "account.items", { n: count })} · <b className="text-ink">{formatPrice(o.total_cents, lang)}</b></span>
        </span>
        {!open && (
          <span className="hidden items-center -space-x-2 sm:flex" aria-hidden="true">
            {thumbs.map((l, i) => {
              const p = l.product_id ? pics.get(l.product_id) : undefined;
              return <span key={i} className="grid h-12 w-9 place-items-center overflow-hidden rounded-[4px] bg-sunken ring-2 ring-surface">{p?.image ? <CardImage src={p.image} alt="" className="size-full" /> : null}</span>;
            })}
          </span>
        )}
        <StatusPill status={o.status} />
        <LuChevronDown aria-hidden="true" className={cn("size-5 shrink-0 text-faint transition", open && "rotate-180")} />
      </button>

      {open && (
        <div className="border-t border-line px-4 py-4 sm:px-5">
          {stopped ? (
            <p className="text-[14px] font-semibold text-sale">{t(`track.status_${o.status}`)}</p>
          ) : (
            <ol className="grid grid-cols-3 gap-2" aria-label={t(`track.status_${o.status}`)}>
              {STEPS.map((s, i) => {
                const done = i < reached;
                const Icon = s === "ordered" ? LuCircleCheck : s === "packing" ? LuPackage : LuTruck;
                return (
                  <li key={s} aria-current={i === reached - 1 ? "step" : undefined}
                    className={cn("flex items-center gap-2 rounded-[8px] px-3 py-2 text-[13px] font-semibold", done ? "bg-ok/12 text-ok" : "bg-sunken text-faint")}>
                    <Icon aria-hidden="true" className="size-4 shrink-0" /> <span className="leading-tight">{t(`track.step_${s}`)}</span>
                  </li>
                );
              })}
            </ol>
          )}

          <h3 className="mt-5 text-[14px] font-bold">{t("track.items")}</h3>
          <ul className="mt-2 divide-y divide-line">
            {o.order_items.map((l, i) => {
              const p = l.product_id ? pics.get(l.product_id) : undefined;
              const body = (
                <>
                  <span className="grid h-[68px] w-[49px] shrink-0 place-items-center overflow-hidden rounded-[5px] bg-sunken">
                    {p?.image ? <CardImage src={p.image} alt="" className="size-full" /> : <LuPackage aria-hidden="true" className="size-5 text-faint" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-[14px] font-semibold">{l.name}</span>
                    <span className="block text-[12.5px] text-muted">{l.qty} × {formatPrice(l.unit_cents, lang)}</span>
                  </span>
                  <span className="shrink-0 text-[14px] font-bold">{formatPrice(l.unit_cents * l.qty, lang)}</span>
                </>
              );
              return (
                <li key={i}>
                  {p ? <Link to={`/product/${p.slug}`} className="flex items-center gap-3 py-2.5 hover:text-link">{body}</Link> : <div className="flex items-center gap-3 py-2.5">{body}</div>}
                </li>
              );
            })}
          </ul>

          <dl className="mt-3 space-y-1 border-t border-line pt-3 text-[13.5px]">
            {o.subtotal_cents != null && <div className="flex justify-between"><dt className="text-muted">{t("track.subtotal")}</dt><dd>{formatPrice(o.subtotal_cents, lang)}</dd></div>}
            {o.shipping_cents != null && <div className="flex justify-between"><dt className="text-muted">{t("track.shipping")}</dt><dd>{o.shipping_cents === 0 ? t("track.free") : formatPrice(o.shipping_cents, lang)}</dd></div>}
            <div className="flex justify-between text-[15px] font-extrabold"><dt>{t("track.total")}</dt><dd>{formatPrice(o.total_cents, lang)}</dd></div>
          </dl>

          {!stopped && (o.tracking_number ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[10px] bg-sunken px-3 py-2.5">
              <span className="text-[13px]">{t("track.trackingNo")}{carrier ? ` (${carrier})` : ""}: <b className="font-mono">{o.tracking_number}</b>{o.shipped_at ? <span className="text-muted"> · {t("track.shippedOn", { date: day(o.shipped_at) })}</span> : null}</span>
              {parcel && /^https:\/\//i.test(parcel) && (
                <a href={parcel} target="_blank" rel="noopener noreferrer" className={cn(button({ size: "sm", variant: "outline" }), "ml-auto")}><LuExternalLink aria-hidden="true" className="size-4" /> {t("track.trackParcel")}</a>
              )}
            </div>
          ) : o.status === "paid" && <p className="mt-4 text-[13px] text-muted">{t("track.noTracking")}</p>)}
        </div>
      )}
    </article>
  );
}

function StatusPill({ status }: { status: string }) {
  const { t } = useI18n();
  const tone = status === "shipped" ? "bg-ok/12 text-ok" : status === "paid" ? "bg-tint text-tint-ink" : "bg-sale/10 text-sale";
  return <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold", tone)}>{t(`track.pill_${status}`)}</span>;
}
