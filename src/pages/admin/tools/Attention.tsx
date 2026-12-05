import { useEffect, useState } from "react";
import { LuTriangleAlert, LuCheck, LuLoaderCircle } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { navigate } from "../../../lib/router";
import { CONDITIONS } from "../../../data/types";
import { CardImage } from "../../../components/ui/CardImage";
import { button } from "../../../components/ui/Button";
import { formatPrice } from "../../../lib/format";

/** Old condition codes from before the MT · NM · EX · GD · LP · PL · PO scale. */
export const LEGACY_CONDITIONS = ["MP", "HP", "DMG"];

type Row = { id: string; name_de: string; sku: string | null; condition: string; set_name: string | null; card_number: string | null; images: string[] | null; stock: number; price_cents: number; status: string };

/** Number of products that need an admin decision (shown as a badge in the admin menu). */
export function useAttentionCount() {
  const [n, setN] = useState(0);
  useEffect(() => {
    supabase?.from("products").select("id", { count: "exact", head: true }).in("condition", LEGACY_CONDITIONS).then(({ count }) => setN(count ?? 0));
  }, []);
  return n;
}

/** Banner shown on the admin start page while something needs attention. */
export function AttentionBanner() {
  const n = useAttentionCount();
  if (!n) return null;
  return (
    <button onClick={() => navigate("/admin?tab=attention")} className="flex w-full items-center gap-3 rounded-tile border border-sale/30 bg-sale/8 px-4 py-3 text-left text-[14px] font-semibold text-sale hover:bg-sale/12">
      <LuTriangleAlert className="size-5 shrink-0" />
      <span>Admin attention needed: {n} product{n === 1 ? "" : "s"} still use an old condition (MP / HP / DMG). Click to fix.</span>
    </button>
  );
}

/** Products with an old condition code – pick the new condition and save, one by one. */
export function Attention() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});

  useEffect(() => {
    supabase?.from("products").select("id,name_de,sku,condition,set_name,card_number,images,stock,price_cents,status").in("condition", LEGACY_CONDITIONS).order("name_de").limit(2000)
      .then(({ data, error }) => (error ? setErr(error.message) : setRows(data as Row[])));
  }, []);

  const save = async (r: Row) => {
    const c = pick[r.id];
    if (!supabase || !c) return;
    setBusy(r.id);
    const { error } = await supabase.from("products").update({ condition: c, updated_at: new Date().toISOString() }).eq("id", r.id);
    setBusy(null);
    if (error) return setErr(error.message);
    setDone((d) => ({ ...d, [r.id]: c }));
  };

  const open = (rows ?? []).filter((r) => !done[r.id]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuTriangleAlert className="size-6 text-sale" /> Needs attention</h1>
        <p className="mt-1 text-[14px] text-muted">
          These products still use an old condition (MP, HP or DMG) that is not on the new scale MT · NM · EX · GD · LP · PL · PO. Look at the card and pick the right new condition. Nothing is changed automatically.
        </p>
      </header>
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}
      {!rows ? <div className="h-40 animate-pulse rounded-tile bg-sunken" /> : !open.length ? (
        <p className="flex items-center gap-2 rounded-tile border border-line bg-surface p-5 text-[15px] font-semibold text-ok shadow-tile"><LuCheck className="size-5" /> Nothing to do – all products use the new conditions.</p>
      ) : (
        <ul className="divide-y divide-line rounded-tile border border-line bg-surface shadow-tile">
          {open.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13.5px]">
              <CardImage src={r.images?.[0]} alt="" fit="cover" className="h-14 w-10 shrink-0 rounded" />
              <span className="min-w-[180px] flex-1">
                <span className="block font-bold">{r.name_de}</span>
                <span className="block text-[12px] text-muted">{[r.set_name, r.card_number && `#${r.card_number}`, r.sku, `stock ${r.stock}`, formatPrice(r.price_cents, "de"), r.status].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="rounded-[6px] bg-sale/12 px-2 py-0.5 font-bold text-sale">{r.condition}</span>
              <select value={pick[r.id] ?? ""} onChange={(e) => setPick((p) => ({ ...p, [r.id]: e.target.value }))} aria-label={`New condition for ${r.name_de}`} className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]">
                <option value="">New condition …</option>
                {CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button disabled={!pick[r.id] || busy === r.id} onClick={() => save(r)} className={button({ size: "sm" })}>
                {busy === r.id ? <LuLoaderCircle className="size-4 animate-spin" /> : "Save"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {Object.keys(done).length > 0 && <p className="text-[13px] font-semibold text-ok">{Object.keys(done).length} fixed.</p>}
    </div>
  );
}
