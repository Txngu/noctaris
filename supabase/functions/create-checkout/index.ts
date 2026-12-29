// Supabase Edge Function: create-checkout
// Recalculates the whole order on the server (prices, stock, shipping, discount),
// saves it as "pending" and opens a Stripe Checkout page.
// Secrets (Supabase → Edge Functions → Secrets): STRIPE_SECRET_KEY
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Address = { first_name: string; last_name: string; company?: string; vat_id?: string; street: string; extra?: string; zip: string; city: string; country: string; phone?: string };
type Body = {
  items: { id: string; qty: number }[];
  email: string;
  shipping_address: Address;
  billing_address?: Address | null;
  shipping_code: string;
  discount_code?: string | null;
  lang?: "de" | "fr" | "en";
  success_url: string;
  cancel_url: string;
};

/** Stripe's API takes form-encoded nested fields. */
function form(obj: Record<string, unknown>, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe(path: string, params: Record<string, unknown>) {
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) throw new Error("not_configured");
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message ?? `Stripe ${res.status}`);
  return data;
}

const required = (a?: Address | null) => !!a && ["first_name", "last_name", "street", "zip", "city", "country"].every((k) => String((a as Record<string, unknown>)[k] ?? "").trim());

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    const body = (await req.json()) as Body;
    const lang = (["de", "fr", "en"] as const).includes(body.lang as "de") ? (body.lang as "de" | "fr" | "en") : "de";
    // Return pages must be on our own site (no redirect to foreign pages after paying).
    const site = new URL(Deno.env.get("SITE_URL") ?? "https://txngu.github.io/noctaris");
    const ownUrl = (u: unknown) => {
      try { const x = new URL(String(u)); return x.origin === site.origin || (x.hostname === "localhost" && x.protocol === "http:"); } catch { return false; }
    };
    if (!ownUrl(body.success_url) || !ownUrl(body.cancel_url)) return json({ error: "return_url" }, 400);
    if (!Array.isArray(body.items) || body.items.length > 100) return json({ error: "empty_cart" }, 400);
    if (body.items.some((i) => typeof i?.id !== "string" || !Number.isInteger(i?.qty) || i.qty < 1 || i.qty > 999)) return json({ error: "qty" }, 400);
    if (!body.items?.length) return json({ error: "empty_cart" }, 400);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email ?? "")) return json({ error: "email" }, 400);
    if (!required(body.shipping_address)) return json({ error: "address" }, 400);
    if (!Deno.env.get("STRIPE_SECRET_KEY")) return json({ error: "not_configured" }, 503);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Who is ordering (optional account).
    let userId: string | null = null;
    const auth = req.headers.get("Authorization")?.replace("Bearer ", "");
    if (auth) {
      const { data } = await db.auth.getUser(auth);
      userId = data.user?.id ?? null;
    }

    // Launch countdown (shop41): while the shop is not open yet only admins can pay (to test the checkout).
    const { data: isOpen, error: oErr } = await db.rpc("shop_is_open");
    if (!oErr && isOpen === false) {
      const { data: prof } = userId ? await db.from("profiles").select("is_admin").eq("id", userId).maybeSingle() : { data: null };
      if (!prof?.is_admin) return json({ error: "not_open" }, 403);
    }

    // Prices and stock always come from the database, never from the browser.
    const ids = [...new Set(body.items.map((i) => i.id))];
    const { data: products, error } = await db.from("products").select("id,name_de,name_fr,name_en,price_cents,stock,status,images").in("id", ids);
    if (error) throw error;
    const lines = body.items.map((i) => {
      const p = products!.find((x) => x.id === i.id);
      const qty = Math.max(1, Math.floor(i.qty));
      if (!p || p.status === "draft" || p.status === "coming_soon") throw new Error(`unavailable:${i.id}`);
      if (p.stock < qty) throw new Error(`stock:${i.id}:${p.stock}`);
      return { p, qty, name: (p[`name_${lang}` as "name_de"] as string) || p.name_de };
    });
    const subtotal = lines.reduce((n, l) => n + l.p.price_cents * l.qty, 0);

    // Shipping
    const country = body.shipping_address.country.toUpperCase();
    const { data: rate } = await db.from("shipping_rates").select("*").eq("code", body.shipping_code).eq("active", true).maybeSingle();
    if (!rate || !rate.countries.includes(country)) return json({ error: "shipping" }, 400);
    const { data: settings } = await db.from("shop_settings").select("free_shipping_from_cents").eq("id", 1).single();
    if (rate.price_cents === 0 && subtotal < (settings?.free_shipping_from_cents ?? Infinity)) return json({ error: "shipping_free" }, 400);
    const shipping = rate.price_cents;

    // Discount
    let discount = 0;
    let code: string | null = null;
    if (body.discount_code) {
      const { data: d } = await db.rpc("check_discount", { p_code: body.discount_code });
      const row = d?.[0];
      if (!row) return json({ error: "discount" }, 400);
      code = row.code;
      discount = row.percent ? Math.round((subtotal * row.percent) / 100) : Math.min(subtotal, row.amount_cents);
    }
    const total = subtotal - discount + shipping;

    // One open payment page per customer (audit R-1, 28 Dec 2026): a second tab or a double click must never
    // leave two payable Stripe pages. Earlier pending orders of this e-mail are closed at Stripe first;
    // a session Stripe will not close (already paid, webhook still on its way) is left alone.
    const email = body.email.trim().toLowerCase();
    const { data: open } = await db.from("orders").select("id,stripe_session_id").eq("email", email).eq("status", "pending").not("stripe_session_id", "is", null).limit(10);
    for (const o of open ?? []) {
      try {
        await stripe(`checkout/sessions/${encodeURIComponent(o.stripe_session_id)}/expire`, {});
        await db.rpc("release_stock", { p_order: o.id });
        await db.from("orders").update({ status: "cancelled" }).eq("id", o.id).eq("status", "pending");
      } catch {
        /* already completed or expired at Stripe – the webhook decides what happens with that order */
      }
    }

    // Save the order as pending.
    const { data: order, error: oErr } = await db
      .from("orders")
      .insert({
        user_id: userId,
        email,
        status: "pending",
        shipping_address: body.shipping_address,
        billing_address: body.billing_address ?? null,
        shipping_method: rate.code,
        subtotal_cents: subtotal,
        shipping_cents: shipping,
        discount_cents: discount,
        total_cents: total,
        discount_code: code,
        lang,
      })
      .select("id,number")
      .single();
    if (oErr) throw oErr;
    const { error: iErr } = await db.from("order_items").insert(lines.map((l) => ({ order_id: order.id, product_id: l.p.id, name: l.name, unit_cents: l.p.price_cents, qty: l.qty })));
    if (iErr) throw iErr;

    // Hold the stock while the customer pays (as long as the Stripe payment page lives: 31 min).
    // Two customers can never both pay for the last copy: the second one gets "stock" here.
    const HOLD_MIN = 31;
    const merged = new Map<string, number>();
    for (const l of lines) merged.set(l.p.id, (merged.get(l.p.id) ?? 0) + l.qty);
    const { data: held, error: hErr } = await db.rpc("hold_stock", {
      p_order: order.id,
      p_lines: [...merged].map(([product_id, qty]) => ({ product_id, qty })),
      p_minutes: HOLD_MIN,
    });
    if (hErr) throw hErr;
    const short = (held as { product_id: string; available: number; ok: boolean }[]).find((h) => !h.ok);
    if (short) {
      await db.from("orders").update({ status: "cancelled" }).eq("id", order.id);
      return json({ error: `stock:${short.product_id}:${short.available}` }, 409);
    }
    const releaseAndCancel = async () => {
      await db.rpc("release_stock", { p_order: order.id });
      await db.from("orders").update({ status: "cancelled" }).eq("id", order.id).eq("status", "pending");
    };

    // Stripe Checkout. Payment methods (cards, Apple Pay, Google Pay, Klarna) are chosen in the Stripe dashboard.
    const params: Record<string, unknown> = {
      mode: "payment",
      customer_email: body.email,
      client_reference_id: order.id,
      locale: lang,
      success_url: `${body.success_url}${body.success_url.includes("?") ? "&" : "?"}session_id={CHECKOUT_SESSION_ID}&order=${order.number}`,
      cancel_url: body.cancel_url,
      metadata: { order_id: order.id, order_number: String(order.number) },
      // Payment page closes together with the stock hold.
      expires_at: Math.floor(Date.now() / 1000) + HOLD_MIN * 60,
      payment_intent_data: { metadata: { order_id: order.id } },
      line_items: Object.fromEntries(
        lines.map((l, i) => [
          i,
          {
            quantity: l.qty,
            price_data: {
              currency: "eur",
              unit_amount: l.p.price_cents,
              product_data: { name: l.name, ...(l.p.images?.[0] ? { images: { 0: String(l.p.images[0]).split("#")[0] } } : {}) },
            },
          },
        ]),
      ),
      shipping_options: { 0: { shipping_rate_data: { type: "fixed_amount", display_name: rate[`name_${lang}`] || rate.name_de, fixed_amount: { amount: shipping, currency: "eur" } } } },
    };
    let session: { id: string; url: string };
    try {
      if (discount > 0) {
        const coupon = await stripe("coupons", { amount_off: discount, currency: "eur", duration: "once", name: code ?? "Rabatt" });
        params.discounts = { 0: { coupon: coupon.id } };
      }
      session = await stripe("checkout/sessions", params);
    } catch (e) {
      await releaseAndCancel(); // never keep stock held for a payment page that does not exist
      throw e;
    }
    await db.from("orders").update({ stripe_session_id: session.id }).eq("id", order.id);
    return json({ url: session.url, order: order.number });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Known codes go to the shop (it shows a friendly text); anything else (database / Stripe details) stays in the
    // function log and the customer gets a generic code – no internal details in the browser (audit S-7).
    const known = /^(not_configured|unavailable:|stock:)/.test(msg);
    if (!known) console.error(JSON.stringify({ at: new Date().toISOString(), fn: "create-checkout", error: msg.slice(0, 500) }));
    return json({ error: known ? msg : "checkout_failed" }, msg === "not_configured" ? 503 : 400);
  }
});
