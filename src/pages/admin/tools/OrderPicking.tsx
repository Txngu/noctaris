import { useCallback, useEffect, useMemo, useState } from "react";
import { LuCheck, LuLoaderCircle, LuMapPin, LuMinus, LuPlus, LuPrinter, LuRefreshCw, LuTriangleAlert } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { CardImage } from "../../../components/ui/CardImage";
import { formatPrice } from "../../../lib/format";
import { cn } from "../../../lib/cn";

// Picking list of one order: which piece lies where (Lagerplatz, Batch, Scan No, cert number).
// Admin-only data (stock_locations / order_picks, RLS is_admin) – customers never load it.
// Marking pieces as collected never changes the order status; "shipped" stays a separate step.

type Product = {
  sku: string | null; kind: string; name_de: string; set_name: string | null; set_code: string | null; card_number: string | null;
  condition: string | null; variant: string | null; card_language: string | null; product_language: string | null;
  grader: string | null; grade: string | null; cert_number: string | null; images: string[] | null;
  card: { image_small: string | null } | null;
  product_private: { location: string | null } | null;
};
type Line = { id: number; name: string; qty: number; unit_cents: number; product_id: string | null; product: Product | null };
type Pick = {
  id: number; order_item_id: number | null; product_id: string | null; qty: number; picked: number; source: string | null; sku: string | null;
  lagerplatz: string | null; batch: string | null; scan_no: number | null; cert_number: string | null; released: boolean;
  location: { lagerplatz: string | null; batch: string | null; scan_no: number | null; number_full: string | null; active: boolean } | null;
  location_id: number | null;
};
type Row = Pick & { line: Line | null; place: string | null; moved: string | null; fallback: string | null; srcLabel: string };

const SOURCE: Record<string, string> = { bulk: "Bulk", single: "Single Cards", sealed: "Sealed", graded: "Graded Cards" };
const srcOfKind = (k?: string) => (k === "graded" ? "graded" : k === "single" ? "single" : "sealed");
type Group = "lagerplatz" | "source" | "batch" | "none";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function OrderPicking({ orderId, orderNumber, status }: { orderId: string; orderNumber?: number | string; status?: string }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [group, setGroup] = useState<Group>("lagerplatz");
  const history = status === "shipped" || status === "cancelled" || status === "refunded";

  const load = useCallback(async () => {
    if (!supabase) return;
    const prod = "sku,kind,name_de,set_name,set_code,card_number,condition,variant,card_language,product_language,grader,grade,cert_number,images,card:tcg_cards!card_id(image_small),product_private(location)";
    const [a, b] = await Promise.all([
      supabase.from("order_items").select(`id,name,qty,unit_cents,product_id,product:products(${prod})`).eq("order_id", orderId).order("id"),
      supabase.from("order_picks").select("id,order_item_id,product_id,qty,picked,source,sku,lagerplatz,batch,scan_no,cert_number,released,location_id,location:stock_locations(lagerplatz,batch,scan_no,number_full,active)").eq("order_id", orderId).order("id"),
    ]);
    if (a.error) { setErr(a.error.message); setLines([]); return; }
    setLines(a.data as unknown as Line[]);
    if (b.error) { setErr(/order_picks|stock_locations/.test(b.error.message) ? "Run supabase/shop35.sql in Supabase to see storage places." : b.error.message); setPicks([]); return; }
    setErr("");
    setPicks(b.data as unknown as Pick[]);
  }, [orderId]);
  useEffect(() => { void load(); }, [load]);

  const rows: Row[] = useMemo(() => {
    const byItem = new Map((lines ?? []).map((l) => [l.id, l]));
    return picks.map((p) => {
      const line = (p.order_item_id != null ? byItem.get(p.order_item_id) : null) ?? (lines ?? []).find((l) => l.product_id === p.product_id) ?? null;
      const now = p.location?.lagerplatz ?? null;
      // Open orders show where the piece is NOW (location changed in a later import); finished orders keep the history.
      const place = history ? p.lagerplatz ?? now : now ?? p.lagerplatz;
      const moved = p.location_id && p.lagerplatz && now && now !== p.lagerplatz ? (history ? `now ${now}` : `was ${p.lagerplatz} when ordered`) : null;
      const fallback = !p.location_id ? line?.product?.product_private?.location ?? null : null;
      return { ...p, line, place, moved, fallback, srcLabel: SOURCE[p.source ?? srcOfKind(line?.product?.kind)] ?? "—" };
    });
  }, [picks, lines, history]);

  const groups = useMemo(() => {
    const key = (r: Row) =>
      group === "none" ? "All items"
      : group === "source" ? r.srcLabel
      : group === "batch" ? (r.batch ? `${r.srcLabel} — ${r.batch}` : `${r.srcLabel} — no batch`)
      : r.place ? `${r.srcLabel} — ${r.place}` : "Storage Location Missing";
    const m = new Map<string, Row[]>();
    for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
    for (const list of m.values()) list.sort((a, b) => (a.batch ?? "").localeCompare(b.batch ?? "", undefined, { numeric: true }) || (a.scan_no ?? 1e9) - (b.scan_no ?? 1e9) || a.id - b.id);
    return [...m].sort((a, b) => Number(a[0] === "Storage Location Missing") - Number(b[0] === "Storage Location Missing") || a[0].localeCompare(b[0], undefined, { numeric: true }));
  }, [rows, group]);

  const total = rows.reduce((n, r) => n + r.qty, 0);
  const done = rows.reduce((n, r) => n + r.picked, 0);
  const missing = rows.filter((r) => !r.place).reduce((n, r) => n + r.qty, 0);
  const ordered = (lines ?? []).reduce((n, l) => n + l.qty, 0);

  const setPicked = async (r: Row, v: number) => {
    if (!supabase) return;
    const picked = Math.max(0, Math.min(r.qty, v));
    setPicks((x) => x.map((p) => (p.id === r.id ? { ...p, picked } : p)));
    const { error } = await supabase.from("order_picks").update({ picked, picked_at: picked ? new Date().toISOString() : null }).eq("id", r.id);
    if (error) { setErr(error.message); void load(); }
  };
  const allocate = async (retry: boolean) => {
    if (!supabase) return;
    setBusy("alloc");
    const { error } = await supabase.rpc("admin_allocate_order", { p_order: orderId, p_retry_missing: retry });
    setBusy("");
    if (error) setErr(error.message); else void load();
  };

  const print = () => {
    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) return setErr("The browser blocked the print window – allow pop-ups for this site.");
    const body = groups.map(([g, list]) => `
      <h2>${esc(g)}</h2>
      <table><thead><tr><th>✓</th><th>Qty</th><th>Product</th><th>Set · No.</th><th>Lang · Cond.</th><th>SKU</th><th>Source</th><th>Lagerplatz</th><th>Batch</th><th>Scan No</th><th>Cert</th></tr></thead><tbody>
      ${list.map((r) => {
        const p = r.line?.product;
        return `<tr><td class="box">${"☐ ".repeat(Math.min(r.qty, 10)).trim()}</td><td>${r.qty}</td><td><b>${esc(r.line?.name ?? p?.name_de ?? "—")}</b>${p?.variant ? `<br><small>${esc(p.variant)}</small>` : ""}</td>
          <td>${esc(p?.set_name ?? "")}${p?.card_number ? ` · #${esc(r.location?.number_full ?? p.card_number)}` : ""}</td>
          <td>${esc([p?.card_language ?? p?.product_language, p?.condition].filter(Boolean).join(" · "))}</td>
          <td class="mono">${esc(r.sku ?? p?.sku ?? "")}</td><td>${esc(r.srcLabel)}</td>
          <td>${r.place ? esc(r.place) : `<b>Storage Location Missing</b>${r.fallback ? `<br><small>product: ${esc(r.fallback)}</small>` : ""}`}</td>
          <td>${esc(r.batch ?? "")}</td><td>${esc(r.scan_no ?? "")}</td><td>${esc(r.cert_number ?? (p?.kind === "graded" ? p?.cert_number : "") ?? "")}${p?.kind === "graded" && p?.grader ? `<br><small>${esc(p.grader)} ${esc(p.grade ?? "")}</small>` : ""}</td></tr>`;
      }).join("")}</tbody></table>`).join("");
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Picking list – order #${esc(orderNumber ?? "")}</title>
      <style>body{font:12px/1.35 system-ui,sans-serif;margin:18px;color:#111}h1{font-size:18px;margin:0 0 4px}h2{font-size:13px;margin:16px 0 4px;border-bottom:2px solid #111;padding-bottom:2px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:4px 5px;text-align:left;vertical-align:top}th{background:#eee;font-size:11px}
      .box{font-size:16px;white-space:nowrap}.mono{font-family:ui-monospace,monospace;font-size:10.5px}small{color:#555}p{margin:0 0 8px}</style></head>
      <body><h1>Picking list – order #${esc(orderNumber ?? "")}</h1><p>${total} piece(s) · ${missing ? `${missing} without storage location` : "all placed"} · printed ${esc(new Date().toLocaleString("en-GB"))}</p>${body}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
  };

  if (!lines) return <div className="h-20 animate-pulse rounded-[8px] bg-sunken" />;

  return (
    <section className="rounded-[10px] border border-line bg-surface" aria-label="Picking list">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <p className="flex items-center gap-1.5 text-[13.5px] font-bold"><LuMapPin className="size-4 text-link" /> Picking list <span className="font-normal text-muted">(internal)</span></p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12.5px] text-muted">Group by{" "}
            <select value={group} onChange={(e) => setGroup(e.target.value as Group)} className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[12.5px] text-ink">
              <option value="lagerplatz">Lagerplatz</option><option value="source">Inventory source</option><option value="batch">Batch (Scan No order)</option><option value="none">No grouping</option>
            </select>
          </label>
          {rows.length > 0 && <button type="button" onClick={print} className={button({ variant: "outline", size: "sm" })}><LuPrinter className="size-4" /> Print</button>}
          <button type="button" onClick={() => void load()} aria-label="Reload picking list" className={button({ variant: "ghost", size: "sm" })}><LuRefreshCw className="size-4" /></button>
        </div>
      </div>
      {err && <p className="px-3 py-2 text-[13px] text-sale">{err}</p>}

      {!err && !rows.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-[13px]">
          <span className="text-muted">{status === "paid" || status === "shipped" ? "Storage places were not assigned to this order yet (paid before the storage system existed)." : "Storage places are assigned when the order is paid."}</span>
          {(status === "paid" || status === "shipped") && (
            <button type="button" disabled={busy === "alloc"} onClick={() => void allocate(false)} className={button({ size: "sm" })}>{busy === "alloc" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuMapPin className="size-4" />} Find storage places</button>
          )}
        </div>
      ) : rows.length > 0 && (
        <>
          <div className="px-3 pt-2.5">
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]">
              <span>To collect: <b>{total}</b></span><span>Collected: <b className="text-ok">{done}</b></span><span>Remaining: <b>{total - done}</b></span>
              <span className={missing ? "font-semibold text-sale" : ""}>Missing storage location: {missing}</span>
              {ordered !== total && <span className="font-semibold text-sale">Ordered {ordered} – allocated {total}</span>}
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Picking progress">
              <div className="h-full rounded-full bg-ok transition-all" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
            </div>
            {missing > 0 && !history && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-sale"><LuTriangleAlert className="size-4" /> Some pieces have no storage place. Fix the Lagerplatz in the Excel (or in the product) and
                <button type="button" disabled={busy === "alloc"} onClick={() => void allocate(true)} className={button({ variant: "outline", size: "sm" })}>try again</button></p>
            )}
          </div>
          {groups.map(([g, list]) => (
            <div key={g} className="mt-2">
              <p className={cn("bg-sunken px-3 py-1 text-[12.5px] font-bold", g === "Storage Location Missing" && "text-sale")}>{g}</p>
              <ul className="divide-y divide-line">
                {list.map((r) => {
                  const p = r.line?.product;
                  const img = p?.images?.[0] ?? p?.card?.image_small ?? null;
                  const full = r.picked >= r.qty;
                  return (
                    <li key={r.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2", full && "bg-ok/5")}>
                      {r.qty === 1 ? (
                        <button type="button" aria-pressed={full} aria-label={full ? "Mark as not collected" : "Mark as collected"} onClick={() => void setPicked(r, full ? 0 : 1)}
                          className={cn("grid size-7 shrink-0 place-items-center rounded-[6px] border-2", full ? "border-ok bg-ok text-white" : "border-line bg-surface")}>
                          {full && <LuCheck className="size-4" />}
                        </button>
                      ) : (
                        <span className="flex shrink-0 items-center gap-1">
                          <button type="button" aria-label="One less collected" onClick={() => void setPicked(r, r.picked - 1)} className="grid size-7 place-items-center rounded-[6px] border border-line"><LuMinus className="size-3.5" /></button>
                          <b className={cn("w-10 text-center text-[13px]", full && "text-ok")}>{r.picked}/{r.qty}</b>
                          <button type="button" aria-label="One more collected" onClick={() => void setPicked(r, r.picked + 1)} className="grid size-7 place-items-center rounded-[6px] border border-line"><LuPlus className="size-3.5" /></button>
                        </span>
                      )}
                      <CardImage src={img} alt="" fit="cover" className="h-14 w-10 shrink-0 rounded" />
                      <span className="min-w-[200px] flex-1 text-[12.5px]">
                        <b className="block text-[13.5px]">{r.qty} × {r.line?.name ?? p?.name_de ?? "product deleted"}</b>
                        <span className="text-muted">{[p?.set_name, p?.card_number && `#${r.location?.number_full ?? p.card_number}`, p?.card_language ?? p?.product_language, p?.condition, p?.variant].filter(Boolean).join(" · ")}</span>
                        {p?.kind === "graded" && <span className="block">{[p.grader, p.grade].filter(Boolean).join(" ")} · Cert <b className="font-mono">{r.cert_number ?? p.cert_number ?? "—"}</b></span>}
                        <span className="block font-mono text-[11.5px] text-faint">{r.sku ?? p?.sku ?? ""}</span>
                      </span>
                      <span className="min-w-[180px] text-[12.5px]">
                        <span className="block text-muted">{r.srcLabel}</span>
                        {r.place ? <b className="block">{r.place}</b> : (
                          <b className="block text-sale">Storage Location Missing{r.fallback ? <span className="block font-normal text-muted">product says: {r.fallback}</span> : null}</b>
                        )}
                        {(r.batch || r.scan_no != null) && <span className="block">{r.batch ?? "—"}{r.scan_no != null ? ` · Scan No ${r.scan_no}` : ""}</span>}
                        {r.moved && <span className="block font-semibold text-low">Location changed – {r.moved}</span>}
                        {r.released && <span className="block text-muted">returned to stock (order cancelled)</span>}
                      </span>
                      {r.line && <span className="w-20 text-right text-[12.5px]">{formatPrice(r.line.unit_cents, "en")}<span className="block text-faint">each</span></span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="px-3 py-2 text-[12px] text-muted">Collecting pieces does not change the order status – mark it as shipped separately.</p>
        </>
      )}
    </section>
  );
}
