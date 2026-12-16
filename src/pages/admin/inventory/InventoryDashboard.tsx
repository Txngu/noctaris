import { runRestockMails } from "../tools/restock";
import { useEffect, useMemo, useState } from "react";
import { LuBoxes, LuDownload, LuHistory, LuLoaderCircle, LuSearch, LuCheck } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { navigate } from "../../../lib/router";
import { formatPrice } from "../../../lib/format";
import { ACCESSORY_KINDS } from "../../../data/types";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { onlineSales } from "./data";
import { makeMatcher, usePokedex } from "../../../data/pokedex";

type P = { id: string; sku: string | null; name_de: string; kind: string; game: string; stock: number; status: string; price_cents: number; card_language: string | null; condition: string | null };
type Move = { id: number; product_id: string | null; product_name: string | null; sku: string | null; qty_before: number; qty_after: number; diff: number; reason: string; import_id: string | null; created_at: string };
type Imp = { id: string; file_name: string; mode: string; stock_mode: string; created_at: string; summary: Record<string, number> };

const group = (k: string) => (k === "single" ? "single" : k === "graded" ? "graded" : (ACCESSORY_KINDS as string[]).includes(k) ? "accessory" : "sealed");
const GROUP_LABEL: Record<string, string> = { single: "Single cards", graded: "Graded", sealed: "Sealed", accessory: "Accessories" };
const REASON: Record<string, string> = { import: "Excel import", manual: "Manual edit", order: "Online sale", refund: "Refund", cancel: "Cancelled order" };
const when = (d: string) => new Date(d).toLocaleString("de-LU", { dateStyle: "short", timeStyle: "short" });

export function InventoryDashboard() {
  const [products, setProducts] = useState<P[] | null>(null);
  const [imports, setImports] = useState<Imp[]>([]);
  const [moves, setMoves] = useState<Move[]>([]);
  const [moreMoves, setMoreMoves] = useState(true);
  const [error, setError] = useState("");

  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [stockF, setStockF] = useState("all");
  const [sort, setSort] = useState("stockAsc");
  const [page, setPage] = useState(0);
  const [mq, setMq] = useState("");
  const [reason, setReason] = useState("all");
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const loadProducts = async () => {
    if (!supabase) return;
    const out: P[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error: e } = await supabase.from("products").select("id,sku,name_de,kind,game,stock,status,price_cents,card_language,condition").order("name_de").range(from, from + 999);
      if (e) { setError(e.message); return; }
      out.push(...(data as P[]));
      if (data.length < 1000) break;
    }
    setProducts(out.filter((p) => !p.sku?.includes("~dup-"))); // merged copies (stock 0, history only)
  };
  const loadMoves = async (reset = false) => {
    if (!supabase) return;
    const start = reset ? 0 : moves.length;
    let query = supabase.from("inventory_movements").select("id,product_id,product_name,sku,qty_before,qty_after,diff,reason,import_id,created_at").order("created_at", { ascending: false }).range(start, start + 49);
    if (reason !== "all") query = query.eq("reason", reason);
    if (mq.trim()) query = query.or(`product_name.ilike.%${mq.trim().replace(/[%,()]/g, " ")}%,sku.ilike.%${mq.trim().replace(/[%,()]/g, " ")}%`);
    const { data, error: e } = await query;
    if (e) { setError(e.message); return; }
    setMoves((m) => (reset ? (data as Move[]) : [...m, ...(data as Move[])]));
    setMoreMoves((data ?? []).length === 50);
  };

  useEffect(() => {
    loadProducts();
    supabase?.from("inventory_imports").select("id,file_name,mode,stock_mode,created_at,summary").order("created_at", { ascending: false }).limit(8).then(({ data, error: e }) => {
      if (e) setError(e.message);
      else setImports(data as Imp[]);
    });
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => loadMoves(true), 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mq, reason]);

  const stats = useMemo(() => {
    const ps = products ?? [];
    const s = { total: ps.length, single: 0, graded: 0, sealed: 0, accessory: 0, inStock: 0, out: 0, low: 0, hidden: 0, units: 0 };
    for (const p of ps) {
      s[group(p.kind) as "single"]++;
      if (p.status === "draft") s.hidden++;
      s.units += p.stock;
      if (p.stock <= 0) s.out++;
      else { s.inStock++; if (p.stock <= 3) s.low++; }
    }
    return s;
  }, [products]);

  const dex = usePokedex();
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const match = makeMatcher(q, "en", dex); // Pokémon names in any language (same search as the shop)
    const r = (products ?? []).filter((p) =>
      (cat === "all" || group(p.kind) === cat) &&
      (stockF === "all" || (stockF === "out" ? p.stock <= 0 : stockF === "low" ? p.stock > 0 && p.stock <= 3 : stockF === "in" ? p.stock > 0 : p.status === "draft")) &&
      (!needle || match(p.name_de, (p as { name_en?: string | null }).name_en, (p as { name_fr?: string | null }).name_fr, p.sku)),
    );
    const sorters: Record<string, (a: P, b: P) => number> = {
      stockAsc: (a, b) => a.stock - b.stock || a.name_de.localeCompare(b.name_de),
      stockDesc: (a, b) => b.stock - a.stock,
      name: (a, b) => a.name_de.localeCompare(b.name_de),
      price: (a, b) => b.price_cents - a.price_cents,
    };
    return r.sort(sorters[sort]);
  }, [products, q, cat, stockF, sort, dex]);
  const PER = 50;
  const rows = list.slice(page * PER, page * PER + PER);

  const saveStock = async (p: P) => {
    if (!supabase) return;
    const v = Number(edit[p.id]);
    if (!Number.isInteger(v) || v < 0) return;
    const { error: e } = await supabase.from("products").update({ stock: v, updated_at: new Date().toISOString() }).eq("id", p.id);
    if (e) { setError(e.message); return; }
    setProducts((ps) => ps?.map((x) => (x.id === p.id ? { ...x, stock: v } : x)) ?? null);
    setEdit(({ [p.id]: _, ...rest }) => rest);
    setSaved(p.id);
    if (p.stock <= 0 && v > 0) runRestockMails(); // back in stock → wishlist e-mails
    window.setTimeout(() => setSaved(null), 1800);
    loadMoves(true);
  };

  /** Online sales as CSV in the column order of the "Verkäufe" sheet. */
  const exportSales = async () => {
    if (!supabase) return;
    setExporting(true);
    try {
      const since = imports[0]?.created_at ?? null;
      const rows = await onlineSales(supabase, since);
      const kindArt = (k?: string) => (!k ? "" : k === "single" ? "Single" : k === "graded" ? "Slab" : (ACCESSORY_KINDS as string[]).includes(k) ? "Zubehör" : "Sealed");
      const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const lines = [
        ["Datum", "SKU", "TCG", "Art", "Vertriebskanal", "Menge", "VK/Stk €", "Umsatz €", "Bestellnummer", "Notizen"].map(esc).join(";"),
        ...rows.map((r) =>
          [
            new Date(r.orders.created_at).toLocaleDateString("de-LU"),
            r.products?.sku ?? "",
            r.products?.game ?? "",
            kindArt(r.products?.kind),
            "Website",
            r.qty,
            (r.unit_cents / 100).toFixed(2).replace(".", ","),
            ((r.unit_cents * r.qty) / 100).toFixed(2).replace(".", ","),
            r.orders.number,
            r.products?.sku ? "" : r.name,
          ].map(esc).join(";"),
        ),
      ];
      const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Noctaris online sales ${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      { const u = a.href; window.setTimeout(() => URL.revokeObjectURL(u), 1500); } // revoking at once can cancel the download in some browsers
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  };

  const tile = (label: string, value: number | string, tone?: string, onClick?: () => void) => (
    <button onClick={onClick} disabled={!onClick} className={cn("rounded-[12px] border border-line bg-surface p-4 text-left shadow-tile transition enabled:hover:border-brand/40", tone)}>
      <span className="block text-[12px] font-semibold uppercase tracking-wide text-faint">{label}</span>
      <span className="mt-1 block text-[26px] font-extrabold tracking-tight">{value}</span>
    </button>
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuBoxes className="size-6 text-link" /> Inventory</h1>
          <p className="mt-1 text-[14px] text-muted">One stock for the whole shop: imports, online sales, refunds and manual edits all change the same number.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={exportSales} disabled={exporting} className={button({ variant: "outline", size: "sm" })}>
            {exporting ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuDownload className="size-4" />} Online sales (CSV)
          </button>
          <button onClick={() => navigate("/admin?tab=import")} className={button({ size: "sm" })}>Excel import</button>
        </div>
      </header>
      {error && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{error}</p>}

      {!products ? (
        <div className="h-28 animate-pulse rounded-tile bg-sunken" />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {tile("Products", stats.total)}
          {tile("Single cards", stats.single + stats.graded, undefined, () => { setCat("single"); setPage(0); })}
          {tile("Sealed", stats.sealed, undefined, () => { setCat("sealed"); setPage(0); })}
          {tile("Accessories", stats.accessory, undefined, () => { setCat("accessory"); setPage(0); })}
          {tile("Units in stock", stats.units)}
          {tile("In stock", stats.inStock, undefined, () => { setStockF("in"); setPage(0); })}
          {tile("Low stock (1–3)", stats.low, "text-low dark:text-low", () => { setStockF("low"); setPage(0); })}
          {tile("Sold out", stats.out, "text-sale", () => { setStockF("out"); setPage(0); })}
          {tile("Admin only", stats.hidden, undefined, () => { setStockF("hidden"); setPage(0); })}
          {tile("Graded", stats.graded, undefined, () => { setCat("graded"); setPage(0); })}
        </div>
      )}

      {/* Stock list */}
      <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
        <h2 className="text-[16px] font-bold">Stock</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <label className="relative min-w-[200px] flex-1">
            <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Name or SKU" aria-label="Search products" className="h-10 w-full rounded-[8px] border border-line bg-surface pl-9 pr-3 text-[14px]" />
          </label>
          <select value={cat} onChange={(e) => { setCat(e.target.value); setPage(0); }} aria-label="Category" className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]">
            <option value="all">All categories</option>
            {Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={stockF} onChange={(e) => { setStockF(e.target.value); setPage(0); }} aria-label="Stock" className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]">
            <option value="all">Any stock</option><option value="in">In stock</option><option value="low">Low (1–3)</option><option value="out">Sold out</option><option value="hidden">Admin only</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]">
            <option value="stockAsc">Stock ↑</option><option value="stockDesc">Stock ↓</option><option value="name">Name</option><option value="price">Price ↓</option>
          </select>
        </div>
        <div className="-mx-5 mt-3 overflow-x-auto px-5">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-left text-[13.5px]">
            <thead><tr className="text-[11px] uppercase tracking-wide text-faint">{["Product", "Category", "Price", "Stock", ""].map((h, i) => <th key={i} className="border-b border-line pb-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="border-b border-line py-2 pr-3">
                    <b>{p.name_de}</b>{p.status === "draft" && <span className="ml-2 rounded bg-sunken px-1.5 py-0.5 text-[11px] text-muted">admin only</span>}
                    <span className="block font-mono text-[11px] text-faint">{p.sku ?? "no SKU"}{p.card_language ? ` · ${p.card_language}` : ""}{p.condition ? ` · ${p.condition}` : ""}</span>
                  </td>
                  <td className="border-b border-line py-2 pr-3 text-muted">{GROUP_LABEL[group(p.kind)]}</td>
                  <td className="border-b border-line py-2 pr-3">{formatPrice(p.price_cents, "de")}</td>
                  <td className="border-b border-line py-2 pr-3">
                    <input
                      type="number" min="0" step="1" inputMode="numeric"
                      value={edit[p.id] ?? String(p.stock)}
                      onChange={(e) => setEdit((m) => ({ ...m, [p.id]: e.target.value }))}
                      onKeyDown={(e) => e.key === "Enter" && saveStock(p)}
                      aria-label={`Stock of ${p.name_de}`}
                      className={cn("h-9 w-20 rounded-[8px] border bg-surface px-2 text-right font-bold", p.stock <= 0 ? "border-sale/40 text-sale" : p.stock <= 3 ? "border-low/60" : "border-line")}
                    />
                  </td>
                  <td className="border-b border-line py-2 text-right">
                    {saved === p.id ? <span className="inline-flex items-center gap-1 text-[12.5px] text-ok"><LuCheck className="size-4" /> saved</span> :
                      edit[p.id] != null && edit[p.id] !== String(p.stock) && <button onClick={() => saveStock(p)} className={button({ size: "sm" })}>Save</button>}
                  </td>
                </tr>
              ))}
              {products && !rows.length && <tr><td colSpan={5} className="py-6 text-center text-muted">No products in this view.</td></tr>}
            </tbody>
          </table>
        </div>
        {list.length > PER && (
          <div className="mt-3 flex items-center justify-between text-[13px]">
            <button disabled={page === 0} onClick={() => setPage((x) => x - 1)} className={button({ variant: "outline", size: "sm" })}>Previous</button>
            <span className="text-muted">{page * PER + 1}–{Math.min(list.length, page * PER + PER)} of {list.length}</span>
            <button disabled={(page + 1) * PER >= list.length} onClick={() => setPage((x) => x + 1)} className={button({ variant: "outline", size: "sm" })}>Next</button>
          </div>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        {/* Stock history */}
        <section className="min-w-0 rounded-tile border border-line bg-surface p-5 shadow-tile">
          <h2 className="flex items-center gap-2 text-[16px] font-bold"><LuHistory className="size-5" /> Stock history</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <input value={mq} onChange={(e) => setMq(e.target.value)} placeholder="Product or SKU" aria-label="Search history" className="h-10 min-w-[180px] flex-1 rounded-[8px] border border-line bg-surface px-3 text-[14px]" />
            <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]">
              <option value="all">All reasons</option>
              {Object.entries(REASON).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="-mx-5 mt-3 overflow-x-auto px-5">
            <table className="w-full min-w-[560px] border-separate border-spacing-0 text-left text-[13px]">
              <thead><tr className="text-[11px] uppercase tracking-wide text-faint">{["When", "Product", "Before", "After", "Change", "Reason"].map((h) => <th key={h} className="border-b border-line pb-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
              <tbody>
                {moves.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap border-b border-line py-1.5 pr-3 text-muted">{when(m.created_at)}</td>
                    <td className="border-b border-line py-1.5 pr-3">{m.product_name ?? "—"}<span className="block font-mono text-[11px] text-faint">{m.sku ?? ""}</span></td>
                    <td className="border-b border-line py-1.5 pr-3">{m.qty_before}</td>
                    <td className="border-b border-line py-1.5 pr-3 font-bold">{m.qty_after}</td>
                    <td className={cn("border-b border-line py-1.5 pr-3 font-bold", m.diff > 0 ? "text-ok" : "text-sale")}>{m.diff > 0 ? `+${m.diff}` : m.diff}</td>
                    <td className="border-b border-line py-1.5 pr-3">{REASON[m.reason] ?? m.reason}</td>
                  </tr>
                ))}
                {!moves.length && <tr><td colSpan={6} className="py-6 text-center text-muted">No stock changes yet.</td></tr>}
              </tbody>
            </table>
          </div>
          {moreMoves && moves.length > 0 && <button onClick={() => loadMoves()} className={cn(button({ variant: "outline", size: "sm" }), "mt-3")}>Load more</button>}
        </section>

        {/* Imports */}
        <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
          <h2 className="text-[16px] font-bold">Recent imports</h2>
          <ul className="mt-3 space-y-2">
            {imports.map((i) => (
              <li key={i.id} className="rounded-[10px] border border-line p-3 text-[13px]">
                <p className="font-semibold">{i.file_name}</p>
                <p className="text-muted">{when(i.created_at)} · mode {i.mode} · stock {i.stock_mode === "set" ? "set" : "added"}</p>
                <p className="mt-1">{i.summary.created ?? 0} new · {i.summary.updated ?? 0} updated · {i.summary.stock_changes ?? 0} stock changes</p>
              </li>
            ))}
            {!imports.length && <li className="text-[13px] text-muted">No imports yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
