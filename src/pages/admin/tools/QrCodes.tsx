import { useEffect, useMemo, useState } from "react";
import { LuQrCode, LuSave, LuCopy, LuArchive, LuTrash2, LuDownload, LuExternalLink, LuPrinter, LuPlus, LuArrowUp, LuArrowDown, LuTriangleAlert, LuCircleCheck, LuLoaderCircle, LuPencil, LuFileText } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { cn } from "../../../lib/cn";
import { button } from "../../../components/ui/Button";
import { qrSvg, qrSvgPath } from "../../../shared/qr.mjs";
import { TEMPLATES, DEFAULT_STYLE, QUIET, labelSvg, type LabelStyle } from "../../../lib/labels";
import { layoutFor, qrOf, printHtml, pdfPages, groupBySize, expand, pageCount, type JobLine, type Mode } from "../../../lib/labelJobs";
import { makePdf } from "../../../lib/pdf";
import {
  fetchQrCodes, saveQrCode, deleteQrCode, fetchCategories, addCategory, renameCategory, deleteCategory, fetchQueue, addToQueue, updateQueue,
  removeFromQueue, confirmPrinted, qrUrlProblem, pageUrl, siteBase, searchProducts, DESTINATIONS, type QrCode, type QrCategory, type QueueRow,
} from "../../../data/qr";

/**
 * Admin → Website QR codes (owner spec §25–39, 2 Jan 2027).
 * One code is made at a time (no bulk creation). Saved codes can be printed together with copies, on the DYMO
 * LabelWriter 400 Turbo (one size per print job) or on A4, and exported as one PDF. Website codes never touch stock.
 */
type Draft = Omit<QrCode, "id" | "created_at" | "updated_at" | "archived"> & { id?: string; archived?: boolean };
const blank = (): Draft => ({
  name: "", url: pageUrl("/"), destination: "home", title: "", description: "", custom_text: "", category_id: null, ecc: "M", branding: true,
  label: { template: "large", w_mm: 89, h_mm: 28 },
});
const inp = "h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[14px]";
const lab = "block text-[12.5px] font-semibold";

function download(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const fileName = (s: string) => (s.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "qr-code").slice(0, 60);
async function pngOf(svg: string, px: number): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error("png")); img.src = url; });
  const c = document.createElement("canvas");
  c.width = px; c.height = px;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, px, px);
  URL.revokeObjectURL(url);
  return await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), "image/png"));
}

/** Print HTML in a hidden frame – one print dialog for the whole job. */
function printFrame(html: string, onAfter: () => void) {
  const f = document.createElement("iframe");
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  f.srcdoc = html;
  f.onload = () => {
    const w = f.contentWindow!;
    const done = () => { window.setTimeout(() => f.remove(), 500); onAfter(); };
    w.addEventListener("afterprint", done, { once: true });
    w.focus();
    w.print();
  };
  document.body.appendChild(f);
}

export function QrCodes() {
  const [tab, setTab] = useState<"create" | "library" | "queue">("create");
  const [codes, setCodes] = useState<QrCode[] | null>(null);
  const [cats, setCats] = useState<QrCategory[]>([]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState<Draft>(blank);
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!supabase) return;
    void Promise.all([fetchQrCodes(supabase), fetchCategories(supabase), fetchQueue(supabase)]).then(([c, k, q]) => {
      if (c == null) { setMissing(true); return; }
      setCodes(c); setCats(k); setQueue(q);
    });
  }, [v]);
  const reload = () => setV((x) => x + 1);
  if (missing) return <p role="alert" className="text-sale">Run supabase/shop47.sql first.</p>;
  const queued = queue.reduce((s, r) => s + r.copies, 0);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuQrCode className="size-6" /> Website QR codes</h1>
        <p className="text-[14px] text-muted">Make one code at a time, save it, then print saved codes together. Codes use <b>{siteBase()}</b>.</p>
      </div>
      <div role="tablist" className="flex flex-wrap gap-1 rounded-[10px] bg-sunken p-1">
        {([["create", draft.id ? "Edit code" : "New code"], ["library", `Saved codes${codes ? ` (${codes.filter((c) => !c.archived).length})` : ""}`], ["queue", `Print queue${queued ? ` (${queued} labels)` : ""}`]] as const).map(([k, l]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("rounded-[8px] px-4 py-1.5 text-[14px] font-semibold", tab === k ? "bg-surface text-ink shadow-tile" : "text-muted hover:text-ink")}>{l}</button>
        ))}
      </div>
      {tab === "create" && <Editor draft={draft} setDraft={setDraft} cats={cats} onCats={setCats} onSaved={(c) => { setDraft({ ...c }); reload(); }} onQueued={reload} />}
      {tab === "library" && codes && <Library codes={codes} cats={cats} onEdit={(c) => { setDraft({ ...c }); setTab("create"); }} onChanged={reload} onCats={setCats} />}
      {tab === "queue" && codes && <Queue codes={codes} queue={queue} onChanged={reload} />}
    </div>
  );
}

function Preview({ d, style = DEFAULT_STYLE, scale = 4 }: { d: Draft; style?: LabelStyle; scale?: number }) {
  const r = useMemo(() => {
    if (qrUrlProblem(d.url)) return null;
    try {
      const q = qrOf(d);
      const L = layoutFor({ ...d, id: d.id ?? "new" }, style, true);
      return { q, L, svg: labelSvg(L, qrSvgPath(q, QUIET), q.size) };
    } catch { return null; }
  }, [d, style]);
  if (!r) return <div className="grid h-32 place-items-center rounded-[10px] border border-dashed border-line text-[13px] text-muted">Enter a valid https:// address to see the code.</div>;
  const maxW = 640;
  const w = Math.min(maxW, d.label.w_mm * scale);
  return (
    <div>
      <div className="overflow-auto rounded-[10px] bg-sunken p-4">
        <div className="mx-auto shadow-[0_2px_10px_rgb(0_0_0/0.15)]" style={{ width: w, aspectRatio: `${d.label.w_mm} / ${d.label.h_mm}` }}
          dangerouslySetInnerHTML={{ __html: r.svg.replace(/width="[^"]+mm" height="[^"]+mm"/, 'width="100%" height="100%"') }} />
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[12.5px] text-muted sm:grid-cols-4">
        <div>Label <b className="text-ink">{d.label.w_mm} × {d.label.h_mm} mm</b></div>
        <div>Code <b className="text-ink">{r.L.qr.side.toFixed(1)} mm</b> (with white border)</div>
        <div>QR version <b className="text-ink">{r.q.version}</b> · {r.q.size} × {r.q.size}</div>
        <div>Square size <b className="text-ink">{r.L.qr.mod.toFixed(2)} mm</b></div>
      </dl>
      {r.L.scan !== "ok" && (
        <p className={cn("mt-2 flex gap-2 rounded-[8px] px-3 py-2 text-[13px]", r.L.scan === "too_small" ? "bg-sale/10 text-sale" : "bg-low/10 text-ink")}>
          <LuTriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {r.L.scan === "too_small" ? "Too small to scan reliably: use the large label, a shorter address or a lower error correction." : "Small: print one and test it with a phone before printing many."}
        </p>
      )}
    </div>
  );
  // (the SVG comes from our own encoder and label layout – no outside text is put in it unescaped)
}

function Editor({ draft: d, setDraft, cats, onCats, onSaved, onQueued }: { draft: Draft; setDraft: (d: Draft) => void; cats: QrCategory[]; onCats: (c: QrCategory[]) => void; onSaved: (c: QrCode) => void; onQueued: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [prodQ, setProdQ] = useState("");
  const [prods, setProds] = useState<Awaited<ReturnType<typeof searchProducts>>>([]);
  const [copies, setCopies] = useState(1);
  const set = (p: Partial<Draft>) => setDraft({ ...d, ...p });
  const dest = DESTINATIONS.find((x) => x.key === d.destination) ?? DESTINATIONS[DESTINATIONS.length - 1];
  const problem = qrUrlProblem(d.url);
  useEffect(() => {
    if (d.destination !== "product" || !supabase || prodQ.trim().length < 2) { setProds([]); return; }
    const h = window.setTimeout(() => void searchProducts(supabase!, prodQ).then(setProds), 250);
    return () => window.clearTimeout(h);
  }, [prodQ, d.destination]);
  const save = async (asNew = false) => {
    if (!d.name.trim()) return setMsg({ ok: false, text: "Give the code a name." });
    if (problem) return setMsg({ ok: false, text: problem });
    setBusy(true); setMsg(null);
    try {
      const saved = await saveQrCode(supabase!, { ...d, id: asNew ? undefined : d.id, name: asNew && d.id ? `${d.name} (copy)` : d.name.trim(), url: d.url.trim() });
      setMsg({ ok: true, text: asNew ? "Saved as a new code." : "Saved." });
      onSaved(saved);
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); } finally { setBusy(false); }
  };
  const entry = { ...d, id: d.id ?? "new" };
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section className="space-y-3 rounded-tile border border-line bg-surface p-4">
        {d.id && <p className="flex items-center justify-between text-[13px]"><span>Editing a saved code.</span><button type="button" onClick={() => setDraft(blank())} className="font-semibold text-link hover:underline">Start a new code</button></p>}
        <label className={lab}>Name (only for you)<input value={d.name} onChange={(e) => set({ name: e.target.value.slice(0, 100) })} placeholder="e.g. Sell & Trade – convention stand" className={inp} /></label>
        <label className={lab}>Where does it go?
          <select value={d.destination} onChange={(e) => { const k = e.target.value; const x = DESTINATIONS.find((y) => y.key === k)!; set({ destination: k, url: x.path ? pageUrl(x.path) : k === "social" ? "https://www.instagram.com/" : k === "product" ? "" : d.url, title: d.title || (x.path ? x.label : "") }); }} className={inp}>
            {DESTINATIONS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select></label>
        {d.destination === "product" && (
          <div className="relative">
            <label className={lab}>Find the product<input value={prodQ} onChange={(e) => setProdQ(e.target.value)} placeholder="Name or SKU" className={inp} /></label>
            {prods.length > 0 && (
              <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-[8px] border border-line bg-surface p-1 shadow-tile">
                {prods.map((p) => (
                  <li key={p.slug}><button type="button" onClick={() => { set({ url: pageUrl(`/product/${p.slug}`), title: d.title || (p.name_en || p.name_de) }); setProds([]); setProdQ(p.name_en || p.name_de); }}
                    className="w-full rounded-[6px] px-2 py-1.5 text-left text-[13px] hover:bg-sunken"><b>{p.name_en || p.name_de}</b> <span className="text-muted">{[p.set_name, p.card_number].filter(Boolean).join(" · ")}</span></button></li>
                ))}
              </ul>
            )}
          </div>
        )}
        <label className={lab}>Address in the code
          <input value={d.url} readOnly={!!dest.path} onChange={(e) => set({ url: e.target.value, destination: dest.path ? "custom" : d.destination })} className={cn(inp, "font-mono text-[13px]", dest.path && "bg-sunken")} aria-invalid={!!problem} />
          {problem ? <span className="mt-0.5 block text-[12px] font-normal text-sale">{problem}</span> : <span className="mt-0.5 block text-[12px] font-normal text-muted">{d.url.length} characters – shorter addresses make bigger squares.</span>}
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={lab}>Title on the label<input value={d.title} onChange={(e) => set({ title: e.target.value.slice(0, 80) })} className={inp} /></label>
          <label className={lab}>Category
            <select value={d.category_id ?? ""} onChange={async (e) => {
              if (e.target.value === "__new") { const n = window.prompt("Name of the new category"); if (n?.trim()) { try { const c = await addCategory(supabase!, n); onCats([...cats, c].sort((a, b) => a.name.localeCompare(b.name))); set({ category_id: c.id }); } catch (x) { window.alert(x instanceof Error ? x.message : String(x)); } } return; }
              set({ category_id: e.target.value || null });
            }} className={inp}>
              <option value="">No category</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="__new">+ New category…</option>
            </select></label>
          <label className={lab}>Description (optional)<input value={d.description} onChange={(e) => set({ description: e.target.value.slice(0, 200) })} placeholder="e.g. Scan to see our offer" className={inp} /></label>
          <label className={lab}>Extra text (optional)<input value={d.custom_text} onChange={(e) => set({ custom_text: e.target.value.slice(0, 120) })} className={inp} /></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={lab}>Label
            <select value={d.label.template} onChange={(e) => { const k = e.target.value as Draft["label"]["template"]; set({ label: k === "custom" ? { ...d.label, template: "custom" } : { template: k, ...TEMPLATES[k] } }); }} className={inp}>
              <option value="large">{TEMPLATES.large.name}</option><option value="small">{TEMPLATES.small.name}</option><option value="custom">Custom size</option>
            </select></label>
          {d.label.template === "custom" && (
            <div className="flex gap-2 sm:col-span-2">
              <label className={lab}>Width mm<input type="number" min={10} max={200} value={d.label.w_mm} onChange={(e) => set({ label: { ...d.label, w_mm: Math.max(10, Math.min(200, Number(e.target.value) || 10)) } })} className={inp} /></label>
              <label className={lab}>Height mm<input type="number" min={10} max={280} value={d.label.h_mm} onChange={(e) => set({ label: { ...d.label, h_mm: Math.max(10, Math.min(280, Number(e.target.value) || 10)) } })} className={inp} /></label>
            </div>
          )}
          <label className={lab}>Error correction
            <select value={d.ecc} onChange={(e) => set({ ecc: e.target.value as Draft["ecc"] })} className={inp}>
              <option value="L">Low – smallest code (7 %)</option><option value="M">Medium – recommended (15 %)</option><option value="Q">High (25 %)</option><option value="H">Highest – for scratches (30 %)</option>
            </select></label>
        </div>
        <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" checked={d.branding} onChange={(e) => set({ branding: e.target.checked })} className="size-4 accent-[var(--color-brand)]" /> Show “NOCTARIS” on the label</label>
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <button type="button" disabled={busy} onClick={() => void save()} className={button({ size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuSave className="size-4" />} {d.id ? "Save changes" : "Save"}</button>
          {d.id && <button type="button" disabled={busy} onClick={() => void save(true)} className={button({ size: "sm", variant: "outline" })}><LuCopy className="size-4" /> Save as new</button>}
          <a href={problem ? undefined : d.url} target="_blank" rel="noopener noreferrer" aria-disabled={!!problem} className={cn(button({ size: "sm", variant: "outline" }), problem && "pointer-events-none opacity-50")}><LuExternalLink className="size-4" /> Test the address</a>
        </div>
        {msg && <p role={msg.ok ? "status" : "alert"} className={cn("text-[13.5px] font-semibold", msg.ok ? "text-ok" : "text-sale")}>{msg.text}</p>}
      </section>
      <section className="space-y-3">
        <Preview d={d} />
        {!problem && (
          <div className="flex flex-wrap items-end gap-2 rounded-tile border border-line bg-surface p-3">
            <button type="button" onClick={() => download(`${fileName(d.name || d.title)}.svg`, new Blob([qrSvg(qrOf(d))], { type: "image/svg+xml" }))} className={button({ size: "sm", variant: "outline" })}><LuDownload className="size-4" /> SVG</button>
            <button type="button" onClick={async () => download(`${fileName(d.name || d.title)}.png`, await pngOf(qrSvg(qrOf(d)), 1200))} className={button({ size: "sm", variant: "outline" })}><LuDownload className="size-4" /> PNG</button>
            <label className="ml-auto text-[12.5px] font-semibold">Copies<input type="number" min={1} max={500} value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} className="ml-1 h-9 w-16 rounded-[8px] border border-line bg-surface px-2 text-[14px]" /></label>
            <button type="button" onClick={() => printFrame(printHtml([{ entry, copies }], "thermal", DEFAULT_STYLE), () => undefined)} className={button({ size: "sm", variant: "outline" })}><LuPrinter className="size-4" /> Print now</button>
            <button type="button" disabled={!d.id} title={d.id ? "" : "Save the code first"} onClick={async () => { await addToQueue(supabase!, [{ qr_id: d.id!, copies }]); setMsg({ ok: true, text: `Added ${copies} to the print queue.` }); onQueued(); }} className={button({ size: "sm" })}><LuPlus className="size-4" /> Add to print queue</button>
          </div>
        )}
        <p className="text-[12px] text-muted">DYMO: in the print dialog pick the DYMO LabelWriter, the matching paper (e.g. 30252 Address 28 × 89 mm), scale 100 % / “Actual size” and no margins.</p>
      </section>
    </div>
  );
}

function MiniQr({ c }: { c: QrCode }) {
  const svg = useMemo(() => { try { return qrSvg(qrOf(c)); } catch { return ""; } }, [c]);
  return <span className="block size-12 shrink-0 rounded-[4px] border border-line bg-white" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function Library({ codes, cats, onEdit, onChanged, onCats }: { codes: QrCode[]; cats: QrCategory[]; onEdit: (c: QrCode) => void; onChanged: () => void; onCats: (c: QrCategory[]) => void }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [arch, setArch] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [copies, setCopies] = useState(1);
  const [msg, setMsg] = useState("");
  const list = codes.filter((c) => c.archived === arch && (!cat || c.category_id === cat) && (!q.trim() || `${c.name} ${c.title} ${c.url}`.toLowerCase().includes(q.trim().toLowerCase())));
  const act = async (fn: () => Promise<unknown>, ok: string) => { setMsg(""); try { await fn(); setMsg(ok); onChanged(); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } };
  const allOn = list.length > 0 && list.every((c) => sel.has(c.id));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" aria-label="Search by name" className="h-9 min-w-[200px] flex-1 rounded-[8px] border border-line bg-surface px-2 text-[14px]" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[14px]"><option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <label className="flex items-center gap-1.5 text-[13.5px]"><input type="checkbox" checked={arch} onChange={(e) => { setArch(e.target.checked); setSel(new Set()); }} className="size-4 accent-[var(--color-brand)]" /> Archived</label>
      </div>
      {!arch && list.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-sunken p-2 text-[13.5px]">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={allOn} onChange={(e) => setSel(e.target.checked ? new Set(list.map((c) => c.id)) : new Set())} className="size-4 accent-[var(--color-brand)]" /> Select all</label>
          <span className="text-muted">{sel.size} selected</span>
          <label className="ml-auto">Copies each<input type="number" min={1} max={500} value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} className="ml-1 h-8 w-16 rounded-[6px] border border-line bg-surface px-1.5" /></label>
          <button type="button" disabled={!sel.size} onClick={() => void act(() => addToQueue(supabase!, [...sel].map((id) => ({ qr_id: id, copies }))), `Added ${sel.size} code(s) to the print queue.`).then(() => setSel(new Set()))} className={button({ size: "sm" })}><LuPlus className="size-4" /> Add selected to print queue</button>
        </div>
      )}
      {msg && <p role="status" className="text-[13.5px] font-semibold">{msg}</p>}
      {list.length === 0 ? <p className="rounded-tile border border-dashed border-line p-8 text-center text-[14px] text-muted">{arch ? "No archived codes." : "No saved codes yet – make one under “New code”."}</p> : (
        <ul className="divide-y divide-line rounded-tile border border-line bg-surface">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 p-3">
              {!arch && <input type="checkbox" aria-label={`Select ${c.name}`} checked={sel.has(c.id)} onChange={(e) => { const s = new Set(sel); if (e.target.checked) s.add(c.id); else s.delete(c.id); setSel(s); }} className="size-4 accent-[var(--color-brand)]" />}
              <MiniQr c={c} />
              <span className="min-w-0 flex-1">
                <b className="block truncate">{c.name}</b>
                <span className="block truncate font-mono text-[12px] text-muted">{c.url}</span>
                <span className="text-[12px] text-muted">{[cats.find((k) => k.id === c.category_id)?.name, `${c.label.w_mm}×${c.label.h_mm} mm`, `ECC ${c.ecc}`].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="flex flex-wrap gap-1">
                <button type="button" onClick={() => onEdit(c)} className={button({ size: "sm", variant: "ghost" })}><LuPencil className="size-4" /> Edit</button>
                <button type="button" onClick={() => void act(() => saveQrCode(supabase!, { ...c, id: undefined, name: `${c.name} (copy)` }), "Duplicated.")} className={button({ size: "sm", variant: "ghost" })}><LuCopy className="size-4" /> Duplicate</button>
                <button type="button" onClick={() => download(`${fileName(c.name)}.svg`, new Blob([qrSvg(qrOf(c))], { type: "image/svg+xml" }))} className={button({ size: "sm", variant: "ghost" })}>SVG</button>
                <button type="button" onClick={async () => download(`${fileName(c.name)}.png`, await pngOf(qrSvg(qrOf(c)), 1200))} className={button({ size: "sm", variant: "ghost" })}>PNG</button>
                <button type="button" onClick={() => printFrame(printHtml([{ entry: c, copies: 1 }], "thermal", DEFAULT_STYLE), () => undefined)} className={button({ size: "sm", variant: "ghost" })}><LuPrinter className="size-4" /> Reprint</button>
                <button type="button" onClick={() => void act(() => saveQrCode(supabase!, { ...c, archived: !c.archived }), c.archived ? "Back in the list." : "Archived.")} className={button({ size: "sm", variant: "ghost" })}><LuArchive className="size-4" /> {c.archived ? "Unarchive" : "Archive"}</button>
                <button type="button" onClick={() => { if (window.confirm(`Delete “${c.name}” for good? Printed labels keep working – the address stays the same.`)) void act(() => deleteQrCode(supabase!, c.id), "Deleted."); }} aria-label={`Delete ${c.name}`} className={cn(button({ size: "sm", variant: "ghost" }), "text-sale")}><LuTrash2 className="size-4" /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <details className="rounded-tile border border-line bg-surface p-3">
        <summary className="cursor-pointer text-[14px] font-bold">Manage categories</summary>
        <ul className="mt-2 space-y-1">{cats.map((k) => (
          <li key={k.id} className="flex items-center gap-2 text-[14px]">
            <span className="flex-1">{k.name}</span>
            <button type="button" onClick={async () => { const n = window.prompt("New name", k.name); if (n?.trim()) { try { await renameCategory(supabase!, k.id, n); onCats(cats.map((x) => (x.id === k.id ? { ...x, name: n.trim() } : x))); } catch (e) { window.alert(e instanceof Error ? e.message : String(e)); } } }} className="text-[13px] font-semibold text-link hover:underline">Rename</button>
            <button type="button" onClick={async () => { if (!window.confirm(`Delete the category “${k.name}”? The codes stay, without a category.`)) return; await deleteCategory(supabase!, k.id); onCats(cats.filter((x) => x.id !== k.id)); onChanged(); }} className="text-[13px] font-semibold text-sale hover:underline">Delete</button>
          </li>
        ))}</ul>
        <button type="button" onClick={async () => { const n = window.prompt("Name of the new category"); if (n?.trim()) { try { const c = await addCategory(supabase!, n); onCats([...cats, c]); } catch (e) { window.alert(e instanceof Error ? e.message : String(e)); } } }} className={cn(button({ size: "sm", variant: "outline" }), "mt-2")}><LuPlus className="size-4" /> New category</button>
      </details>
    </div>
  );
}

function Queue({ codes, queue, onChanged }: { codes: QrCode[]; queue: QueueRow[]; onChanged: () => void }) {
  const [mode, setMode] = useState<Mode>("thermal");
  const [style, setStyle] = useState<LabelStyle>(DEFAULT_STYLE);
  const [sel, setSel] = useState<Set<number>>(() => new Set(queue.map((r) => r.id)));
  const [ask, setAsk] = useState<number[] | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { setSel((s) => new Set([...s].filter((id) => queue.some((r) => r.id === id)))); }, [queue]);
  const byId = new Map(codes.map((c) => [c.id, c]));
  const rows = queue.filter((r) => byId.has(r.qr_id));
  const picked = rows.filter((r) => sel.has(r.id));
  const lines: JobLine[] = picked.map((r) => ({ entry: byId.get(r.qr_id)!, copies: r.copies }));
  const groups = groupBySize(lines);
  const total = expand(lines).length;
  const move = async (i: number, dir: -1 | 1) => {
    const a = rows[i], b = rows[i + dir];
    if (!a || !b) return;
    await Promise.all([updateQueue(supabase!, a.id, { pos: b.pos === a.pos ? b.pos + dir : b.pos }), updateQueue(supabase!, b.id, { pos: a.pos })]);
    onChanged();
  };
  const idsOf = (ls: JobLine[]) => picked.filter((r) => ls.some((l) => l.entry.id === r.qr_id)).map((r) => r.id);
  const doPrint = (ls: JobLine[]) => printFrame(printHtml(ls, mode, style), () => setAsk(idsOf(ls)));
  if (!rows.length) return <p className="rounded-tile border border-dashed border-line p-8 text-center text-[14px] text-muted">The print queue is empty. Add saved codes from “Saved codes” or “New code”.</p>;
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="space-y-3">
        <div className="overflow-x-auto rounded-tile border border-line bg-surface">
          <table className="w-full text-[13.5px]">
            <thead className="bg-sunken text-left text-[12px] text-muted"><tr>
              <th className="px-3 py-2"><input type="checkbox" aria-label="Select all" checked={rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} className="size-4 accent-[var(--color-brand)]" /></th>
              <th className="px-2 py-2">Order</th><th className="px-2 py-2">Code</th><th className="px-2 py-2">Size</th><th className="px-2 py-2">Copies</th><th className="px-2 py-2" /></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r, i) => { const c = byId.get(r.qr_id)!; return (
                <tr key={r.id}>
                  <td className="px-3 py-2"><input type="checkbox" aria-label={`Print ${c.name}`} checked={sel.has(r.id)} onChange={(e) => { const s = new Set(sel); if (e.target.checked) s.add(r.id); else s.delete(r.id); setSel(s); }} className="size-4 accent-[var(--color-brand)]" /></td>
                  <td className="px-2 py-2"><span className="flex gap-0.5">
                    <button type="button" disabled={i === 0} onClick={() => void move(i, -1)} aria-label="Move up" className="grid size-7 place-items-center rounded text-muted hover:bg-sunken disabled:opacity-30"><LuArrowUp className="size-4" /></button>
                    <button type="button" disabled={i === rows.length - 1} onClick={() => void move(i, 1)} aria-label="Move down" className="grid size-7 place-items-center rounded text-muted hover:bg-sunken disabled:opacity-30"><LuArrowDown className="size-4" /></button></span></td>
                  <td className="px-2 py-2"><b>{c.name}</b><span className="block text-[12px] text-muted">{c.title}</span></td>
                  <td className="px-2 py-2 tabular-nums">{c.label.w_mm}×{c.label.h_mm}</td>
                  <td className="px-2 py-2"><input type="number" min={1} max={500} defaultValue={r.copies} aria-label={`Copies of ${c.name}`} onBlur={(e) => { const n = Math.max(1, Math.min(500, Number(e.target.value) || 1)); if (n !== r.copies) void updateQueue(supabase!, r.id, { copies: n }).then(onChanged); }} className="h-8 w-16 rounded-[6px] border border-line bg-surface px-1.5 tabular-nums" /></td>
                  <td className="px-2 py-2"><button type="button" onClick={() => void removeFromQueue(supabase!, [r.id]).then(onChanged)} aria-label={`Remove ${c.name}`} className="grid size-8 place-items-center rounded-full text-muted hover:bg-sale/10 hover:text-sale"><LuTrash2 className="size-4" /></button></td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
        <div className="rounded-tile border border-line bg-surface p-3 text-[13.5px]">
          <p><b>{total}</b> labels · {groups.length} size{groups.length === 1 ? "" : "s"} · {mode === "thermal" ? `${total} label pages` : `${pageCount(lines, "a4")} A4 page(s)`}</p>
          <fieldset className="mt-2 flex flex-wrap gap-3"><legend className="sr-only">Print on</legend>
            <label className="flex items-center gap-1.5"><input type="radio" checked={mode === "thermal"} onChange={() => setMode("thermal")} className="accent-[var(--color-brand)]" /> DYMO labels</label>
            <label className="flex items-center gap-1.5"><input type="radio" checked={mode === "a4"} onChange={() => setMode("a4")} className="accent-[var(--color-brand)]" /> A4 sheets</label>
          </fieldset>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="text-[12px]">Text size<input type="range" min={0.6} max={1.4} step={0.05} value={style.text_scale} onChange={(e) => setStyle({ ...style, text_scale: Number(e.target.value) })} className="w-full" /></label>
            <label className="text-[12px]">QR size<input type="range" min={0.6} max={1} step={0.05} value={style.qr_scale} onChange={(e) => setStyle({ ...style, qr_scale: Number(e.target.value) })} className="w-full" /></label>
            <label className="text-[12px]">Margin {style.margin_mm} mm<input type="range" min={0} max={4} step={0.5} value={style.margin_mm} onChange={(e) => setStyle({ ...style, margin_mm: Number(e.target.value) })} className="w-full" /></label>
            <label className="text-[12px]">Text<select value={style.align} onChange={(e) => setStyle({ ...style, align: e.target.value as LabelStyle["align"] })} className="h-8 w-full rounded-[6px] border border-line bg-surface"><option value="left">Left</option><option value="center">Centred</option></select></label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {mode === "thermal" ? groups.map((g, i) => (
              <button key={i} type="button" disabled={!total} onClick={() => doPrint(g.lines)} className={button({ size: "sm" })}><LuPrinter className="size-4" /> Print {g.size.w_mm}×{g.size.h_mm} mm ({expand(g.lines).length})</button>
            )) : <button type="button" disabled={!total} onClick={() => doPrint(lines)} className={button({ size: "sm" })}><LuPrinter className="size-4" /> Print on A4</button>}
            <button type="button" disabled={!total} onClick={() => download(`noctaris-labels-${mode}.pdf`, new Blob([makePdf(pdfPages(lines, mode, style)) as BlobPart], { type: "application/pdf" }))} className={button({ size: "sm", variant: "outline" })}><LuFileText className="size-4" /> Download PDF</button>
          </div>
          {mode === "thermal" && groups.length > 1 && <p className="mt-1 text-[12px] text-muted">Different label sizes are printed in separate jobs – change the label roll in between.</p>}
          {ask && (
            <div role="alertdialog" aria-label="Did the labels print?" className="mt-3 rounded-[10px] border border-brand/40 bg-tint/30 p-3">
              <p className="font-semibold">Did all labels come out right?</p>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={async () => { const n = await confirmPrinted(supabase!, ask); setMsg(`${n} queue item(s) marked as printed.`); setAsk(null); onChanged(); }} className={button({ size: "sm" })}><LuCircleCheck className="size-4" /> Yes, mark as printed</button>
                <button type="button" onClick={() => setAsk(null)} className={button({ size: "sm", variant: "outline" })}>No, keep them in the queue</button>
              </div>
            </div>
          )}
          {msg && <p role="status" className="mt-2 text-[13px] font-semibold text-ok">{msg}</p>}
        </div>
      </section>
      <section>
        <p className="mb-2 text-[13px] font-bold">Preview ({Math.min(total, 12)} of {total})</p>
        <div className="space-y-3">{expand(lines).slice(0, 12).map((e, i) => <Preview key={i} d={e as unknown as Draft} style={style} scale={3} />)}</div>
      </section>
    </div>
  );
}
