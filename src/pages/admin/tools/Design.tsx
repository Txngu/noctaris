// Admin → Design: which palette is live, are all theme files valid, preview + share links, how to switch.
// Switching itself is done by replacing public/themes/active-theme.json in GitHub (owner's choice, 7 Dec 2026).
import { useEffect, useState } from "react";
import { LuCircleCheck, LuCircleAlert, LuCopy, LuEye, LuPalette } from "react-icons/lu";
import { usePalette } from "../../../theme/PaletteProvider";
import { contrast, fetchPaletteFile, mixPalettes, previewPaletteHere, validatePalette, type Palette } from "../../../theme/palette";
import { LuDownload, LuShuffle } from "react-icons/lu";
import { button } from "../../../components/ui/Button";

type Row = { id: string; name: string; file: string; result: { ok: true; palette: Palette } | { ok: false; errors: string[] } | null };
const SWATCH = ["primary", "primary-light", "primary-dark", "accent", "background", "surface", "text-primary", "special-rarity", "night"] as const;

export function Design() {
  const { state, index, preview } = usePalette();
  const [rows, setRows] = useState<Row[]>([]);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!index) return;
    setRows(index.themes.map((x) => ({ ...x, result: null })));
    index.themes.forEach((x, i) =>
      fetchPaletteFile(x.file)
        .then((result) => setRows((r) => r.map((y, j) => (j === i ? { ...y, result } : y))))
        .catch((e) => setRows((r) => r.map((y, j) => (j === i ? { ...y, result: { ok: false, errors: [String(e.message)] } } : y)))),
    );
  }, [index]);
  const link = (id: string) => `${window.location.origin}${window.location.pathname}?theme=${id}`;
  const copy = async (id: string) => { try { await navigator.clipboard.writeText(link(id)); setCopied(id); window.setTimeout(() => setCopied(""), 1800); } catch { /* ignore */ } };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-[22px] font-extrabold tracking-tight"><LuPalette className="size-6 text-link" />Design &amp; colour palettes</h1>
        <p className="text-[13.5px] text-muted">Three palettes for the same website. Changing the palette only changes colours – never products, prices, accounts or binders.</p>
      </div>

      <section className="rounded-tile border border-line bg-surface p-4">
        <h2 className="text-[15px] font-bold">Live palette</h2>
        {state?.liveError ? (
          <p className="mt-2 flex items-start gap-2 rounded-[8px] bg-sale/10 p-3 text-[13px] text-sale"><LuCircleAlert className="mt-0.5 size-4 shrink-0" />active-theme.json could not be used ({state.liveError.join("; ")}). Visitors see the last working palette.</p>
        ) : (
          <p className="mt-1 text-[14px]"><b>{state?.live?.name ?? "…"}</b> <span className="text-muted">– from themes/active-theme.json</span></p>
        )}
        {state?.preview && <p className="mt-2 rounded-[8px] bg-tint px-3 py-2 text-[13px] text-tint-ink">You are previewing <b>{state.shown.name}</b> in this browser. Visitors still see {state.live?.name}.</p>}
      </section>

      <ul className="grid gap-4 lg:grid-cols-3">
        {rows.map((r) => {
          const p = r.result?.ok ? r.result.palette : null;
          return (
            <li key={r.id} className="flex flex-col rounded-tile border border-line bg-surface p-4">
              <div className="flex items-start gap-2">
                <h3 className="flex-1 text-[16px] font-extrabold">{r.name}</h3>
                {state?.live?.id === r.id && <span className="rounded-full bg-ok/15 px-2 py-0.5 text-[11.5px] font-bold text-ok">Live</span>}
              </div>
              {p?.personality && <p className="mt-1 text-[12.5px] text-muted">{p.personality}</p>}
              {r.result == null && <p className="mt-3 text-[13px] text-muted">Checking…</p>}
              {r.result && !r.result.ok && (
                <div className="mt-3 rounded-[8px] bg-sale/10 p-3 text-[12.5px] text-sale">
                  <p className="flex items-center gap-1.5 font-bold"><LuCircleAlert className="size-4" />Invalid – will not be used</p>
                  <ul className="mt-1 list-disc pl-5">{r.result.errors.slice(0, 6).map((e) => <li key={e}>{e}</li>)}</ul>
                </div>
              )}
              {p && (
                <>
                  <p className="mt-3 flex items-center gap-1.5 text-[12.5px] font-semibold text-ok"><LuCircleCheck className="size-4" />Valid file ({r.file})</p>
                  <p className="mt-3 text-[11.5px] font-bold uppercase tracking-wide text-faint">Main colours</p>
                  <div className="mt-1 grid grid-cols-4 gap-1.5">
                    {(["primary", "light", "dark", "accent"] as const).map((k) => <Swatch key={k} hex={p.base[k]} label={k} />)}
                  </div>
                  {p.palette && (
                    <>
                      <p className="mt-3 text-[11.5px] font-bold uppercase tracking-wide text-faint">Proposal colours</p>
                      <div className="mt-1 grid grid-cols-5 gap-1.5">{Object.entries(p.palette).map(([k, v]) => <Swatch key={k} hex={v} label={k} />)}</div>
                    </>
                  )}
                  {(["light", "dark"] as const).map((m) => (
                    <div key={m} className="mt-3">
                      <p className="text-[11.5px] font-bold uppercase tracking-wide text-faint">{m} version</p>
                      <div className="mt-1 flex overflow-hidden rounded-[8px] ring-1 ring-line">{SWATCH.map((k) => <span key={k} title={`${k}: ${p[m][k]}`} className="h-7 flex-1" style={{ background: p[m][k] }} />)}</div>
                    </div>
                  ))}
                  <div className="mt-3 h-3 rounded-full" style={{ background: `linear-gradient(120deg, ${(p.foil ?? [p.base.dark, p.base.primary, p.base.light]).join(",")})` }} title="Foil effect (special highlights only)" />
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button onClick={() => preview(r.id)} className={button({ size: "sm" })}><LuEye className="size-4" />Preview here</button>
                    <button onClick={() => copy(r.id)} className={button({ variant: "outline", size: "sm" })}><LuCopy className="size-4" />{copied === r.id ? "Copied" : "Copy preview link"}</button>
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>

      <Mixer palettes={rows.flatMap((r) => (r.result?.ok ? [r.result.palette] : []))} />

      <section className="rounded-tile border border-line bg-surface p-4 text-[13.5px]">
        <h2 className="text-[15px] font-bold">Compare with friends</h2>
        <p className="mt-1 text-muted">Send a preview link (button above). It shows that palette only in the browser that opens it – the live site does not change. A bar at the bottom lets them switch between all palettes and light/dark.</p>
        <h2 className="mt-4 text-[15px] font-bold">Make a palette live</h2>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted">
          <li>In GitHub open <code className="rounded bg-sunken px-1">public/themes/</code>.</li>
          <li>Open the palette you want (e.g. <code className="rounded bg-sunken px-1">collectors-plum.json</code>) and copy its whole content – or upload that file and name it <code className="rounded bg-sunken px-1">active-theme.json</code>.</li>
          <li>Replace the content of <code className="rounded bg-sunken px-1">active-theme.json</code> with it and commit.</li>
          <li>The site rebuilds automatically (about 2 minutes). The file is checked first: if anything is wrong, nothing is published and the current palette stays.</li>
        </ol>
        <p className="mt-3 text-muted">A new palette later: add a file like <code className="rounded bg-sunken px-1">my-theme.json</code> with the same fields and list it in <code className="rounded bg-sunken px-1">themes/index.json</code>.</p>
      </section>
    </div>
  );
}

function Swatch({ hex, label }: { hex: string; label: string }) {
  return (
    <span className="min-w-0">
      <span className="block h-9 rounded-[7px] ring-1 ring-line" style={{ background: hex }} />
      <span className="mt-0.5 block truncate text-[10.5px] text-muted" title={label}>{label}</span>
      <span className="block font-mono text-[10.5px]">{hex.toUpperCase()}</span>
    </span>
  );
}

/** Mix your own: day and night each take a base palette, plus the purple and the orange from any palette. */
function Mixer({ palettes }: { palettes: Palette[] }) {
  const byId = (id: string) => palettes.find((p) => p.id === id) ?? palettes[0];
  const first = palettes[0]?.id ?? "";
  const [name, setName] = useState("My mix");
  const [day, setDay] = useState({ base: "collectors-plum", purple: "collectors-plum", orange: "holo-vault" });
  const [night, setNight] = useState({ base: "soft-lavender", purple: "soft-lavender", orange: "soft-lavender" });
  const [shown, setShown] = useState(false);
  if (palettes.length < 2) return null;
  const pick = (id: string) => (palettes.some((p) => p.id === id) ? id : first);
  const mix = mixPalettes(name, { base: byId(pick(day.base)), purple: byId(pick(day.purple)), orange: byId(pick(day.orange)) }, { base: byId(pick(night.base)), purple: byId(pick(night.purple)), orange: byId(pick(night.orange)) });
  const valid = validatePalette(mix).ok;
  const checks = (["light", "dark"] as const).flatMap((m) => [
    ["text on button", mix[m]["on-primary"], mix[m].primary],
    ["text on orange", mix[m]["on-accent"], mix[m].accent],
    ["links", mix[m].link, mix[m].surface],
    ["selected chips", mix[m]["tint-text"], mix[m].tint],
  ].map(([what, a, b]) => ({ m, what, r: contrast(a, b) })));
  const weak = checks.filter((c) => c.r < 4.5);
  const download = () => {
    const blob = new Blob([JSON.stringify({ $schema: "./schema.json", ...mix }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "active-theme.json";
    a.click();
    { const u = a.href; window.setTimeout(() => URL.revokeObjectURL(u), 1500); } // revoking at once can cancel the download in some browsers
  };
  const sel = (label: string, value: string, onChange: (v: string) => void) => (
    <label className="text-[12px] font-semibold text-muted">{label}
      <select value={pick(value)} onChange={(e) => onChange(e.target.value)} className="mt-1 block h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[13px] font-normal text-ink">
        {palettes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  );
  const part = (title: string, v: typeof day, set: (x: typeof day) => void, mode: "light" | "dark") => (
    <div className="rounded-[10px] border border-line p-3">
      <p className="mb-2 text-[13px] font-bold">{title}</p>
      <div className="grid grid-cols-3 gap-2">
        {sel("Base", v.base, (x) => set({ ...v, base: x }))}
        {sel("Purple from", v.purple, (x) => set({ ...v, purple: x }))}
        {sel("Orange from", v.orange, (x) => set({ ...v, orange: x }))}
      </div>
      <div className="mt-3 flex overflow-hidden rounded-[8px] ring-1 ring-line">
        {["background", "surface", "primary", "link", "tint", "accent", "night", "text-primary"].map((k) => <span key={k} title={`${k}: ${mix[mode][k]}`} className="h-8 flex-1" style={{ background: mix[mode][k] }} />)}
      </div>
    </div>
  );
  return (
    <section className="rounded-tile border border-line bg-surface p-4">
      <h2 className="flex items-center gap-2 text-[15px] font-bold"><LuShuffle className="size-4 text-link" />Mix your own palette</h2>
      <p className="mt-1 text-[13px] text-muted">Pick a palette for day (light) and night (dark), and take the purple and the orange from any palette. Preview it here, then download it and upload it to GitHub as <code className="rounded bg-sunken px-1">public/themes/active-theme.json</code>.</p>
      <label className="mt-3 block max-w-[320px] text-[12px] font-semibold text-muted">Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className="mt-1 block h-9 w-full rounded-[8px] border border-line bg-surface px-2.5 text-[13.5px] font-normal text-ink" />
      </label>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {part("Day (light)", day, setDay, "light")}
        {part("Night (dark)", night, setNight, "dark")}
      </div>
      {weak.length > 0 ? (
        <p className="mt-3 rounded-[8px] bg-low/15 p-2.5 text-[12.5px] text-low">Hard to read: {weak.map((w) => `${w.what} (${w.m}, ${w.r.toFixed(1)}:1)`).join(", ")}. It still works, but text may be hard to read.</p>
      ) : <p className="mt-3 text-[12.5px] text-ok">All text in this mix is easy to read.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button disabled={!valid} onClick={() => { previewPaletteHere(mix); setShown(true); }} className={button({ size: "sm" })}><LuEye className="size-4" />Preview here</button>
        <button disabled={!valid} onClick={download} className={button({ variant: "outline", size: "sm" })}><LuDownload className="size-4" />Download as active-theme.json</button>
      </div>
      {shown && <p className="mt-2 text-[12.5px] text-muted">Showing your mix in this tab only. Use the moon button to see night. Closing the tab (or “End preview”) goes back to the live palette.</p>}
    </section>
  );
}
