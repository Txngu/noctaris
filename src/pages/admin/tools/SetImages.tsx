import { IMAGE_ACCEPT, fileExt, imageFileProblem } from "../../../lib/imageFile";
import { useEffect, useState } from "react";
import { LuImage, LuUpload, LuCheck, LuLoaderCircle } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";

type Row = { id: number; game: string; region: string; lang: string; external_id: string; code: string | null; name: string; name_noctaris: string | null; release_date: string | null; logo_url: string | null; symbol_url: string | null; logo_admin: boolean; logo_note: string | null };

/**
 * Set logos and symbols: sets without a picture (e.g. all Japanese sets) get one from the admin –
 * upload your own photo/scan of the logo or booster, or paste a link you are allowed to use. The sync never overwrites it.
 */
export function SetImages() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [scope, setScope] = useState("pokemon|as|ja");
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [url, setUrl] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const [g, r, l] = scope.split("|");

  useEffect(() => {
    if (!supabase) return;
    setRows(null);
    let q = supabase.from("tcg_sets").select("id,game,region,lang,external_id,code,name,name_noctaris,release_date,logo_url,symbol_url,logo_admin,logo_note").eq("game", g);
    if (r) q = q.eq("region", r);
    if (l) q = q.eq("lang", l);
    if (onlyMissing) q = q.or("logo_url.is.null,symbol_url.is.null");
    q.order("release_date", { ascending: false, nullsFirst: false }).limit(1000).then(({ data, error }) => (error ? setErr(error.message) : setRows(data as Row[])));
  }, [g, r, l, onlyMissing, rev]);

  const save = async (s: Row, field: "logo_url" | "symbol_url", src: string) => {
    if (!supabase || !/^https:\/\//i.test(src)) return setErr("Please use an https:// image link.");
    const key = `${s.id}-${field}`;
    setBusy(key);
    const { error } = await supabase.from("tcg_sets").update({ [field]: src, logo_admin: true, logo_note: "admin" }).eq("id", s.id);
    setBusy(null);
    if (error) return setErr(error.message);
    setRows((rs) => rs?.map((x) => (x.id === s.id ? { ...x, [field]: src, logo_admin: true, logo_note: "admin" } : x)) ?? null);
  };
  const upload = async (s: Row, field: "logo_url" | "symbol_url", f: File) => {
    if (!supabase) return;
    const bad = imageFileProblem(f);
    if (bad) return setErr(bad);
    setBusy(`${s.id}-${field}`);
    const path = `sets/${s.id}-${field === "logo_url" ? "logo" : "symbol"}-${Date.now()}.${fileExt(f)}`;
    const { error } = await supabase.storage.from("product-images").upload(path, f, { cacheControl: "31536000", contentType: f.type });
    if (error) { setBusy(null); return setErr(error.message); }
    await save(s, field, supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl);
  };

  const slot = (s: Row, field: "logo_url" | "symbol_url", label: string) => {
    const key = `${s.id}-${field}`;
    const cur = s[field];
    return (
      <div className="min-w-[220px] flex-1">
        <p className="text-[11.5px] font-bold uppercase tracking-wide text-faint">{label}</p>
        <div className="mt-1 flex items-center gap-2">
          <span className={cn("grid h-12 shrink-0 place-items-center rounded-[8px] bg-sunken", field === "logo_url" ? "w-28" : "w-12")}>
            {cur ? <img src={cur} alt="" className="max-h-11 max-w-full object-contain p-1" /> : <span className="text-[11px] text-faint">none</span>}
          </span>
          <label className={cn(button({ variant: "outline", size: "sm" }), "cursor-pointer")}>
            {busy === key ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuUpload className="size-4" />} Upload
            <input type="file" accept={IMAGE_ACCEPT} className="sr-only" onChange={(e) => e.target.files?.[0] && upload(s, field, e.target.files[0])} />
          </label>
        </div>
        <div className="mt-1.5 flex gap-1.5">
          <input value={url[key] ?? ""} onChange={(e) => setUrl((u) => ({ ...u, [key]: e.target.value }))} placeholder="…or paste https:// link" className="h-8 min-w-0 flex-1 rounded-[7px] border border-line bg-surface px-2 text-[12.5px]" />
          <button disabled={!url[key]} onClick={() => save(s, field, url[key] ?? "")} className={button({ size: "sm" })}>Save</button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuImage className="size-6 text-link" /> Set images</h1>
        <p className="mt-1 text-[14px] text-muted">
          Logos and symbols shown on the set tiles. The card database has none for Japanese/Asian sets. Use your own photo or scan (e.g. of the booster pack logo) or a link you are allowed to use – not images copied from other websites. Your image is kept by every sync.
        </p>
      </header>
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <select value={scope} onChange={(e) => setScope(e.target.value)} className="h-10 rounded-[8px] border border-line bg-surface px-2.5 text-[13.5px]">
          <option value="pokemon|as|ja">Pokémon – Japanese</option>
          <option value="pokemon|as|zh-tw">Pokémon – Chinese (traditional)</option>
          <option value="pokemon|as|zh-cn">Pokémon – Chinese (simplified)</option>
          <option value="pokemon|as|ko">Pokémon – Korean</option>
          <option value="pokemon|as|th">Pokémon – Thai</option>
          <option value="pokemon|as|id">Pokémon – Indonesian</option>
          <option value="pokemon|eu|en">Pokémon – EU</option>
          {["onepiece", "magic", "yugioh", "lorcana", "digimon", "riftbound"].map((x) => <option key={x} value={`${x}||`}>{x}</option>)}
        </select>
        <label className="flex items-center gap-2 text-[13.5px] font-semibold">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className="size-4" /> Only sets without logo or symbol
        </label>
        <button onClick={() => setRev((x) => x + 1)} className={button({ variant: "ghost", size: "sm" })}>Reload</button>
        {rows && <span className="text-[13px] text-muted">{rows.length} sets</span>}
      </div>
      {!rows ? <div className="h-40 animate-pulse rounded-tile bg-sunken" /> : !rows.length ? (
        <p className="flex items-center gap-2 rounded-tile border border-line bg-surface p-5 text-[15px] font-semibold text-ok shadow-tile"><LuCheck className="size-5" /> All sets here have a logo and a symbol.</p>
      ) : (
        <ul className="divide-y divide-line rounded-tile border border-line bg-surface shadow-tile">
          {rows.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start gap-4 px-4 py-4">
              <div className="w-[220px]">
                <p className="font-bold" title={s.name}>{s.name_noctaris ?? (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s.name) ? `${s.external_id} (no English name yet)` : s.name)}</p>
                <p className="text-[12px] text-muted">{[s.code ?? s.external_id, s.release_date].filter(Boolean).join(" · ")}</p>
                {s.logo_note && <p className="mt-1 text-[11.5px] font-semibold text-faint">source: {s.logo_note}</p>}
              </div>
              {slot(s, "logo_url", "Logo")}
              {slot(s, "symbol_url", "Symbol")}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
