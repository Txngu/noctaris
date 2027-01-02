import { useEffect, useState } from "react";
import { LuGauge, LuExternalLink } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { cn } from "../../../lib/cn";

/**
 * Supabase Pro usage on the admin start page (owner, 1 Jan 2027: "warn me before the Pro maximum").
 * Reads database + file size from admin_usage() (shop45.sql). Read-only, changes nothing.
 * Egress and monthly users can't be read from the database → Supabase usage page.
 * The real cost blocker is Supabase's own "Spend Cap" (Organization → Billing → Cost Control).
 */
const GB = 1024 ** 3;
const LIMITS = { db: 8 * GB, files: 100 * GB }; // Pro plan quotas included in the price
type Usage = { db_bytes: number; files_bytes: number | null };

const fmt = (b: number) => (b >= GB ? `${(b / GB).toFixed(2)} GB` : `${Math.max(0.01, b / 1024 ** 2).toFixed(b < 10 * 1024 ** 2 ? 1 : 0)} MB`);

function Bar({ label, used, limit }: { label: string; used: number | null; limit: number }) {
  const pct = used == null ? null : Math.min(100, (used / limit) * 100);
  const level = pct == null ? "ok" : pct >= 100 ? "full" : pct >= 80 ? "near" : "ok";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="font-semibold">{label}</span>
        <span className={cn("tabular-nums", level === "full" ? "font-bold text-sale" : level === "near" ? "font-bold text-low" : "text-muted")}>
          {used == null ? "–" : `${fmt(used)} of ${fmt(limit)} (${pct!.toFixed(pct! < 1 ? 1 : 0)}%)`}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct == null ? undefined : Math.round(pct)}>
        <div className={cn("h-full rounded-full", level === "full" ? "bg-sale" : level === "near" ? "bg-low" : "bg-ok")} style={{ width: `${pct ?? 0}%` }} />
      </div>
    </div>
  );
}

export function UsageMeter() {
  const [u, setU] = useState<Usage | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "error">("loading");
  useEffect(() => {
    if (!supabase) return setState("error");
    void supabase.rpc("admin_usage").then(({ data, error }) => {
      if (error) return setState(/admin_usage|function|404|PGRST202/i.test(`${error.code} ${error.message}`) ? "missing" : "error");
      setU(data as Usage);
      setState("ok");
    });
  }, []);
  const near = !!u && (u.db_bytes >= 0.8 * LIMITS.db || (u.files_bytes ?? 0) >= 0.8 * LIMITS.files);

  return (
    <section aria-labelledby="usage-h" className={cn("rounded-tile border bg-surface p-4 shadow-tile", near ? "border-low/50" : "border-line")}>
      <h2 id="usage-h" className="flex items-center gap-2 text-[15px] font-bold"><LuGauge aria-hidden="true" className="size-5 text-link" /> Supabase Pro usage</h2>
      <div aria-live="polite">
        {state === "loading" && <p className="mt-2 text-[13px] text-muted">Checking…</p>}
        {state === "missing" && <p className="mt-2 text-[13px] text-muted">Run <code>supabase/shop45.sql</code> first to see this.</p>}
        {state === "error" && <p className="mt-2 text-[13px] text-muted">Could not read the usage right now.</p>}
        {state === "ok" && u && (
          <div className="mt-3 space-y-3">
            <Bar label="Database" used={u.db_bytes} limit={LIMITS.db} />
            <Bar label="Files (pictures)" used={u.files_bytes} limit={LIMITS.files} />
            {near && <p className="text-[13px] font-semibold text-low">Close to the Pro limit. With the Spend Cap ON you pay nothing extra – but new usage stops until next month.</p>}
          </div>
        )}
      </div>
      <p className="mt-3 text-[12.5px] text-muted">
        Traffic (egress) and monthly users are only shown by Supabase.{" "}
        <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-link hover:underline">
          Open Supabase → Organization → Usage <LuExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      </p>
    </section>
  );
}
