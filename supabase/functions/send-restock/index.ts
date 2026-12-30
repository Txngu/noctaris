// Supabase Edge Function: send-restock
// Sends the waiting "back in stock" e-mails (table restock_notifications).
// Needs a mail service. Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY   – from resend.com (free plan), domain verified there
//   MAIL_FROM        – e.g. "Noctaris <shop@noctaris.lu>" (must use the verified domain)
//   SITE_URL         – e.g. https://txngu.github.io/noctaris
//   CRON_SECRET      – any long random text; the scheduled GitHub Action sends it
// Without RESEND_API_KEY nothing is sent and the mails stay "pending" (never faked).
// Called by: the admin page (after imports / stock edits) and the GitHub Action restock-mail.yml.
// Turn OFF "Verify JWT" for this function – it checks admin rights or the cron secret itself.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const T = {
  de: { subject: "Wieder da: dein Wunsch ist bei Noctaris verfügbar", hello: "Gute Nachricht! Etwas von deiner Wunschliste ist wieder auf Lager.", set: "Set", cond: "Zustand", price: "Unser Preis", view: "Im Shop ansehen", why: "Du bekommst diese E-Mail, weil der Artikel auf deiner Wunschliste bei Noctaris steht.", unsub: "Keine solchen E-Mails mehr erhalten" },
  fr: { subject: "De retour : ton souhait est disponible chez Noctaris", hello: "Bonne nouvelle ! Un article de ta liste de souhaits est de nouveau en stock.", set: "Set", cond: "État", price: "Notre prix", view: "Voir dans la boutique", why: "Tu reçois cet e-mail car l’article figure sur ta liste de souhaits chez Noctaris.", unsub: "Ne plus recevoir ces e-mails" },
  en: { subject: "Back in stock: your wishlist item is available at Noctaris", hello: "Good news! An item on your wishlist is back in stock.", set: "Set", cond: "Condition", price: "Our price", view: "View in the shop", why: "You get this e-mail because the item is on your Noctaris wishlist.", unsub: "Stop these e-mails" },
};
const GAME: Record<string, string> = { pokemon: "Pokémon", onepiece: "One Piece", magic: "Magic: The Gathering", yugioh: "Yu-Gi-Oh!", lorcana: "Disney Lorcana", digimon: "Digimon", riftbound: "Riftbound", accessories: "Zubehör" };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const eur = (c: number) => new Intl.NumberFormat("de-LU", { style: "currency", currency: "EUR" }).format(c / 100);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Who may run this: the scheduled job (secret) or a signed-in admin.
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

  const { count } = await db.from("restock_notifications").select("id", { count: "exact", head: true }).eq("status", "pending");
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("MAIL_FROM");
  if (!key || !from) return json({ not_configured: true, pending: count ?? 0 });

  const site = (Deno.env.get("SITE_URL") ?? "https://txngu.github.io/noctaris").replace(/\/$/, "");
  const { data: rows, error } = await db
    .from("restock_notifications")
    .select("id,user_id,email,product_id,card_id,products(slug,name_de,name_fr,name_en,game,set_name,condition,price_cents,stock,status,images,card_language,card_id)")
    .eq("status", "pending")
    .order("created_at")
    .limit(100);
  if (error) return json({ error: error.message }, 500);

  // Group per customer → one e-mail even if several items came back at once.
  const byUser = new Map<string, typeof rows>();
  for (const r of rows ?? []) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
  let sent = 0, failed = 0, skipped = 0;

  for (const [userId, list] of byUser) {
    const { data: prof } = await db.from("profiles").select("notify_restock,unsub_token,lang").eq("id", userId).maybeSingle();
    const lang = (["de", "fr", "en"].includes(prof?.lang) ? prof!.lang : "de") as keyof typeof T;
    const t = T[lang];
    // Still wanted and still sellable? Otherwise skip (never mail about something gone again).
    const live = list.filter((r) => {
      const p = r.products as Record<string, unknown> | null;
      return prof?.notify_restock && p && Number(p.stock) > 0 && ["active", "preorder"].includes(String(p.status));
    });
    const dead = list.filter((r) => !live.includes(r)).map((r) => r.id);
    if (dead.length) {
      await db.from("restock_notifications").update({ status: "skipped", error: prof?.notify_restock ? "no longer available" : "unsubscribed" }).in("id", dead);
      skipped += dead.length;
    }
    if (!live.length) continue;

    // Card image from the card database when the product has no own photo.
    const cardIds = live.map((r) => (r.products as { card_id: number | null }).card_id).filter(Boolean) as number[];
    const imgs = new Map<number, string>();
    if (cardIds.length) {
      const { data: cs } = await db.from("tcg_cards").select("id,image_small,image_large").in("id", cardIds);
      for (const c of cs ?? []) if (c.image_large ?? c.image_small) imgs.set(c.id, c.image_large ?? c.image_small);
    }
    const items = live.map((r) => {
      const p = r.products as Record<string, unknown>;
      const name = (p[`name_${lang}`] as string) || (p.name_de as string);
      const img = (p.images as string[])?.[0] ?? (p.card_id ? imgs.get(p.card_id as number) : undefined);
      const url = `${site}/#/product/${p.slug}`;
      return `
        <tr><td style="padding:14px 0;border-bottom:1px solid #eee">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            ${img ? `<td style="padding-right:14px;vertical-align:top"><img src="${esc(img)}" alt="" width="90" style="border-radius:6px;display:block"></td>` : ""}
            <td style="vertical-align:top;font-family:Arial,sans-serif;font-size:14px;color:#1b1a2e">
              <div style="font-size:16px;font-weight:bold">${esc(name)}</div>
              <div style="color:#666;margin-top:2px">${esc(GAME[String(p.game)] ?? p.game)}${p.set_name ? ` · ${t.set}: ${esc(p.set_name)}` : ""}</div>
              ${p.condition ? `<div style="margin-top:2px">${t.cond}: <b>${esc(p.condition)}</b>${p.card_language ? ` · ${esc(p.card_language)}` : ""}</div>` : ""}
              <div style="margin-top:4px">${t.price}: <b>${eur(Number(p.price_cents))}</b></div>
              <a href="${esc(url)}" style="display:inline-block;margin-top:10px;background:#6d3bf5;color:#fff;text-decoration:none;padding:9px 14px;border-radius:8px;font-weight:bold">${t.view}</a>
            </td></tr></table>
        </td></tr>`;
    }).join("");
    const unsub = `${site}/#/unsubscribe?token=${prof!.unsub_token}`;
    const html = `<!doctype html><html><body style="margin:0;background:#f6f4fd;padding:24px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;padding:24px;font-family:Arial,sans-serif">
        <tr><td style="font-size:20px;font-weight:bold;color:#1b1a2e;letter-spacing:.06em">NOCTARIS</td></tr>
        <tr><td style="padding-top:14px;font-size:16px;color:#1b1a2e">${t.hello}</td></tr>
        ${items}
        <tr><td style="padding-top:16px;font-size:12px;color:#888">${t.why}<br><a href="${esc(unsub)}" style="color:#6d3bf5">${t.unsub}</a></td></tr>
      </table></body></html>`;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [list[0].email], subject: t.subject, html, headers: { "List-Unsubscribe": `<${unsub}>` } }),
    });
    const ids = live.map((r) => r.id);
    if (res.ok) {
      await db.from("restock_notifications").update({ status: "sent", sent_at: new Date().toISOString(), error: null }).in("id", ids);
      sent += ids.length;
    } else {
      const msg = (await res.text()).slice(0, 300);
      await db.from("restock_notifications").update({ status: "error", error: `${res.status}: ${msg}` }).in("id", ids);
      failed += ids.length;
    }
  }
  return json({ sent, failed, skipped, pending_before: count ?? 0 });
});
