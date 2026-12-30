import { loadAliases } from "../../../data/cardLink";
import { loadPwSets } from "../../../data/setMaster";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DbCard, DbSet, Item, ShopProduct } from "./model";

async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

export const loadShopProducts = async (db: SupabaseClient) =>
  // merged copies ("…~dup-…", hidden, stock 0) are history only – never matched again
  (await all<ShopProduct>((a, b) =>
    db.from("products").select("id,sku,name_de,stock,price_cents,status,kind,game,card_id,card_language,condition,variant,grader,set_code,set_name,card_number,created_at,product_language,cert_number,images").order("id").range(a, b),
  )).filter((p) => !p.sku?.includes("~dup-"));

export const loadSets = async (db: SupabaseClient, games: string[]) => {
  await loadAliases(db).catch(() => []); // saved set aliases ("SV10" → Destined Rivals) count in the import too
  await loadPwSets(db).catch(() => []); // PokéWallet set master list (set code + language → our set)
  return games.length
    ? all<DbSet>((a, b) => db.from("tcg_sets").select("id,game,region,lang,external_id,code,name,names").in("game", games).order("id").range(a, b))
    : [];
};

export async function loadCards(db: SupabaseClient, setIds: number[], onProgress?: (done: number) => void) {
  const bySet = new Map<number, DbCard[]>();
  for (let i = 0; i < setIds.length; i += 15) {
    const chunk = setIds.slice(i, i + 15);
    const rows = await all<DbCard>((a, b) =>
      db.from("tcg_cards").select("id,set_id,number,name,names,rarity,image_small").in("set_id", chunk).order("id").range(a, b),
    );
    for (const c of rows) bySet.set(c.set_id, [...(bySet.get(c.set_id) ?? []), c]);
    onProgress?.(Math.min(setIds.length, i + 15));
  }
  return bySet;
}

/** Units sold online per product since the last import (to warn before an outdated Excel overwrites them). */
export async function salesSinceLastImport(db: SupabaseClient) {
  const { data: last } = await db.from("inventory_imports").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const since = (last as { created_at: string } | null)?.created_at ?? null;
  if (!since) return { since: null, sold: new Map<string, number>() };
  const rows = await all<{ product_id: string | null; diff: number; reason: string }>((a, b) =>
    db.from("inventory_movements").select("product_id,diff,reason").in("reason", ["order", "refund", "cancel"]).gt("created_at", since).range(a, b),
  );
  const sold = new Map<string, number>();
  for (const r of rows) if (r.product_id) sold.set(r.product_id, (sold.get(r.product_id) ?? 0) - r.diff);
  for (const [k, v] of sold) if (v <= 0) sold.delete(k);
  return { since, sold };
}

export async function loadBulkRules(db: SupabaseClient) {
  const { data, error } = await db.from("bulk_rules").select("key,value");
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((r: { key: string; value: string }) => [r.key, r.value]));
}

export async function saveBulkRules(db: SupabaseClient, rules: Map<string, string>) {
  const rows = [...rules].filter(([, v]) => v !== "").map(([key, value]) => ({ key, value, updated_at: new Date().toISOString() }));
  const empty = [...rules].filter(([, v]) => v === "").map(([k]) => k);
  if (rows.length) {
    const { error } = await db.from("bulk_rules").upsert(rows);
    if (error) throw new Error(error.message);
  }
  if (empty.length) await db.from("bulk_rules").delete().in("key", empty);
}

export type ApplyRow = {
  action: "create" | "update" | "stock" | "zero";
  product_id?: string;
  product: Record<string, unknown>;
  private?: Record<string, unknown>;
  qty?: number | null;
};

export async function runImport(
  db: SupabaseClient,
  meta: { fileName: string; mode: string; stockMode: "set" | "add" },
  rows: ApplyRow[],
  onProgress: (done: number) => void,
) {
  const { data, error } = await db
    .from("inventory_imports")
    .insert({ file_name: meta.fileName, mode: meta.mode, stock_mode: meta.stockMode })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  const id = (data as { id: string }).id;
  const total = { created: 0, updated: 0, stock_changes: 0, skipped: 0 };
  for (let i = 0; i < rows.length; i += 200) {
    const { data: r, error: e } = await db.rpc("admin_import", { p_import: id, p_rows: rows.slice(i, i + 200), p_stock_mode: meta.stockMode });
    if (e) throw new Error(`${e.message} (after ${i} of ${rows.length} rows – the rows before were saved)`);
    const s = r as typeof total;
    total.created += s.created;
    total.updated += s.updated;
    total.stock_changes += s.stock_changes;
    total.skipped += s.skipped;
    onProgress(Math.min(rows.length, i + 200));
  }
  return { id, ...total };
}

/** Paid online orders as rows for the "Verkäufe" sheet. */
export async function onlineSales(db: SupabaseClient, sinceIso: string | null) {
  let q = db
    .from("order_items")
    .select("qty,unit_cents,name,orders!inner(number,status,created_at),products(sku,game,kind)")
    .in("orders.status", ["paid", "shipped"]);
  if (sinceIso) q = q.gte("orders.created_at", sinceIso);
  const { data, error } = await q.limit(5000);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as {
    qty: number;
    unit_cents: number;
    name: string;
    orders: { number: number; status: string; created_at: string };
    products: { sku: string | null; game: string; kind: string } | null;
  }[];
}

// ─── Storage places (Lagerplatz / Batch / Scan No) – shop35.sql ───────────────
export type LocationReport = {
  workbooks: string[];
  sheets: string[];
  rows: number;
  new: number;
  updated: number;
  lagerplatz_changed: number;
  batch_changed: number;
  scan_changed: number;
  switched_off: number;
  no_product: number;
  missing_lagerplatz: number;
  missing_batch_scan: number;
  possible_overlap: number;
  overlap_examples: { name: string; sku: string }[];
  duplicates: number;
  /** Rows whose SKU is used more than once in the file – their place cannot be told apart, so it was not saved. */
  skipped_same_sku: number;
  issues_before: number | null;
  issues_after: number | null;
  issues_resolved: number | null;
  error?: string;
};

/** Product ids with an open storage-place issue (Needs Attention). null = shop35.sql not run yet. */
export async function locationIssueIds(db: SupabaseClient): Promise<Set<string> | null> {
  const { data, error } = await db.rpc("admin_location_issues");
  if (error) return null;
  return new Set(((data ?? []) as { product_id: string }[]).map((x) => x.product_id));
}

/**
 * Writes every storage row of the imported sheets (also rows that were not changed or had errors, so the file
 * stays the truth for these sheets), then switches off places that are no longer in those sheets.
 */
export async function runLocationImport(
  db: SupabaseClient,
  importId: string,
  list: { item: Item; productId?: string | null }[],
  before: Set<string> | null,
): Promise<LocationReport> {
  const groups = new Map<string, { rows: Record<string, unknown>[]; sheets: Set<string> }>();
  let duplicates = 0;
  let skipped = 0;
  const keyCount = new Map<string, number>();
  for (const { item } of list) for (const l of item.locations) keyCount.set(l.source_key, (keyCount.get(l.source_key) ?? 0) + 1);
  for (const { item, productId } of list) {
    for (const l of item.locations) {
      if ((keyCount.get(l.source_key) ?? 0) > 1) { skipped++; continue; }
      const g = groups.get(l.workbook) ?? { rows: [], sheets: new Set<string>() };
      const { workbook: _wb, ...rest } = l;
      g.rows.push({ ...rest, product_id: productId ?? null, product_sku: item.sku });
      g.sheets.add(l.sheet);
      groups.set(l.workbook, g);
      if (/\|dup\d+$/.test(l.source_key)) duplicates++;
    }
  }
  const rep: LocationReport = {
    workbooks: [...groups.keys()], sheets: [...groups.values()].flatMap((g) => [...g.sheets]), rows: 0, new: 0, updated: 0,
    lagerplatz_changed: 0, batch_changed: 0, scan_changed: 0, switched_off: 0, no_product: 0, missing_lagerplatz: 0,
    missing_batch_scan: 0, possible_overlap: 0, overlap_examples: [], duplicates, skipped_same_sku: skipped, issues_before: before?.size ?? null, issues_after: null, issues_resolved: null,
  };
  try {
    for (const [wb, g] of groups) {
      for (let i = 0; i < g.rows.length; i += 1000) {
        const { data, error } = await db.rpc("admin_import_locations", { p_import: importId, p_workbook: wb, p_rows: g.rows.slice(i, i + 1000) });
        if (error) throw new Error(/admin_import_locations/.test(error.message) ? "Run supabase/shop35.sql in Supabase first – storage places were not saved." : error.message);
        const r = data as Record<string, number>;
        rep.rows += Math.min(1000, g.rows.length - i);
        for (const k of ["new", "updated", "lagerplatz_changed", "batch_changed", "scan_changed", "no_product"] as const) rep[k] += r[k] ?? 0;
      }
      const { data, error } = await db.rpc("admin_finish_locations", { p_import: importId, p_workbook: wb, p_sheets: [...g.sheets] });
      if (error) throw new Error(error.message);
      const f = data as { switched_off: number; missing_lagerplatz: number; missing_batch_scan: number; possible_overlap: number; overlap_examples: { name: string; sku: string }[] };
      rep.switched_off += f.switched_off;
      rep.missing_lagerplatz += f.missing_lagerplatz;
      rep.missing_batch_scan += f.missing_batch_scan;
      rep.possible_overlap = f.possible_overlap;
      rep.overlap_examples = f.overlap_examples ?? [];
    }
    const after = await locationIssueIds(db);
    if (after) {
      rep.issues_after = after.size;
      if (before) rep.issues_resolved = [...before].filter((id) => !after.has(id)).length;
    }
  } catch (e) {
    rep.error = e instanceof Error ? e.message : String(e);
  }
  return rep;
}
