// Admin → Launch countdown (owner, 29 Dec 2026; shop41.sql). While it is on and the date is in the future,
// visitors see only the countdown page; at the date the shop opens by itself. Admins always see the shop.
import { useEffect, useState } from "react";
import { LuLoaderCircle, LuEye, LuTimer } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { StateNotice } from "../../../components/ui/StateNotice";
import { cn } from "../../../lib/cn";

type S = { launch_mode: boolean; launch_at: string | null; launch_title: string | null; launch_text: string | null };
const input = "h-10 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px]";
// <input type="datetime-local"> works in the computer's own time zone
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function LaunchAdmin() {
  const [s, setS] = useState<S | null>(null);
  const [form, setForm] = useState({ mode: false, at: "", title: "", text: "" });
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase?.from("shop_settings").select("launch_mode,launch_at,launch_title,launch_text").eq("id", 1).single().then(({ data, error }) => {
      if (error) return setErr(/launch_/.test(error.message) ? "Run supabase/shop41.sql first (Supabase → SQL editor)." : error.message);
      const v = data as S;
      setS(v);
      setForm({ mode: v.launch_mode, at: toLocal(v.launch_at), title: v.launch_title ?? "", text: v.launch_text ?? "" });
    });
  }, []);

  const save = async (patch?: Partial<typeof form>) => {
    const f = { ...form, ...patch };
    if (f.mode && f.at && new Date(f.at).getTime() < Date.now()) return setMsg("This date is in the past – the shop would open right away. Choose a later date or leave it empty.");
    setBusy(true); setMsg("");
    const row = { launch_mode: f.mode, launch_at: f.at ? new Date(f.at).toISOString() : null, launch_title: f.title.trim() || null, launch_text: f.text.trim() || null };
    const { error } = await supabase!.from("shop_settings").update(row).eq("id", 1);
    setBusy(false);
    if (error) return setMsg(error.message);
    setForm(f); setS(row);
    setMsg("Saved. Visitors get the change when they open or reload the website.");
  };

  if (err) return <StateNotice kind="error" title="Launch countdown" text={err} />;
  if (!s) return <div className="h-40 animate-pulse rounded-tile bg-sunken" />;
  const closed = s.launch_mode && (!s.launch_at || Date.parse(s.launch_at) > Date.now());
  const when = s.launch_at ? new Date(s.launch_at).toLocaleString("de-LU", { dateStyle: "full", timeStyle: "short" }) : null;

  return (
    <div className="max-w-2xl space-y-4">
      <p className={cn("flex items-center gap-2 rounded-[10px] border px-4 py-3 text-[14px] font-semibold",
        closed ? "border-low/40 bg-low/10 text-ink" : "border-ok/40 bg-ok/10 text-ink")} aria-live="polite">
        <LuTimer className="size-5 shrink-0" />
        {closed ? (when ? `Countdown is ON – visitors see the countdown until ${when}. Then the shop opens by itself.` : "Countdown is ON without a date – visitors see \"Opening soon\" until you switch it off.")
          : "The shop is open – visitors see the normal website."}
      </p>

      <div className="space-y-4 rounded-[10px] border border-line bg-surface p-4">
        <label className="flex items-center gap-3 text-[14px] font-semibold">
          <input type="checkbox" className="size-5 accent-[var(--color-brand)]" checked={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.checked })} />
          Show the countdown page to visitors
        </label>
        <label className="block text-[13px]">
          <span className="mb-1 block font-semibold">Opening date and time</span>
          <input type="datetime-local" value={form.at} onChange={(e) => setForm({ ...form, at: e.target.value })} className={cn(input, "max-w-xs")} />
          <span className="mt-1 block text-muted">In your computer's time (Luxembourg). Empty = no timer, only "Opening soon".</span>
        </label>
        <label className="block text-[13px]">
          <span className="mb-1 block font-semibold">Headline (optional)</span>
          <input maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Something is heating up." className={input} />
        </label>
        <label className="block text-[13px]">
          <span className="mb-1 block font-semibold">Text (optional)</span>
          <textarea maxLength={400} rows={3} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} className={cn(input, "h-auto py-2")}
            placeholder="Our shop opens soon – singles, sealed products and graded cards …" />
          <span className="mt-1 block text-muted">Empty = the built-in text in German, French or English (the visitor's language). A text you write here is shown in all languages.</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => void save()} className={button({ size: "sm" })}>
            {busy && <LuLoaderCircle className="size-4 animate-spin" />}Save</button>
          {s.launch_mode && <button disabled={busy} onClick={() => void save({ mode: false })} className={button({ variant: "outline", size: "sm" })}>Open the shop now</button>}
          <a href="#/launch" target="_blank" rel="noopener" className={button({ variant: "outline", size: "sm" })}><LuEye className="size-4" />Preview</a>
        </div>
        {msg && <p role="status" className="text-[13px] text-muted">{msg}</p>}
      </div>
      <p className="text-[12.5px] text-muted">While the countdown is on, the checkout is also refused on the server (only admins can pay, to test).
        Note: the countdown page hides the shop, but product information is still public data – anyone technical could read it. Don't put secrets in product texts.</p>
    </div>
  );
}
