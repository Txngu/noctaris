import { useEffect, useState } from "react";
import { LuLoaderCircle, LuBold, LuHeading, LuList, LuListOrdered, LuLink, LuImage, LuTriangleAlert, LuPlus, LuTrash2, LuExternalLink } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { cn } from "../../../lib/cn";
import { button } from "../../../components/ui/Button";
import { RichText } from "../../../components/ui/RichText";
import { parsePrice } from "../../../shared/tradeMath.mjs";
import { CONDITIONS } from "../../../data/types";
import { fetchTradeSettings, adminSaveSettings, TRADE_GAMES, type TradeSettings as S } from "../../../data/trade";

/**
 * Admin → Sell & Trade settings (owner spec §3–6, §20). Everything is saved in Supabase and shows on the
 * website at once – no new upload needed. Texts use a safe format (no HTML) with a live preview.
 */
const GAME_NAME: Record<string, string> = { pokemon: "Pokémon", onepiece: "One Piece", yugioh: "Yu-Gi-Oh!", magic: "Magic", riftbound: "Riftbound" };

function Editor({ label, value, onChange, rows = 8, max }: { label: string; value: string; onChange: (v: string) => void; rows?: number; max: number }) {
  const [id] = useState(() => `ed-${Math.random().toString(36).slice(2)}`);
  const wrap = (before: string, after = "", line = false) => {
    const el = document.getElementById(id) as HTMLTextAreaElement | null;
    if (!el) return;
    const a = el.selectionStart, b = el.selectionEnd;
    const sel = value.slice(a, b) || (line ? "" : "text");
    const pre = line && a > 0 && value[a - 1] !== "\n" ? "\n" : "";
    const next = value.slice(0, a) + pre + before + sel + after + value.slice(b);
    onChange(next.slice(0, max));
    window.setTimeout(() => { el.focus(); const p = a + pre.length + before.length; el.setSelectionRange(p, p + sel.length); }, 0);
  };
  const link = (img: boolean) => {
    const url = window.prompt(img ? "Picture address (must start with https://)" : "Link address (https://… or a page like /singles)");
    if (!url) return;
    if (!/^https:\/\//i.test(url.trim()) && (img || !/^\/[^/]/.test(url.trim()))) return window.alert(img ? "Pictures need an https:// address." : "Only https:// links or pages of this site (starting with /).");
    wrap(img ? "![" : "[", `](${url.trim()})`);
  };
  const tools: [typeof LuBold, string, () => void][] = [
    [LuHeading, "Heading", () => wrap("## ", "", true)], [LuBold, "Bold", () => wrap("**", "**")],
    [LuList, "Bullet list", () => wrap("- ", "", true)], [LuListOrdered, "Numbered list", () => wrap("1. ", "", true)],
    [LuTriangleAlert, "Important note", () => wrap("> ", "", true)], [LuLink, "Link", () => link(false)], [LuImage, "Picture", () => link(true)],
  ];
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div>
        <label htmlFor={id} className="mb-1 block text-[13px] font-bold">{label}</label>
        <div className="flex flex-wrap gap-1 rounded-t-[8px] border border-b-0 border-line bg-sunken p-1" role="toolbar" aria-label={`${label} formatting`}>
          {tools.map(([Icon, name, fn]) => <button key={name} type="button" onClick={fn} title={name} aria-label={name} className="grid size-8 place-items-center rounded-[6px] text-muted hover:bg-surface hover:text-ink"><Icon className="size-4" /></button>)}
        </div>
        <textarea id={id} value={value} rows={rows} onChange={(e) => onChange(e.target.value.slice(0, max))} className="w-full rounded-b-[8px] border border-line bg-surface p-2.5 font-mono text-[13px] leading-relaxed" />
        <p className="text-[11.5px] text-muted">{value.length} / {max} · ## heading · **bold** · - bullet · 1. numbered · &gt; important · [text](https://…)</p>
      </div>
      <div>
        <p className="mb-1 text-[13px] font-bold">Preview (how customers see it)</p>
        <div className="min-h-[120px] rounded-[8px] border border-dashed border-line bg-sunken/30 p-3">{value.trim() ? <RichText text={value} /> : <p className="text-[13px] text-faint">Empty – nothing is shown.</p>}</div>
      </div>
    </div>
  );
}

const money = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2));

export function TradeSettings() {
  const [s, setS] = useState<S | null>(null);
  const [orig, setOrig] = useState<string>("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [lim, setLim] = useState({ min_card: "", min_total: "", max_total: "", max_items: "", valid: "" });
  const [origLim, setOrigLim] = useState("");
  useEffect(() => {
    if (!supabase) return;
    void fetchTradeSettings(supabase).then((x) => {
      if (!x) return setErr("Run supabase/shop46.sql first.");
      setS(x); setOrig(JSON.stringify(x));
      const l = { min_card: money(x.min_card_cents), min_total: money(x.min_total_cents), max_total: money(x.max_total_cents), max_items: x.max_items?.toString() ?? "", valid: x.offer_valid_days?.toString() ?? "" };
      setLim(l); setOrigLim(JSON.stringify(l));
    }).catch((e) => setErr(String(e)));
  }, []);
  if (err) return <p role="alert" className="text-sale">{err}</p>;
  if (!s) return <p className="flex items-center gap-2 text-[14px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Loading…</p>;
  const set = (p: Partial<S>) => setS({ ...s, ...p });
  const pctIn = (v: number | null, on: (n: number | null) => void, label: string) => (
    <label className="block text-[13px] font-semibold">{label}
      <span className="mt-1 flex items-center gap-1.5"><input defaultValue={v ?? ""} inputMode="decimal" placeholder="not set" onChange={(e) => { const t = e.target.value.replace(",", ".").trim(); on(t === "" ? null : Number(t)); }}
        className="h-10 w-24 rounded-[8px] border border-line bg-surface px-2 text-right text-[15px] tabular-nums" /> %</span></label>
  );
  const pctBad = (p: number | null) => p != null && (!Number.isFinite(p) || p <= 0 || p > 100);
  const save = async () => {
    const cents = (x: string) => (x.trim() === "" ? null : parsePrice(x));
    const ints = (x: string) => (x.trim() === "" ? null : Number(x));
    const limits = { min_card_cents: cents(lim.min_card), min_total_cents: cents(lim.min_total), max_total_cents: cents(lim.max_total), max_items: ints(lim.max_items), offer_valid_days: ints(lim.valid) };
    if (pctBad(s.cash_pct) || pctBad(s.credit_pct)) return setMsg({ ok: false, text: "Percent must be above 0 and at most 100." });
    if ((lim.min_card && limits.min_card_cents == null) || (lim.min_total && limits.min_total_cents == null) || (lim.max_total && limits.max_total_cents == null)) return setMsg({ ok: false, text: "Check the money limits." });
    setBusy(true); setMsg(null);
    try {
      const { updated_at: _u, ...rest } = s;
      void _u;
      await adminSaveSettings(supabase!, { ...rest, ...limits, faq: s.faq.filter((f) => f.q.trim()) });
      const fresh = await fetchTradeSettings(supabase!);
      if (fresh) { setS(fresh); setOrig(JSON.stringify(fresh)); setOrigLim(JSON.stringify(lim)); }
      setMsg({ ok: true, text: "Saved – the website shows it now." });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); } finally { setBusy(false); }
  };
  const changed = JSON.stringify(s) !== orig || JSON.stringify(lim) !== origLim;
  const card = "rounded-tile border border-line bg-surface p-4 space-y-3";
  const sw = (on: boolean, fn: (v: boolean) => void, title: string, text: string) => (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => fn(e.target.checked)} className="mt-1 size-4 accent-[var(--color-brand)]" />
      <span><b className="block text-[14px]">{title}</b><span className="text-[12.5px] text-muted">{text}</span></span>
    </label>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight">Sell &amp; Trade settings</h1>
          <p className="text-[14px] text-muted">Changes show on the website right after saving. Old requests keep the percent they were sent with.</p>
        </div>
        <a href="#/sell-trade" target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-link hover:underline">Open the page <LuExternalLink className="size-4" /></a>
      </div>

      <section className={card}>
        <h2 className="text-[16px] font-extrabold">On / off</h2>
        {sw(s.enabled, (v) => set({ enabled: v }), "Sell & Trade is on", "Off = the page only shows your message. Old requests stay and you can still review them.")}
        {sw(s.paused, (v) => set({ paused: v }), "Pause new requests", "Customers can still prepare lists and see estimates, but can't send.")}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded-[10px] bg-sunken/60 p-3">
            {sw(s.credit_enabled, (v) => set({ credit_enabled: v }), "Store credit", "Credit is locked until you have checked the cards.")}
            {pctIn(s.credit_pct, (n) => set({ credit_pct: n }), "Credit percent")}
          </div>
          <div className="space-y-2 rounded-[10px] bg-sunken/60 p-3">
            {sw(s.cash_enabled, (v) => set({ cash_enabled: v }), "Cash", "Off for now (your decision). The website never sends money – you only record cash paid in person.")}
            {pctIn(s.cash_pct, (n) => set({ cash_pct: n }), "Cash percent")}
          </div>
        </div>
        <label className="block text-[13px] font-bold">Message when it is off or paused
          <textarea value={s.unavailable_msg} onChange={(e) => set({ unavailable_msg: e.target.value.slice(0, 1000) })} rows={2} className="mt-1 w-full rounded-[8px] border border-line bg-surface p-2 text-[14px] font-normal" /></label>
      </section>

      <section className={card}>
        <h2 className="text-[16px] font-extrabold">Accepted</h2>
        <fieldset><legend className="mb-1 text-[13px] font-bold">Games</legend>
          <div className="flex flex-wrap gap-3">{TRADE_GAMES.map((g) => (
            <label key={g} className="flex items-center gap-1.5 text-[14px]"><input type="checkbox" checked={s.games.includes(g)} onChange={(e) => set({ games: e.target.checked ? [...s.games, g] : s.games.filter((x) => x !== g) })} className="size-4 accent-[var(--color-brand)]" />{GAME_NAME[g]}</label>
          ))}</div></fieldset>
        <fieldset><legend className="mb-1 text-[13px] font-bold">Conditions</legend>
          <div className="flex flex-wrap gap-3">{CONDITIONS.map((c) => (
            <label key={c} className="flex items-center gap-1.5 text-[14px]"><input type="checkbox" checked={s.conditions.includes(c)} onChange={(e) => set({ conditions: e.target.checked ? CONDITIONS.filter((x) => x === c || s.conditions.includes(x)) : s.conditions.filter((x) => x !== c) })} className="size-4 accent-[var(--color-brand)]" />{c}</label>
          ))}</div></fieldset>
        <div>
          <p className="text-[13px] font-bold">Optional limits <span className="font-normal text-muted">– empty = no limit. Nothing is limited unless you fill it in.</span></p>
          <div className="mt-1 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {([["min_card", "Min. price per card (€)"], ["min_total", "Min. total (€)"], ["max_total", "Max. total (€)"], ["max_items", "Max. cards per request"], ["valid", "Offer valid (days)"]] as const).map(([k, l]) => (
              <label key={k} className="block text-[12px]">{l}<input value={lim[k]} onChange={(e) => setLim({ ...lim, [k]: e.target.value })} inputMode="decimal" className="mt-0.5 h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[14px]" /></label>
            ))}
          </div>
        </div>
      </section>

      <section className={card}>
        <h2 className="text-[16px] font-extrabold">Texts on the page</h2>
        <Editor label="Introduction (top of the page)" value={s.intro_md} onChange={(v) => set({ intro_md: v })} rows={4} max={8000} />
        <label className="block text-[13px] font-bold">Title of the price instructions
          <input value={s.instructions_title} onChange={(e) => set({ instructions_title: e.target.value.slice(0, 200) })} className="mt-1 h-10 w-full rounded-[8px] border border-line bg-surface px-2 text-[14px] font-normal" /></label>
        <Editor label="How to find the price (steps, warnings, links, examples, pictures)" value={s.instructions_md} onChange={(v) => set({ instructions_md: v })} rows={14} max={30000} />
        <Editor label="Shown before sending and after it was sent" value={s.confirm_md} onChange={(v) => set({ confirm_md: v })} rows={4} max={4000} />
        <Editor label="How to contact you (bottom of the page)" value={s.contact_md} onChange={(v) => set({ contact_md: v })} rows={3} max={4000} />
      </section>

      <section className={card}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[16px] font-extrabold">Questions &amp; answers</h2>
          <button type="button" onClick={() => set({ faq: [...s.faq, { q: "", a: "" }] })} className={button({ size: "sm", variant: "outline" })}><LuPlus className="size-4" /> Add question</button>
        </div>
        {s.faq.length === 0 && <p className="text-[13px] text-muted">No questions – the section is hidden.</p>}
        {s.faq.map((f, i) => (
          <div key={i} className="space-y-1.5 rounded-[10px] border border-line p-3">
            <div className="flex gap-2">
              <input value={f.q} onChange={(e) => set({ faq: s.faq.map((x, j) => (j === i ? { ...x, q: e.target.value.slice(0, 300) } : x)) })} placeholder="Question" aria-label={`Question ${i + 1}`} className="h-9 flex-1 rounded-[8px] border border-line bg-surface px-2 text-[14px] font-semibold" />
              <button type="button" onClick={() => set({ faq: s.faq.filter((_, j) => j !== i) })} aria-label={`Remove question ${i + 1}`} className="grid size-9 place-items-center rounded-full text-muted hover:bg-sale/10 hover:text-sale"><LuTrash2 className="size-4" /></button>
            </div>
            <Editor label={`Answer ${i + 1}`} value={f.a} onChange={(v) => set({ faq: s.faq.map((x, j) => (j === i ? { ...x, a: v } : x)) })} rows={3} max={4000} />
          </div>
        ))}
      </section>

      <div className="sticky bottom-0 z-30 -mx-1 rounded-t-tile border border-line bg-surface px-4 py-3 shadow-tile">
        <div className="flex items-center justify-end gap-3">
          {msg && <span role={msg.ok ? "status" : "alert"} className={cn("text-[13.5px] font-semibold", msg.ok ? "text-ok" : "text-sale")}>{msg.text}</span>}
          <button type="button" disabled={busy || !changed} onClick={() => void save()} className={button()}>{busy && <LuLoaderCircle className="size-4 animate-spin" />} Save settings</button>
        </div>
      </div>
    </div>
  );
}
