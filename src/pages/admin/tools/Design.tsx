// Admin → Design: which palette is live, are all theme files valid, preview + share links, how to switch.
// Switching itself is done by replacing public/themes/active-theme.json in GitHub (owner's choice, 7 Dec 2026).
import { useEffect, useState } from "react";
import { LuCircleCheck, LuCircleAlert, LuCopy, LuEye, LuPalette } from "react-icons/lu";
import { usePalette } from "../../../theme/PaletteProvider";
import { fetchPaletteFile, type Palette } from "../../../theme/palette";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";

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
