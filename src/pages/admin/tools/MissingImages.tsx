import { IMAGE_ACCEPT, fileExt, imageFileProblem } from "../../../lib/imageFile";
import { useEffect, useState } from "react";
import { LuImageOff, LuUpload, LuCheck, LuLoaderCircle, LuChevronLeft } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { Link } from "../../../lib/router";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { displaySetName, displayCardName } from "../../../lib/displayName";
import { usePokedex } from "../../../data/pokedex";
import { addMissingThumbs } from "../../../lib/productImages";

type SetRow = { set_id: number; game: string; region: string; lang: string; external_id: string; code: string | null; name: string; name_noctaris?: string | null; names?: Record<string, string> | null; missing: number; total: number };
type Card = { id: number; number: string | null; name: string; names?: Record<string, string> | null; image_small: string | null; image_large: string | null; image_admin: boolean };

/** Cards without an image: an admin assigns the right image (upload or link). The sync never overwrites it. */
/** Older product photos have no small version, so lists load the full photo (slow). One click makes the thumbnails. */
function ThumbsForOldPhotos() {
  const [st, setSt] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setSt("Looking for product photos without thumbnail…");
    try {
      const r = await addMissingThumbs((d, t, f) => setSt(`${d}/${t} products done${f ? ` · ${f} pictures failed` : ""}`));
      setSt(r.products ? `Done: thumbnails made for ${r.products} products${r.failed ? ` (${r.failed} pictures failed – try again later)` : ""}.` : "All product photos already have a thumbnail.");
    } catch (e) { setSt(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  return (
    <p className="mt-3 flex flex-wrap items-center gap-3 rounded-[10px] border border-line bg-surface px-3 py-2 text-[13px]">
      <button disabled={busy} onClick={() => void go()} className={button({ variant: "outline", size: "sm" })}>
        {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuUpload className="size-4" />}Make thumbnails for older product photos</button>
      <span className="text-muted">{st || "Lists then load small pictures instead of the full photos. The photos themselves stay unchanged."}</span>
    </p>
  );
}

export function MissingImages() {
  const dex = usePokedex();
  const [sets, setSets] = useState<SetRow[] | null>(null);
  const [err, setErr] = useState("");
  const [game, setGame] = useState("all");
  const [open, setOpen] = useState<SetRow | null>(null);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [url, setUrl] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [done, setDone] = useState<Set<number>>(new Set());

  useEffect(() => {
    supabase?.from("tcg_missing_images").select("*").order("missing", { ascending: false }).limit(1000).then(({ data, error }) => {
      if (error) { setErr(error.message); return; }
      const rows = data as SetRow[];
      setSets(rows);
      // Latin set names (the view only has the original name)
      const ids = rows.map((r) => r.set_id);
      if (!ids.length || !supabase) return;
      supabase.from("tcg_sets").select("id,name_noctaris,names").in("id", ids).then(({ data: ns }) => {
        type N = { id: number; name_noctaris: string | null; names: Record<string, string> | null };
        const m = new Map<number, N>(((ns ?? []) as N[]).map((x) => [x.id, x]));
        setSets(rows.map((r) => ({ ...r, name_noctaris: m.get(r.set_id)?.name_noctaris ?? null, names: m.get(r.set_id)?.names ?? null })));
      });
    });
  }, []);
  useEffect(() => {
    if (!open || !supabase) return;
    setCards(null);
    supabase.from("tcg_cards").select("id,number,name,names,image_small,image_large,image_admin").eq("set_id", open.set_id).is("image_small", null).is("image_large", null).order("number_sort").limit(1000)
      .then(({ data, error }) => (error ? setErr(error.message) : setCards(data as Card[])));
  }, [open]);

  const save = async (c: Card, src: string) => {
    if (!supabase || !/^https:\/\//i.test(src)) return setErr("Please use an https:// image link.");
    setBusy(c.id);
    const { error } = await supabase.from("tcg_cards").update({ image_small: src, image_large: src, image_admin: true, image_note: "admin" }).eq("id", c.id);
    setBusy(null);
    if (error) return setErr(error.message);
    setDone((d) => new Set(d).add(c.id));
  };
  // Many scans at once: the number in each file name picks the card of this set ("M2a_083.jpg" → #83).
  const [batch, setBatch] = useState<{ file: File; card: Card | null }[] | null>(null);
  const [batchBusy, setBatchBusy] = useState<{ done: number; total: number } | null>(null);
  const numKey = (v: string | null) => (v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(^|[a-z])0+(?=\d)/g, "$1");
  const pickBatch = (files: FileList) => {
    const list = [...files].map((file) => {
      const stem = file.name.replace(/\.[^.]+$/, "");
      const m = stem.match(/(\d+[a-z]?)(?!.*\d)/i); // last number in the name (allows "50a")
      const key = m ? numKey(m[1]) : "";
      const hits = key ? (cards ?? []).filter((c) => numKey(c.number) === key) : [];
      return { file, card: hits.length === 1 ? hits[0] : null };
    });
    setBatch(list);
  };
  const uploadBatch = async () => {
    const ok = (batch ?? []).filter((b) => b.card && !done.has(b.card.id));
    setBatchBusy({ done: 0, total: ok.length });
    for (let i = 0; i < ok.length; i++) {
      await upload(ok[i].card!, ok[i].file);
      setBatchBusy({ done: i + 1, total: ok.length });
    }
    setBatchBusy(null);
    setBatch(null);
  };

  const upload = async (c: Card, f: File) => {
    if (!supabase) return;
    const bad = imageFileProblem(f);
    if (bad) return setErr(bad);
    setBusy(c.id);
    const path = `cards/${c.id}-${Date.now()}.${fileExt(f)}`;
    const { error } = await supabase.storage.from("product-images").upload(path, f, { cacheControl: "31536000", contentType: f.type });
    if (error) { setBusy(null); return setErr(error.message); }
    const { data } = supabase.storage.from("product-images").getPublicUrl(path);
    await save(c, data.publicUrl);
  };

  const games = [...new Set((sets ?? []).map((s) => s.game))];
  const list = (sets ?? []).filter((s) => game === "all" || s.game === game);
  const totalMissing = list.reduce((n, s) => n + s.missing, 0);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="flex items-center gap-2 text-[24px] font-extrabold tracking-tight"><LuImageOff className="size-6 text-link" /> Missing card images</h1>
        <p className="mt-1 text-[14px] text-muted">Cards the data sources deliver without an image. Assign the image of exactly this printing (same set, number and language) – the weekly sync keeps it. Never use a picture of a different printing.</p>
        <ThumbsForOldPhotos />
      </header>
      {err && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{err}</p>}

      {open ? (
        <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
          <button onClick={() => setOpen(null)} className="flex items-center gap-1 text-[13px] font-semibold text-link"><LuChevronLeft className="size-4" /> All sets</button>
          <h2 className="mt-2 text-[18px] font-bold">{displaySetName(open)} <span className="text-muted">({open.code ?? open.external_id} · {open.game} {open.region !== "global" ? `${open.region}/${open.lang}` : ""})</span></h2>
          <p className="text-[13px] text-muted"><Link to={`/karten/set/${open.set_id}`} className="text-link underline">Open the set page</Link> to compare numbers.</p>
          {cards && cards.length > 0 && (
            <div className="mt-4 rounded-[10px] border border-dashed border-line bg-sunken/50 p-4">
              <p className="text-[14px] font-bold">Upload many scans at once</p>
              <p className="mt-0.5 text-[12.5px] text-muted">Name each file with the card number, e.g. <code>{open.code ?? open.external_id}_083.jpg</code> or <code>083.jpg</code>. Only scans of exactly this set and language. You see every match before anything is uploaded.</p>
              <label className={cn(button({ variant: "outline", size: "sm" }), "mt-3 cursor-pointer")}>
                <LuUpload className="size-4" /> Choose scans
                <input type="file" accept={IMAGE_ACCEPT} multiple className="sr-only" onChange={(e) => e.target.files?.length && pickBatch(e.target.files)} />
              </label>
              {batch && (
                <div className="mt-3">
                  <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-[8px] border border-line bg-surface text-[13px]">
                    {batch.map((b, i) => (
                      <li key={i} className="flex justify-between gap-3 px-3 py-1.5">
                        <span className="truncate font-mono">{b.file.name}</span>
                        {b.card ? <span className="shrink-0 font-semibold text-ok">#{b.card.number} {displayCardName(b.card.name, dex, b.card.names)}</span> : <span className="shrink-0 font-semibold text-sale">no card with this number – skipped</span>}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button disabled={!!batchBusy || !batch.some((b) => b.card)} onClick={uploadBatch} className={button({ size: "sm" })}>
                      {batchBusy ? `Uploading ${batchBusy.done}/${batchBusy.total} …` : `Upload ${batch.filter((b) => b.card).length} matched scans`}
                    </button>
                    <button disabled={!!batchBusy} onClick={() => setBatch(null)} className={button({ variant: "ghost", size: "sm" })}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {!cards ? <div className="mt-4 h-40 animate-pulse rounded bg-sunken" /> : (
            <ul className="mt-4 divide-y divide-line">
              {cards.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13.5px]">
                  <span className="w-16 font-mono font-bold">#{c.number}</span>
                  <span className="min-w-[160px] flex-1 font-semibold">{displayCardName(c.name, dex, c.names)}</span>
                  {done.has(c.id) ? <span className="flex items-center gap-1 font-semibold text-ok"><LuCheck className="size-4" /> saved</span> : (
                    <>
                      <input value={url[c.id] ?? ""} onChange={(e) => setUrl((u) => ({ ...u, [c.id]: e.target.value }))} placeholder="https://… image link" aria-label={`Image link for #${c.number}`} className="h-9 min-w-[220px] flex-1 rounded-[8px] border border-line bg-surface px-2.5 text-[13px]" />
                      <button disabled={busy === c.id || !url[c.id]} onClick={() => save(c, url[c.id])} className={button({ size: "sm" })}>Save link</button>
                      <label className={cn(button({ variant: "outline", size: "sm" }), "cursor-pointer")}>
                        {busy === c.id ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuUpload className="size-4" />} Upload
                        <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(c, e.target.files[0])} />
                      </label>
                    </>
                  )}
                </li>
              ))}
              {!cards.length && <li className="py-6 text-center text-muted">All cards of this set have an image now.</li>}
            </ul>
          )}
        </section>
      ) : (
        <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
          <div className="flex flex-wrap items-center gap-3">
            <select value={game} onChange={(e) => setGame(e.target.value)} aria-label="Game" className="h-10 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]">
              <option value="all">All games</option>
              {games.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            {sets && <p className="text-[13.5px] text-muted">{totalMissing.toLocaleString("de")} cards without image in {list.length} sets</p>}
          </div>
          {!sets ? <div className="mt-4 h-40 animate-pulse rounded bg-sunken" /> : (
            <div className="-mx-5 mt-3 overflow-x-auto px-5">
              <table className="w-full min-w-[560px] border-separate border-spacing-0 text-left text-[13.5px]">
                <thead><tr className="text-[11px] uppercase tracking-wide text-faint">{["Set", "Game / region", "Missing", ""].map((h) => <th key={h} className="border-b border-line pb-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
                <tbody>
                  {list.slice(0, 300).map((s) => (
                    <tr key={s.set_id}>
                      <td className="border-b border-line py-2 pr-3"><b>{displaySetName(s)}</b> <span className="text-faint">{s.code ?? s.external_id}</span></td>
                      <td className="border-b border-line py-2 pr-3 text-muted">{s.game}{s.region !== "global" ? ` · ${s.region}/${s.lang}` : ""}</td>
                      <td className="border-b border-line py-2 pr-3"><b>{s.missing}</b> <span className="text-faint">of {s.total}</span></td>
                      <td className="border-b border-line py-2 text-right"><button onClick={() => setOpen(s)} className={button({ variant: "outline", size: "sm" })}>Fix</button></td>
                    </tr>
                  ))}
                  {!list.length && <tr><td colSpan={4} className="py-6 text-center text-muted">No missing images.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
