// Supabase Edge Function: delete-account (owner, 29 Dec 2026; shop42.sql)
// A signed-in customer deletes their own account. Deleting the login removes profile, binders, collection,
// wanted cards, wishlist, cart, restock alerts and reviews (database "on delete cascade"). Orders and invoices
// are kept 10 years for the accounting rules (Code de commerce art. 16) – only their link to the account is
// removed. Newsletter sign-ups with the same e-mail are removed too.
// Admin accounts can't be deleted here (no lock-out of the shop by mistake).
// Turn OFF "Verify JWT" for this function – it checks the sign-in itself (the browser's pre-check needs it).
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    if (!jwt) return json({ error: "not_signed_in" }, 401);
    const { data: who, error: wErr } = await db.auth.getUser(jwt);
    const user = who?.user;
    if (wErr || !user) return json({ error: "not_signed_in" }, 401);

    // the customer types their e-mail address to confirm (a stolen open tab alone is not enough by accident)
    const body = (await req.json().catch(() => ({}))) as { confirm_email?: string };
    if (!user.email || (body.confirm_email ?? "").trim().toLowerCase() !== user.email.toLowerCase()) return json({ error: "confirm" }, 400);

    const { data: prof } = await db.from("profiles").select("is_admin").eq("id", user.id).maybeSingle();
    if (prof?.is_admin) return json({ error: "admin" }, 403);

    const email = user.email.toLowerCase();
    await db.from("newsletter").delete().ilike("email", email);
    await db.from("restock_notifications").delete().ilike("email", email);
    const { error: dErr } = await db.auth.admin.deleteUser(user.id);
    if (dErr) { console.error("delete-account", dErr.message); return json({ error: "failed" }, 500); }
    await db.from("retention_log").insert({ kind: "account_deleted", counts: { accounts: 1 } });
    return json({ ok: true });
  } catch (e) {
    console.error("delete-account", e);
    return json({ error: "failed" }, 500);
  }
});
