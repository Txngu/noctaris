import { useEffect, useState } from "react";
import { LuMailCheck, LuSend, LuLoaderCircle, LuRotateCcw } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { runRestockMails, type RestockRun } from "./restock";

type N = { id: number; email: string; status: string; error: string | null; created_at: string; sent_at: string | null; products: { name_de: string; slug: string } | null };
const when = (d: string | null) => (d ? new Date(d).toLocaleString("de-LU", { dateStyle: "short", timeStyle: "short" }) : "—");
const TONE: Record<string, string> = { pending: "bg-low/20 text-[#a16207]", sent: "bg-ok/15 text-ok", error: "bg-sale/15 text-sale", skipped: "bg-sunken text-muted" };

/** History of "back in stock" e-mails, delivery errors, and a button to send waiting ones now. */
export function RestockMails() {
  const [rows, setRows] = useState<N[] | null>(null);
  const [status, setStatus] = useState("all");
  const [run, setRun] = useState<RestockRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = () => {
    if (!supabase) return;
    let q = supabase.from("restock_notifications").select("id,email,status,error,created_at,sent_at,products(name_de,slug)").order("created_at", { ascending: false }).limit(300);
    if (status !== "all") q = q.eq("status", status);
    q.then(({ data, error }) => (error ? setErr(error.message) : setRows(data as unknown as N[])));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [status]);

  const send = async () => {
    setBusy(true);
    setRun(await runRestockMails());
    setBusy(false);
    load();
  };
  const retry = async (id: number) => {
    if (!supabase) return;
    const { error } = await supabase.from("restock_notifications").update({ status: "pending", error: null }).eq("id", id);
    if (error) setErr(error.message.includes("restock_one_pending") ? "A newer mail for this item is already waiting." : error.message);
    load();
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuMailCheck className="size-6 text-brand" /> Restock e-mails</h1>
          <p className="mt-1 text-[14px] text-muted">When a wishlist item goes from “not available” to “in stock”, one e-mail per customer is queued. Re-imports of stock that is already available never queue another one.</p>
        </div>
        <button onClick={send} disabled={busy} className={button({ size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuSend className="size-4" />} Send waiting e-mails now</button>
      </header>
      {run && (
        <p className={cn("rounded-[8px] px-3 py-2 text-[13.5px]", run.not_configured || run.error ? "bg-low/15 text-[#a16207]" : "bg-ok/10 text-ok")}>
          {run.error ? `Could not reach the mail function: ${run.error}` :
            run.not_configured ? `No mail service is set up yet – ${run.pending ?? 0} e-mails are waiting and nothing was sent.` :
            `${run.sent ?? 0} sent · ${run.failed ?? 0} failed · ${run.skipped ?? 0} skipped (sold out again or unsubscribed).`}
        </p>
      )}
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}
      <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]">
          {["all", "pending", "sent", "error", "skipped"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <div className="-mx-5 mt-3 overflow-x-auto px-5">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-left text-[13.5px]">
            <thead><tr className="text-[11px] uppercase tracking-wide text-faint">{["Queued", "Customer", "Item", "Status", "Sent", ""].map((h) => <th key={h} className="border-b border-line pb-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {(rows ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap border-b border-line py-2 pr-3 text-muted">{when(r.created_at)}</td>
                  <td className="border-b border-line py-2 pr-3">{r.email}</td>
                  <td className="border-b border-line py-2 pr-3">{r.products?.name_de ?? "—"}</td>
                  <td className="border-b border-line py-2 pr-3">
                    <span className={cn("rounded-[6px] px-2 py-0.5 text-[12px] font-semibold", TONE[r.status])}>{r.status}</span>
                    {r.error && <span className="mt-0.5 block max-w-[260px] truncate text-[11.5px] text-faint" title={r.error}>{r.error}</span>}
                  </td>
                  <td className="whitespace-nowrap border-b border-line py-2 pr-3 text-muted">{when(r.sent_at)}</td>
                  <td className="border-b border-line py-2 text-right">{r.status === "error" && <button onClick={() => retry(r.id)} className={button({ variant: "ghost", size: "sm" })}><LuRotateCcw className="size-4" /> Retry</button>}</td>
                </tr>
              ))}
              {rows && !rows.length && <tr><td colSpan={6} className="py-6 text-center text-muted">Nothing here yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
