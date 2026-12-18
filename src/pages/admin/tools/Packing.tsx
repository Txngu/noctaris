import { useCallback, useEffect, useState } from "react";
import { LuPackage, LuTriangleAlert, LuLoaderCircle, LuTruck, LuRefreshCw } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { formatPrice } from "../../../lib/format";
import { CardImage } from "../../../components/ui/CardImage";
import { OrderPicking } from "./OrderPicking";

// What has been sold and must be packed. A paid order already took its pieces out of stock
// (database function order_paid, called by the Stripe webhook) – customers no longer see them.
// Here the admin sees every sold piece with all details for packing, and marks the order as shipped.

type Item = { id: number; name: string; qty: number; unit_cents: number; product: { sku: string | null; set_name: string | null; card_number: string | null; condition: string | null; card_language: string | null; product_language: string | null; stock: number; images: string[] | null; kind: string } | null };
type Order = { id: string; number: number; status: string; test_mode?: boolean; payment_note?: string | null; email: string; created_at: string; total_cents: number; shipping_method: string; shipping_address: Record<string, string> | null; order_items: Item[] };

const addr = (a: Record<string, string> | null) => a ? [[a.first_name, a.last_name].filter(Boolean).join(" "), a.company, a.street, a.extra, [a.zip, a.city].filter(Boolean).join(" "), a.country, a.phone].filter(Boolean).join(", ") : "—";
const when = (s: string) => new Date(s).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });

export function Packing() {
  const [paid, setPaid] = useState<Order[] | null>(null);
  const [stuck, setStuck] = useState<Order[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [track, setTrack] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!supabase) return;
    const sel = "id,number,status,test_mode,payment_note,email,created_at,total_cents,shipping_method,shipping_address,order_items(id,name,qty,unit_cents,product:products(sku,set_name,card_number,condition,card_language,product_language,stock,images,kind))";
    const p = await supabase.from("orders").select(sel).eq("status", "paid").order("created_at");
    if (p.error) { setErr(/test_mode|payment_note/.test(p.error.message) ? "Run supabase/shop33.sql in Supabase first." : p.error.message); setPaid([]); return; }
    setPaid(p.data as unknown as Order[]);
    // pending longer than the payment page lives (31 min) → Stripe never confirmed: check the webhook / Stripe
    const before = new Date(Date.now() - 35 * 60_000).toISOString();
    const s = await supabase.from("orders").select(sel).eq("status", "pending").lt("created_at", before).order("created_at", { ascending: false }).limit(20);
    setStuck((s.data ?? []) as unknown as Order[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shipped = async (o: Order) => {
    const code = (track[o.id] ?? "").trim();
    if (!supabase || !confirm(`Order #${o.number} packed and handed to the carrier? It is marked as shipped${code ? ` with tracking number ${code}` : " (no tracking number)"}.`)) return;
    setBusy(o.id);
    const patch: Record<string, unknown> = { status: "shipped" };
    if (code) patch.tracking_number = code;
    const { error } = await supabase.from("orders").update(patch).eq("id", o.id).eq("status", "paid");
    setBusy("");
    if (error) setErr(/tracking_number/.test(error.message) ? "Run supabase/shop37.sql in Supabase first (tracking numbers)." : error.message); else void load();
  };

  const pieces = (paid ?? []).reduce((n, o) => n + o.order_items.reduce((a, i) => a + i.qty, 0), 0);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuPackage className="size-6 text-link" /> To pack</h1>
          <p className="mt-1 max-w-3xl text-[14px] text-muted">
            Paid orders that are not shipped yet. When Stripe confirms a payment, the sold pieces are taken out of stock at once – customers no longer see them and nobody else can buy them.
            While someone is on the payment page (max. 31 min) the pieces are reserved for them. Cancelling or refunding a paid order puts the pieces back into stock.
          </p>
        </div>
        <button onClick={() => void load()} className={button({ variant: "outline", size: "sm" })}><LuRefreshCw className="size-4" /> Reload</button>
      </header>
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}

      {stuck.length > 0 && (
        <section className="rounded-tile border border-sale/40 bg-sale/5 p-4">
          <p className="flex items-center gap-2 font-bold text-sale"><LuTriangleAlert className="size-5" /> {stuck.length} order(s) still “pending” after more than 35 minutes</p>
          <p className="mt-1 text-[13px]">Stripe did not confirm these payments to the shop. If the customer really paid (check in Stripe), the webhook is not set up correctly: Stripe → Developers → Webhooks must send <b>checkout.session.completed</b> and <b>checkout.session.expired</b> to the Supabase function <b>stripe-webhook</b>, and STRIPE_WEBHOOK_SECRET must be set in Supabase → Edge Functions → Secrets. Unpaid ones are cancelled by Stripe when the payment page expires.</p>
          <ul className="mt-2 text-[13px]">{stuck.map((o) => <li key={o.id}>#{o.number} · {when(o.created_at)} · {o.email} · {formatPrice(o.total_cents, "en")}{o.payment_note ? <b className="text-sale"> · {o.payment_note}</b> : null}</li>)}</ul>
        </section>
      )}

      {!paid ? <div className="h-32 animate-pulse rounded-tile bg-sunken" /> : !paid.length ? (
        <p className="rounded-tile border border-line bg-surface p-5 text-[14px] text-muted">Nothing to pack – all paid orders are shipped.</p>
      ) : (
        <>
          <p className="text-[14px] font-semibold">{paid.length} order(s), {pieces} piece(s) to pack</p>
          {paid.map((o) => (
            <section key={o.id} className="rounded-tile border border-line bg-surface shadow-tile">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
                <div>
                  {o.test_mode && <p className="mb-1 inline-block rounded-[6px] bg-sale px-2 py-0.5 text-[12px] font-bold text-white">TEST payment – no money received, do not ship</p>}
                  <p className="text-[16px] font-extrabold">Order #{o.number} <span className="text-[13px] font-semibold text-muted">· paid {when(o.created_at)} · {formatPrice(o.total_cents, "en")}</span></p>
                  <p className="text-[13px] text-muted">{o.email} · {o.shipping_method}</p>
                  <p className="text-[13px]">{addr(o.shipping_address)}</p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-[12.5px] font-semibold text-muted">Tracking number (optional)
                    <input value={track[o.id] ?? ""} onChange={(e) => setTrack((x) => ({ ...x, [o.id]: e.target.value }))} placeholder="from the parcel label" className="mt-1 block h-9 w-52 rounded-[8px] border border-line bg-surface px-2.5 font-mono text-[13px] text-ink" />
                  </label>
                  <button disabled={busy === o.id} onClick={() => void shipped(o)} className={button({ size: "sm" })}>{busy === o.id ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuTruck className="size-4" />} Mark as shipped</button>
                </div>
              </div>
              <ul className="divide-y divide-line">
                {o.order_items.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                    <CardImage src={i.product?.images?.[0] ?? null} alt="" fit="cover" className="h-14 w-10 shrink-0 rounded" />
                    <span className="min-w-[200px] flex-1">
                      <b className="block text-[14px]">{i.qty} × {i.name}</b>
                      <span className="text-[12.5px] text-muted">{[i.product?.set_name, i.product?.card_number && `#${i.product.card_number}`, i.product?.condition, i.product?.card_language ?? i.product?.product_language].filter(Boolean).join(" · ")}</span>
                      <span className="block font-mono text-[11.5px] text-faint">{i.product?.sku ?? "product deleted"}</span>
                    </span>
                    <span className="text-right text-[13px]">
                      <b>{formatPrice(i.unit_cents * i.qty, "en")}</b>
                      {i.product && <span className="block text-[12px] text-muted">left in stock: {i.product.stock}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="border-t border-line p-3"><OrderPicking orderId={o.id} orderNumber={o.number} status={o.status} /></div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
