import { useEffect, useState } from "react";
import { LuLock } from "react-icons/lu";
import { supabase } from "../../lib/supabase";
import { button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";

type Priv = { cost_cents: number | null; location: string | null; owner: string | null; notes: string | null };
const EMPTY: Priv = { cost_cents: null, location: null, owner: null, notes: null };

/** Purchase price, storage place, owner and notes – stored apart from the product, readable by admins only. */
export function PrivateBox({ productId }: { productId?: string }) {
  const [v, setV] = useState<Priv | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "saved" | "error">("idle");

  useEffect(() => {
    if (!productId || !supabase) return setV(EMPTY);
    supabase
      .from("product_private")
      .select("cost_cents,location,owner,notes")
      .eq("product_id", productId)
      .maybeSingle()
      .then(({ data }) => setV((data as Priv | null) ?? EMPTY));
  }, [productId]);

  if (!productId) return <p className="text-[13px] text-muted">Save the product first – then purchase price, storage place and notes can be added.</p>;
  if (!v) return <div className="h-24 animate-pulse rounded-[8px] bg-sunken" />;

  const input = "h-10 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand/60";
  const save = async () => {
    if (!supabase) return;
    setState("busy");
    const { error } = await supabase.from("product_private").upsert({ product_id: productId, ...v, updated_at: new Date().toISOString() });
    setState(error ? "error" : "saved");
  };

  return (
    <div className="rounded-[10px] border border-dashed border-line bg-sunken/40 p-4">
      <p className="mb-3 flex items-center gap-2 text-[12.5px] text-muted"><LuLock className="size-4" /> Never shown in the shop.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[13px] font-semibold">
          Purchase price (EK) €
          <input
            type="number"
            step="0.01"
            min="0"
            value={v.cost_cents == null ? "" : v.cost_cents / 100}
            onChange={(e) => setV({ ...v, cost_cents: e.target.value === "" ? null : Math.round(Number(e.target.value) * 100) })}
            className={cn(input, "mt-1")}
          />
        </label>
        <label className="block text-[13px] font-semibold">
          Storage place (Lagerplatz)
          <input value={v.location ?? ""} onChange={(e) => setV({ ...v, location: e.target.value || null })} className={cn(input, "mt-1")} />
        </label>
        <label className="block text-[13px] font-semibold">
          Owner (Eigentümer)
          <input value={v.owner ?? ""} onChange={(e) => setV({ ...v, owner: e.target.value || null })} className={cn(input, "mt-1")} />
        </label>
        <label className="block text-[13px] font-semibold sm:col-span-2">
          Notes
          <textarea value={v.notes ?? ""} onChange={(e) => setV({ ...v, notes: e.target.value || null })} rows={2} className={cn(input, "mt-1 h-auto py-2")} />
        </label>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={save} disabled={state === "busy"} className={button({ size: "sm", variant: "outline" })}>Save internal data</button>
        {state === "saved" && <span className="text-[13px] text-ok">Saved.</span>}
        {state === "error" && <span className="text-[13px] text-sale">Could not save.</span>}
      </div>
      <StoragePlaces productId={productId} />
    </div>
  );
}

type Place = { id: number; source: string; sheet: string | null; sku: string | null; lagerplatz: string | null; batch: string | null; scan_no: number | null; cert_number: string | null; qty: number; previous_lagerplatz: string | null };

/** Physical places of this product from the Excel imports (shop35.sql). Fixes here last until the next import of that sheet. */
function StoragePlaces({ productId }: { productId: string }) {
  const [list, setList] = useState<Place[] | null>(null);
  const [edit, setEdit] = useState<Record<number, Partial<Place>>>({});
  const [msg, setMsg] = useState("");
  const load = () => {
    if (!supabase) return;
    supabase.from("stock_locations").select("id,source,sheet,sku,lagerplatz,batch,scan_no,cert_number,qty,previous_lagerplatz")
      .eq("product_id", productId).eq("active", true).order("batch_no", { nullsFirst: false }).order("scan_no", { nullsFirst: false })
      .then(({ data, error }) => setList(error ? [] : (data as Place[])));
  };
  useEffect(load, [productId]);
  if (!list?.length) return null;
  const save = async (p: Place) => {
    if (!supabase) return;
    const e = edit[p.id] ?? {};
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if ("lagerplatz" in e) { patch.lagerplatz = e.lagerplatz || null; if ((e.lagerplatz || null) !== p.lagerplatz) { patch.previous_lagerplatz = p.lagerplatz; patch.lagerplatz_changed_at = new Date().toISOString(); } }
    if ("batch" in e) patch.batch = e.batch || null;
    if ("scan_no" in e) patch.scan_no = e.scan_no ?? null;
    const { error } = await supabase.from("stock_locations").update(patch).eq("id", p.id);
    setMsg(error ? `Could not save: ${error.message}` : "Saved – the next Excel import of this sheet writes the Excel value again, so change it in the Excel too.");
    if (!error) { setEdit((x) => { const n = { ...x }; delete n[p.id]; return n; }); load(); }
  };
  const cell = "h-8 w-full rounded-[6px] border border-line bg-surface px-2 text-[12.5px]";
  return (
    <div className="mt-4 border-t border-line pt-3">
      <p className="text-[13px] font-semibold">Storage places from the Excel ({list.reduce((n, p) => n + p.qty, 0)} pieces)</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[560px] text-[12.5px]">
          <thead className="text-left text-muted"><tr><th className="py-1 pr-2">Source</th><th className="pr-2">Lagerplatz</th><th className="pr-2">Batch</th><th className="pr-2">Scan No</th><th className="pr-2">Qty</th><th /></tr></thead>
          <tbody>
            {list.map((p) => {
              const e = edit[p.id] ?? {};
              const bulk = p.source === "bulk";
              return (
                <tr key={p.id} className="border-t border-line">
                  <td className="py-1 pr-2">{p.source}{p.sheet ? ` · ${p.sheet}` : ""}{p.cert_number ? ` · Cert ${p.cert_number}` : ""}</td>
                  <td className="pr-2"><input aria-label="Lagerplatz" value={(e.lagerplatz ?? p.lagerplatz) ?? ""} placeholder="Storage Location Missing" onChange={(ev) => setEdit((x) => ({ ...x, [p.id]: { ...e, lagerplatz: ev.target.value } }))} className={cn(cell, !p.lagerplatz && "border-sale/60")} /></td>
                  <td className="pr-2">{bulk ? <input aria-label="Batch" value={(e.batch ?? p.batch) ?? ""} onChange={(ev) => setEdit((x) => ({ ...x, [p.id]: { ...e, batch: ev.target.value } }))} className={cell} /> : <span className="text-faint">–</span>}</td>
                  <td className="pr-2">{bulk ? <input aria-label="Scan No" type="number" value={(e.scan_no ?? p.scan_no) ?? ""} onChange={(ev) => setEdit((x) => ({ ...x, [p.id]: { ...e, scan_no: ev.target.value === "" ? null : Number(ev.target.value) } }))} className={cn(cell, "w-20")} /> : <span className="text-faint">–</span>}</td>
                  <td className="pr-2">{p.qty}</td>
                  <td>{edit[p.id] && <button type="button" onClick={() => void save(p)} className={button({ size: "sm", variant: "outline" })}>Save</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {msg && <p className="mt-1 text-[12.5px] text-muted">{msg}</p>}
    </div>
  );
}
