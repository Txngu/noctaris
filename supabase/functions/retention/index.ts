// Supabase Edge Function: retention (owner, 29 Dec 2026; shop42.sql) – nightly customer-data cleanup.
// Does nothing until an admin switches it on in Admin → Data cleanup. Then, every night:
//   carts 30 days, wishlists / wanted cards 12 months, unconfirmed sign-ups 30 days (deleted),
//   accounts without sign-in for 23 months get a warning e-mail; 30 days later (2 years) they are deleted
//   if the customer still did not sign in. No e-mail service = no warnings = no inactive account is deleted.
// Orders are never deleted. Admins are never touched.
// Secrets (Supabase → Edge Functions → Secrets): CRON_SECRET, and for the warning e-mails RESEND_API_KEY,
// MAIL_FROM, SITE_URL (the same as send-restock).
// Called by: GitHub Action retention.yml (cron secret) and Admin → Data cleanup → "Run now" (admin).
// Turn OFF "Verify JWT" for this function – it checks admin rights or the cron secret itself.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const T: Record<string, { subject: string; text: string; button: string }> = {
  de: { subject: "Dein Noctaris-Konto wird bald gelöscht", text: "Du hast dich seit fast 2 Jahren nicht mehr bei Noctaris angemeldet. Damit wir keine Daten länger als nötig speichern, löschen wir dein Konto in 30 Tagen (Sammlung, Binder, Wunschliste). Deine Bestellungen bleiben für die Buchhaltung erhalten. Möchtest du dein Konto behalten? Melde dich einfach einmal an.", button: "Anmelden und Konto behalten" },
  fr: { subject: "Ton compte Noctaris sera bientôt supprimé", text: "Tu ne t'es plus connecté·e à Noctaris depuis presque 2 ans. Pour ne pas garder de données plus longtemps que nécessaire, nous supprimerons ton compte dans 30 jours (collection, classeurs, liste de souhaits). Tes commandes restent conservées pour la comptabilité. Tu veux garder ton compte ? Il suffit de te connecter une fois.", button: "Me connecter et garder mon compte" },
  en: { subject: "Your Noctaris account will be deleted soon", text: "You haven't signed in to Noctaris for almost 2 years. So that we don't keep data longer than needed, we will delete your account in 30 days (collection, binders, wishlist). Your orders are kept for the accounting rules. Want to keep your account? Just sign in once.", button: "Sign in and keep my account" },
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const cron = Deno.env.get("CRON_SECRET");
  let allowed = !!cron && req.headers.get("x-cron-secret") === cron;
  if (!allowed) {
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    if (jwt) {
      const { data } = await db.auth.getUser(jwt);
      if (data.user) {
        const { data: p } = await db.from("profiles").select("is_admin").eq("id", data.user.id).maybeSingle();
        allowed = !!p?.is_admin;
      }
    }
  }
  if (!allowed) return json({ error: "not_allowed" }, 403);

  try {
    const { data: r, error } = await db.rpc("retention_cleanup");
    if (error) throw error;
    const res = r as { enabled: boolean; cart_rows?: number; wish_rows?: number; want_rows?: number; unconfirmed?: string[]; warn?: { id: string; email: string; lang: string }[]; inactive?: string[] };
    if (!res.enabled) return json({ enabled: false });

    const counts = { cart_rows: res.cart_rows ?? 0, wish_rows: (res.wish_rows ?? 0) + (res.want_rows ?? 0), unconfirmed: 0, warned: 0, inactive: 0, failed: 0, mail_not_configured: false };
    const remove = async (ids: string[], key: "unconfirmed" | "inactive") => {
      for (const id of ids) {
        const { error: e } = await db.auth.admin.deleteUser(id);
        if (e) { counts.failed++; console.error("retention delete", e.message); } else counts[key]++;
      }
    };
    await remove(res.unconfirmed ?? [], "unconfirmed");
    await remove(res.inactive ?? [], "inactive");

    const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("MAIL_FROM");
    const site = (Deno.env.get("SITE_URL") ?? "https://txngu.github.io/noctaris").replace(/\/$/, "");
    if ((res.warn ?? []).length && (!key || !from)) counts.mail_not_configured = true;
    if (key && from) {
      const ok: string[] = [];
      for (const w of res.warn ?? []) {
        const t = T[w.lang] ?? T.de;
        const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#2A0F2E"><p>${esc(t.text)}</p>
          <p><a href="${site}/#/account" style="display:inline-block;background:#6B2D73;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none">${esc(t.button)}</a></p></div>`;
        const m = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [w.email], subject: t.subject, html }) });
        if (m.ok) ok.push(w.id); else counts.failed++;
      }
      if (ok.length) await db.rpc("retention_mark_warned", { p_ids: ok });
      counts.warned = ok.length;
    }
    await db.from("retention_log").insert({ kind: "cleanup", counts });
    return json({ enabled: true, ...counts });
  } catch (e) {
    console.error("retention", e);
    return json({ error: "failed" }, 500);
  }
});
