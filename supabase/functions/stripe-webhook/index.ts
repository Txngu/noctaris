// Supabase Edge Function: stripe-webhook
// Stripe calls this after a payment. It checks Stripe's signature, then marks the
// order as paid and reduces stock exactly once (database function order_paid).
// Secrets: STRIPE_WEBHOOK_SECRET (whsec_…). Turn OFF "Verify JWT" for this function.
import { createClient } from "npm:@supabase/supabase-js@2";

async function hmacHex(secret: string, payload: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Verify the Stripe-Signature header (t=…,v1=…), max. 5 minutes old. */
async function verify(payload: string, header: string | null, secret: string) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = await hmacHex(secret, `${t}.${payload}`);
  const given = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  return given.some((g) => g.length === expected.length && [...g].every((c, i) => c === expected[i]));
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!secret) return new Response("not configured", { status: 503 });
  const payload = await req.text();
  if (!(await verify(payload, req.headers.get("stripe-signature"), secret))) return new Response("bad signature", { status: 400 });

  const event = JSON.parse(payload);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const session = event.data?.object;
  const orderId = session?.metadata?.order_id;

  if (orderId && (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded")) {
    if (session.payment_status === "paid") {
      const { error } = await db.rpc("order_paid", { p_order: orderId, p_session: session.id });
      if (error) return new Response(error.message, { status: 500 }); // Stripe retries
    }
  }
  if (orderId && (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed")) {
    // Payment page expired / payment failed: cancel the pending order and give the held stock back.
    await db.from("orders").update({ status: "cancelled" }).eq("id", orderId).eq("status", "pending");
    await db.rpc("release_stock", { p_order: orderId });
  }
  return new Response("ok");
});
