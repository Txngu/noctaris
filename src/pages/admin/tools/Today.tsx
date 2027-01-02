import { useEffect, useState } from "react";
import { LuClipboardCheck, LuWrench, LuMail, LuLifeBuoy, LuFileSpreadsheet, LuPackageX, LuArrowRight, LuStar, LuHandCoins } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { navigate } from "../../../lib/router";
import { cn } from "../../../lib/cn";
import { useAttentionCount } from "./Attention";
import { UsageMeter } from "./UsageMeter";

/**
 * Admin start page (owner, 30 Dec 2026: "clean, fast, a helper that helps me fix stuff").
 * Only what needs doing now, each with one click to the place where you do it. Real counts from the database.
 */
type Counts = { pack: number | null; messages: number | null; tickets: number | null; reviews: number | null; soldOut: number | null; trades: number | null };


export function Today() {
  const attention = useAttentionCount();
  const [c, setC] = useState<Counts>({ pack: null, messages: null, tickets: null, reviews: null, soldOut: null, trades: null });
  useEffect(() => {
    if (!supabase) return;
    const db = supabase;
    const n = (r: { count: number | null; error: unknown }) => (r.error ? null : r.count ?? 0);
    void Promise.all([
      db.from("orders").select("id", { count: "exact", head: true }).eq("status", "paid"),
      db.from("contact_messages").select("id", { count: "exact", head: true }).eq("handled", false),
      db.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open"),
      db.from("reviews").select("id", { count: "exact", head: true }).eq("approved", false),
      db.from("products").select("id", { count: "exact", head: true }).eq("status", "active").eq("stock", 0).neq("kind", "single"),
      // Sell & Trade: new or in review, or cards received and waiting for your check (shop46.sql; 0 rows before it ran)
      db.from("trade_requests").select("id", { count: "exact", head: true }).in("status", ["submitted", "reviewing", "received"]),
    ]).then(([a, b, d, e, f, g]) => setC({ pack: n(a), messages: n(b), tickets: n(d), reviews: n(e), soldOut: n(f), trades: n(g) }));
  }, []);

  const tiles: { n: number | null; title: string; text: string; to: string; icon: typeof LuWrench; urgent?: boolean }[] = [
    { n: c.pack, title: "Orders to pack", text: "Paid and waiting for you", to: "/admin?tab=packing", icon: LuClipboardCheck, urgent: true },
    { n: attention, title: "Cards to fix", text: "Wrong or missing card, picture or data", to: "/admin?tab=fixer", icon: LuWrench, urgent: true },
    { n: c.trades, title: "Trade requests to check", text: "New lists or cards received", to: "/admin?tab=trades", icon: LuHandCoins, urgent: true },
    { n: c.tickets, title: "Open support tickets", text: "Customers waiting for an answer", to: "/admin?tab=tickets", icon: LuLifeBuoy, urgent: true },
    { n: c.messages, title: "Unread contact messages", text: "From the contact form", to: "/admin?tab=messages", icon: LuMail },
    { n: c.reviews, title: "Reviews to approve", text: "Shown on the site after you approve", to: "/admin?tab=reviews", icon: LuStar },
    { n: c.soldOut, title: "Sold-out sealed products", text: "Still visible, but can't be bought", to: "/admin?tab=products", icon: LuPackageX },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-extrabold tracking-tight">Today</h1>
        <p className="text-[14px] text-muted">What needs doing – click a box to go there.</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {tiles.map(({ n, title, text, to, icon: Icon, urgent }) => {
          const hot = urgent && !!n;
          return (
            <li key={title}>
              <button onClick={() => navigate(to)} className={cn("group flex w-full items-center gap-4 rounded-tile border bg-surface p-4 text-left shadow-tile transition hover:border-brand/50", hot ? "border-sale/40" : "border-line")}>
                <span className={cn("grid size-12 shrink-0 place-items-center rounded-[12px]", hot ? "bg-sale/10 text-sale" : "bg-tint text-tint-ink")}><Icon aria-hidden="true" className="size-6" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[26px] font-extrabold leading-none">{n == null ? "–" : n}</span>
                  <span className="mt-1 block text-[14px] font-bold">{title}</span>
                  <span className="block text-[12.5px] text-muted">{text}</span>
                </span>
                <LuArrowRight aria-hidden="true" className="size-4 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />
              </button>
            </li>
          );
        })}
      </ul>
      <button onClick={() => navigate("/admin?tab=import")} className="flex w-full items-center gap-4 rounded-tile border border-dashed border-brand/40 bg-brand/5 p-4 text-left transition hover:bg-brand/10">
        <LuFileSpreadsheet aria-hidden="true" className="size-6 shrink-0 text-link" />
        <span className="flex-1"><b className="block text-[15px]">Import your Excel</b><span className="text-[13px] text-muted">Update stock, prices and new cards from INVENTORY or the Bulk Master</span></span>
        <LuArrowRight aria-hidden="true" className="size-4 text-link" />
      </button>
      <UsageMeter />
    </div>
  );
}
