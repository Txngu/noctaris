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
    </div>
  );
}
