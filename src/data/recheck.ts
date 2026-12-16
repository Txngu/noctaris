/**
 * Recheck of single cards against the card database – after every Excel import, and from Needs attention.
 *
 * For each product the link is diagnosed again (set code + language + collector number + name):
 * - unlinked, and exactly one verified card fits          → linked
 * - linked to another card, and the correct card is sure  → relinked
 * - linked to a card with another name, nothing sure fits  → unlinked (another card's picture is worse than none)
 * - everything else (several candidates, missing set …)   → stays, listed in Needs attention with the reason
 * Stock, prices, SKU and product IDs are never touched – only the card link.
 * The result of every product is saved in link_checks, so Needs attention shows the date and reason of the last check.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { CATALOGUE_GAMES, PRODUCT_FIELDS, diagnose, findReference, linkProduct, loadLinkLocks, loadReferences, prefetchCards, setReference, unlinkProduct, usesJapaneseReference, type LinkContext, type LinkProduct, type State } from "./cardLink";

export type RecheckAction = "ok" | "linked" | "relinked" | "unlinked" | "reference" | "attention" | "failed";
export type RecheckItem = { id: string; name: string; state: State | "error"; action: RecheckAction; summary: string };
export type RecheckReport = {
  checked: number; ok: number; linked: number; relinked: number; unlinked: number; reference: number; attention: number; failed: number;
  items: RecheckItem[]; saved: boolean; finishedAt: string;
};

const CHECK_KINDS = ["single", "graded"];

/** Products of the card games with a card database, by id (or all active ones). */
export async function loadRecheckProducts(db: SupabaseClient, ids?: string[]): Promise<LinkProduct[]> {
  const out: LinkProduct[] = [];
  if (ids) {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from("products").select(PRODUCT_FIELDS).in("id", ids.slice(i, i + 200));
      if (error) throw new Error(error.message);
      out.push(...(data as LinkProduct[]));
    }
  } else {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("products").select(PRODUCT_FIELDS).in("kind", CHECK_KINDS).in("status", ["active", "preorder"]).order("id").range(from, from + 999);
      if (error) throw new Error(error.message);
      out.push(...(data as LinkProduct[]));
      if ((data ?? []).length < 1000) break;
    }
  }
  return out.filter((p) => CHECK_KINDS.includes(p.kind ?? "") && CATALOGUE_GAMES.includes(p.game) && p.status !== "archived");
}

/** Products of an import, found by the SKUs of the imported rows (the import itself returns only counts). */
export async function productIdsBySku(db: SupabaseClient, skus: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < skus.length; i += 150) {
    const { data, error } = await db.from("products").select("id").in("sku", skus.slice(i, i + 150));
    if (error) throw new Error(error.message);
    ids.push(...((data ?? []) as { id: string }[]).map((r) => r.id));
  }
  return ids;
}

export async function recheckProducts(
  ctx: LinkContext,
  products: LinkProduct[],
  opts: { source: "import" | "manual"; fix?: boolean; onProgress?: (done: number, total: number) => void },
): Promise<RecheckReport> {
  const fix = opts.fix ?? true;
  const r: RecheckReport = { checked: 0, ok: 0, linked: 0, relinked: 0, unlinked: 0, reference: 0, attention: 0, failed: 0, items: [], saved: false, finishedAt: "" };
  await prefetchCards(ctx, products.map((p) => p.card_id).filter((x): x is number => x != null));
  // Korean/Chinese/Thai … products without their own printing get the sure Japanese card as picture.
  const refs = await loadReferences(ctx.db, products.filter((p) => usesJapaneseReference(p.card_language)).map((p) => p.id));
  const rows: { product_id: string; card_id: number | null; state: string; action: string; summary: string; source: string; checked_at: string }[] = [];
  // Links you set by hand stay as they are (no warning) while the product still points to that card.
  const locks = await loadLinkLocks(ctx.db, products.map((p) => p.id));

  // Progress at most ~6× a second and a short pause between cards, so the page stays smooth during a long recheck.
  let lastTick = 0;
  const progress = (force = false) => {
    const now = Date.now();
    if (force || now - lastTick > 150) { lastTick = now; opts.onProgress?.(r.checked, products.length); }
  };
  let lastYield = Date.now();
  const breathe = async () => { if (Date.now() - lastYield > 30) { await new Promise((res) => setTimeout(res, 0)); lastYield = Date.now(); } };
  let next = 0;
  const worker = async () => {
    while (next < products.length) {
      const p = products[next++];
      let item: RecheckItem;
      let cardAfter = p.card_id;
      if (p.card_id && locks.get(p.id) === p.card_id) { r.ok++; r.checked++; progress(); continue; }
      await breathe();
      try {
        const d = await diagnose(p, ctx);
        let action: RecheckAction = d.state === "linked" ? "ok" : "attention";
        const sure = d.state === "auto" || (d.state === "wrong" && d.suggestions[0]?.level === "exact" && d.suggestions.filter((x) => x.level === "exact").length === 1);
        if (fix && sure && d.suggestions[0]) {
          await linkProduct(ctx.db, p.id, d.suggestions[0].card.id, true, { price_cents: p.price_cents, stock: p.stock });
          action = p.card_id ? "relinked" : "linked";
          cardAfter = d.suggestions[0].card.id;
        } else if (fix && d.state === "wrong" && d.wrongName) {
          await unlinkProduct(ctx.db, p.id);
          action = "unlinked";
          cardAfter = null;
        }
        if (fix && action === "attention" && refs.has(p.id)) {
          const ref = await findReference(p, ctx);
          if (ref && refs.get(p.id) !== ref.card.id) {
            await setReference(ctx.db, p.id, ref.card.id);
            action = "reference";
            d.summary = `Own ${p.card_language} printing not in the card database – Japanese picture ${ref.card.number} (${ref.set.external_id}) is shown. ${d.summary}`;
          } else if (refs.get(p.id)) action = "ok";
        }
        item = { id: p.id, name: p.name_en || p.name_de, state: d.state, action, summary: d.summary };
      } catch (e) {
        item = { id: p.id, name: p.name_en || p.name_de, state: "error", action: "failed", summary: e instanceof Error ? e.message : String(e) };
      }
      r[item.action]++;
      r.checked++;
      if (item.action !== "ok") r.items.push(item);
      // What is still open after the fixes (a relinked or newly linked product is fine now).
      const state = item.action === "linked" || item.action === "relinked" ? "linked" : item.action === "unlinked" ? "unlinked" : item.state;
      rows.push({ product_id: p.id, card_id: cardAfter, state, action: item.action, summary: item.summary.slice(0, 500), source: opts.source, checked_at: new Date().toISOString() });
      progress();
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, products.length) }, worker));
  progress(true);

  // Remember each result (date + reason in Needs attention). Before shop20.sql the table does not exist – then only the report is shown.
  let saved = true;
  for (let i = 0; i < rows.length; i += 300) {
    const { error } = await ctx.db.from("link_checks").upsert(rows.slice(i, i + 300), { onConflict: "product_id" });
    if (error) { saved = false; break; }
  }
  r.finishedAt = new Date().toISOString();
  if (saved) {
    await ctx.db.from("recheck_runs").insert({
      source: opts.source, checked: r.checked, linked: r.linked, relinked: r.relinked, unlinked: r.unlinked,
      attention: r.attention, failed: r.failed, finished_at: r.finishedAt,
    });
  }
  r.saved = saved;
  return r;
}

export const RECHECK_LABEL: Record<RecheckAction, string> = {
  ok: "Correct", linked: "Linked to the card database", reference: "Japanese reference picture added", relinked: "Wrong card replaced by the correct card",
  unlinked: "Wrong picture removed (card had another name)", attention: "Still needs attention", failed: "Check failed",
};


/**
 * New cards arrived in the card database (CardCorpus / PokéWallet filled a set) since the last recheck?
 * → recheck only the products that are still not linked, so they link without a click.
 * Returns null when nothing new arrived.
 */
export async function recheckAfterNewCards(ctx: LinkContext, onProgress?: (a: number, b: number) => void): Promise<RecheckReport | null> {
  const { data: last } = await ctx.db.from("recheck_runs").select("started_at").order("started_at", { ascending: false }).limit(1);
  const since = (last as { started_at: string }[] | null)?.[0]?.started_at ?? "2000-01-01";
  const { count } = await ctx.db.from("tcg_cards").select("id", { count: "exact", head: true })
    .gt("synced_at", since).or("external_id.like.cardcorpus:*,external_id.like.pw:*");
  if (!count) return null;
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await ctx.db.from("products").select("id").in("kind", ["single", "graded"]).is("card_id", null).neq("status", "draft").range(from, from + 999);
    ids.push(...((data ?? []) as { id: string }[]).map((x) => x.id));
    if ((data ?? []).length < 1000) break;
  }
  if (!ids.length) return null;
  return recheckProducts({ ...ctx, cache: new Map() }, await loadRecheckProducts(ctx.db, ids), { source: "manual", onProgress });
}
