// Admin → Data cleanup (owner, 29 Dec 2026; shop42.sql, edge function retention, GitHub Action retention.yml).
// Retention rules from the lawyer's table. Shows what is due now and what the nightly job did. OFF by default.
import { useCallback, useEffect, useState } from "react";
import { LuLoaderCircle, LuShieldCheck, LuPlay } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { StateNotice } from "../../../components/ui/StateNotice";
import { cn } from "../../../lib/cn";

type Preview = { enabled: boolean; carts: number; wishlists: number; unconfirmed: number; warn: number; inactive: number };
type Log = { id: number; ran_at: string; kind: string; counts: Record<string, number | boolean> };

const RULES: [string, string, keyof Preview | null][] = [
  ["Carts without an order", "90 days (3 months) after the last change", "carts"],
  ["Wishlists and wanted cards", "12 months without activity (change or sign-in)", "wishlists"],
  ["Sign-ups never confirmed", "30 days after sign-up – account deleted", "unconfirmed"],
  ["Accounts without sign-in", "after 23 months: warning e-mail", "warn"],
  ["", "2 years + 30 days after the warning: account deleted", "inactive"],
  ["Orders and invoices", "kept 10 years – never deleted here", null],
];

export function DataCleanup() {
  const [p, setP] = useState<Preview | null>(null);
  const [log, setLog] = useState<Log[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase!.rpc("retention_preview"),
      supabase!.from("retention_log").select("id,ran_at,kind,counts").order("ran_at", { ascending: false }).limit(15),
    ]);
    if (a.error) return setErr(/retention_preview|function/.test(a.error.message) ? "Run supabase/shop42.sql first (Supabase → SQL editor)." : a.error.message);
    setP(a.data as Preview);
    setLog((b.data ?? []) as Log[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (on: boolean) => {
    if (on && !window.confirm("Switch the automatic cleanup ON? From tonight, data older than the periods shown is deleted. This cannot be undone.")) return;
    setBusy(true); setMsg("");
    const { error } = await supabase!.from("shop_settings").update({ retention_enabled: on }).eq("id", 1);
    setBusy(false);
    if (error) return setMsg(error.message);
    await load();
  };
  const runNow = async () => {
    if (!window.confirm("Run the cleanup now? The data shown as due is deleted.")) return;
    setBusy(true); setMsg("");
    const { data, error } = await supabase!.functions.invoke("retention", { body: {} });
    setBusy(false);
    setMsg(error ? "Could not run – is the edge function \"retention\" deployed?" : `Done: ${JSON.stringify(data)}`);
    await load();
  };

  if (err) return <StateNotice kind="error" title="Data cleanup" text={err} />;
  if (!p) return <div className="h-40 animate-pulse rounded-tile bg-sunken" />;
  return (
    <div className="max-w-3xl space-y-4">
      <p className={cn("flex items-center gap-2 rounded-[10px] border px-4 py-3 text-[14px] font-semibold",
        p.enabled ? "border-ok/40 bg-ok/10" : "border-line bg-surface")} aria-live="polite">
        <LuShieldCheck className="size-5 shrink-0" />
        {p.enabled ? "Automatic cleanup is ON – it runs every night." : "Automatic cleanup is OFF – nothing is deleted automatically."}
      </p>

      <table className="w-full overflow-hidden rounded-[10px] border border-line bg-surface text-[13.5px]">
        <thead className="bg-sunken text-left text-[12.5px] text-muted"><tr><th className="px-3 py-2">Data</th><th className="px-3 py-2">Rule</th><th className="px-3 py-2 text-right">Due now</th></tr></thead>
        <tbody className="divide-y divide-line">
          {RULES.map(([what, rule, k], i) => (
            <tr key={i}><td className="px-3 py-2 font-semibold">{what}</td><td className="px-3 py-2 text-muted">{rule}</td>
              <td className="px-3 py-2 text-right tabular-nums">{k ? String(p[k]) : "—"}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="text-[12.5px] text-muted">Admin accounts are never cleaned up. Warning e-mails need the e-mail service (same as restock e-mails) – without it nobody is warned, so no inactive account is deleted.
        Customers can also delete their own account in Account → Settings.</p>

      <div className="flex flex-wrap gap-2">
        <button disabled={busy} onClick={() => void toggle(!p.enabled)} className={button({ variant: p.enabled ? "outline" : "primary", size: "sm" })}>
          {busy && <LuLoaderCircle className="size-4 animate-spin" />}{p.enabled ? "Switch OFF" : "Switch ON"}</button>
        {p.enabled && <button disabled={busy} onClick={() => void runNow()} className={button({ variant: "outline", size: "sm" })}><LuPlay className="size-4" />Run now</button>}
      </div>
      {msg && <p role="status" className="break-words text-[13px] text-muted">{msg}</p>}

      <section>
        <h3 className="text-[15px] font-bold">Last runs</h3>
        {log.length === 0 ? <p className="mt-1 text-[13px] text-muted">Nothing yet.</p> : (
          <ul className="mt-2 divide-y divide-line rounded-[10px] border border-line bg-surface text-[13px]">
            {log.map((l) => (
              <li key={l.id} className="flex flex-wrap gap-x-4 px-3 py-2">
                <span className="tabular-nums text-muted">{new Date(l.ran_at).toLocaleString("de-LU", { dateStyle: "short", timeStyle: "short" })}</span>
                <span className="font-semibold">{l.kind === "account_deleted" ? "Customer deleted own account" : "Cleanup"}</span>
                {l.kind === "cleanup" && <span className="text-muted">
                  {`carts ${l.counts.cart_rows ?? 0} · wishes ${l.counts.wish_rows ?? 0} · unconfirmed ${l.counts.unconfirmed ?? 0} · warned ${l.counts.warned ?? 0} · inactive deleted ${l.counts.inactive ?? 0}`}
                  {l.counts.failed ? ` · ${l.counts.failed} failed` : ""}{l.counts.mail_not_configured ? " · e-mail not set up" : ""}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
