// Bulk product photos (owner, 29 Dec 2026): choose the photo folder once, the file names pick the products,
// the admin checks the list and uploads everything in one go. Only the product photos change – never price,
// stock, SKU or anything else. Products that already have photos are not ticked unless the admin ticks them.
import { useEffect, useMemo, useRef, useState } from "react";
import { LuFolderOpen, LuImagePlus, LuLoaderCircle, LuCheck, LuTriangleAlert, LuUpload } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { StateNotice } from "../../../components/ui/StateNotice";
import { cn } from "../../../lib/cn";
import { setSide, sideOf, uploadProductPhoto } from "../../../lib/productImages";
import { addPhotos, groupPhotos, matchPhoto, type MatchProduct, type PhotoGroup } from "./photoMatch";

const FIELDS = "id,sku,slug,kind,game,name_en,name_de,name_fr,set_name,card_number,card_language,product_language,grader,grade,images,card_id";
type Product = MatchProduct & { card_id: number | null };
type Row = PhotoGroup & {
  status: "ok" | "choose" | "none";
  candidates: Product[];
  productId: string | null;
  on: boolean;
  thumb: string | null;
  result?: "done" | "error";
  error?: string;
};

const label = (p: Product) =>
  [(p.name_en || p.name_de || p.name_fr || p.slug), p.set_name, p.card_number, p.card_language ?? p.product_language,
    p.kind === "graded" ? `${p.grader ?? ""} ${p.grade ?? ""}`.trim() : null, p.sku].filter(Boolean).join(" · ");
const isImage = (f: File) => /\.(webp|jpe?g|png|avif)$/i.test(f.name) && !f.name.startsWith(".");

async function loadProducts(): Promise<Product[]> {
  const out: Product[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase!.from("products").select(FIELDS).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as Product[]));
    if (!data || data.length < 1000) return out;
  }
}

export function BulkPhotos() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [files, setFiles] = useState<Map<string, File>>(new Map());
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [skuInput, setSkuInput] = useState<Record<string, string>>({});
  const folderRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!supabase) return setErr("Supabase is not configured.");
    loadProducts().then(setProducts, (e: Error) => setErr(e.message));
  }, []);
  // folder picker attribute (not in React's types)
  useEffect(() => { folderRef.current?.setAttribute("webkitdirectory", ""); }, []);
  // free the preview pictures
  useEffect(() => () => rows?.forEach((r) => r.thumb && URL.revokeObjectURL(r.thumb)), [rows]);

  const byId = useMemo(() => new Map((products ?? []).map((p) => [p.id, p])), [products]);
  const bySku = useMemo(() => new Map((products ?? []).filter((p) => p.sku).map((p) => [p.sku!.toLowerCase(), p])), [products]);

  const choose = (list: FileList | null) => {
    if (!list || !products) return;
    const all = [...list].filter(isImage).map((f) => ({ name: f.name, path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, size: f.size, file: f }));
    const { groups, unreadable: bad, pick } = groupPhotos(all);
    setFiles(new Map([...pick].map(([name, x]) => [name, x.file])));
    setUnreadable(bad);
    const next: Row[] = groups.map((g) => {
      const m = matchPhoto(g.info, products);
      const productId = m.product?.id ?? null;
      const first = pick.get(g.files[0].file);
      return { ...g, status: m.status, candidates: m.candidates as Product[], productId,
        on: m.status === "ok" && !!productId && !byId.get(productId)?.images?.length,
        thumb: first ? URL.createObjectURL(first.file) : null };
    });
    // two items pointing at the same product (e.g. Golduck and Psyduck blister → one "3 pack Blister"): admin decides
    const count = new Map<string, number>();
    for (const r of next) if (r.productId) count.set(r.productId, (count.get(r.productId) ?? 0) + 1);
    for (const r of next) if (r.productId && count.get(r.productId)! > 1) { r.status = "choose"; r.on = false; }
    setRows(next);
  };

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs?.map((r) => (r.key === key ? { ...r, ...p } : r)) ?? null);
  const setProduct = (r: Row, id: string | null) => patch(r.key, { productId: id, on: !!id && !byId.get(id)?.images?.length });
  const applySku = (r: Row) => {
    const p = bySku.get((skuInput[r.key] ?? "").trim().toLowerCase());
    if (!p) return patch(r.key, { error: "No product with this SKU." });
    patch(r.key, { candidates: [p, ...r.candidates.filter((c) => c.id !== p.id)], productId: p.id, on: !p.images?.length, error: undefined });
  };

  const todo = (rows ?? []).filter((r) => r.on && r.productId && r.result !== "done");
  const photoCount = todo.reduce((n, r) => n + r.files.length, 0);

  const upload = async () => {
    if (!supabase || !todo.length) return;
    let done = 0;
    setBusy({ done, total: photoCount });
    for (const r of todo) {
      try {
        const urls: { url: string; side: Row["files"][number]["side"] }[] = [];
        for (const f of r.files) {
          urls.push({ url: await uploadProductPhoto(files.get(f.file)!), side: f.side });
          setBusy({ done: ++done, total: photoCount });
        }
        // read the photos again right before saving, so nothing changed in the meantime is lost
        const { data, error } = await supabase.from("products").select("images,kind,card_id").eq("id", r.productId!).single();
        if (error) throw new Error(error.message);
        const cur = data as { images: string[] | null; kind: string; card_id: number | null };
        const images = addPhotos(cur.images ?? [], urls, cur.kind === "single", setSide, sideOf);
        const { error: e2 } = await supabase.from("products").update({ images }).eq("id", r.productId!);
        if (e2) throw new Error(e2.message);
        patch(r.key, { result: "done", on: false, error: undefined });
        setProducts((ps) => ps?.map((p) => (p.id === r.productId ? { ...p, images } : p)) ?? null);
      } catch (e) {
        patch(r.key, { result: "error", error: e instanceof Error ? e.message : String(e) });
      }
    }
    setBusy(null);
  };

  if (err) return <StateNotice kind="error" title="Could not load the products" text={err} />;
  const counts = { ok: 0, choose: 0, none: 0 };
  for (const r of rows ?? []) counts[r.status]++;

  return (
    <div className="space-y-4">
      <div className="rounded-[10px] border border-line bg-surface p-4 text-[13.5px]">
        <p className="text-ink">Choose the folder with your product photos. The file names say which product a photo belongs to, e.g.
          <span className="font-mono text-[12.5px] text-muted"> Mew ex - 30th Celebration - 129-103 - Japanese - Front.webp</span>.</p>
        <p className="mt-1 text-muted">Unzip the zip file first. If the same photo is in several folders (High Quality, Website, Thumbnails), the biggest one is used.
          Only the photos of the products change – prices, stock and SKUs stay as they are.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input ref={folderRef} type="file" multiple hidden onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />
          <input ref={filesRef} type="file" multiple hidden accept="image/webp,image/jpeg,image/png,image/avif" onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />
          <button disabled={!products || !!busy} onClick={() => folderRef.current?.click()} className={button({ size: "sm" })}>
            {products ? <LuFolderOpen className="size-4" /> : <LuLoaderCircle className="size-4 animate-spin" />}Choose folder</button>
          <button disabled={!products || !!busy} onClick={() => filesRef.current?.click()} className={button({ variant: "outline", size: "sm" })}>
            <LuImagePlus className="size-4" />Choose photos</button>
          {!products && <span className="self-center text-muted">Loading products…</span>}
        </div>
      </div>

      {rows && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px]" aria-live="polite">
            <span><b className="text-ok">{counts.ok}</b> found</span>
            <span><b className="text-low">{counts.choose}</b> please check</span>
            <span><b className="text-muted">{counts.none}</b> not in the shop</span>
            {unreadable.length > 0 && <span className="text-muted" title={unreadable.join("\n")}>{unreadable.length} file names not readable</span>}
            <button disabled={!todo.length || !!busy} onClick={() => void upload()} className={cn(button({ size: "sm" }), "ml-auto")}>
              {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuUpload className="size-4" />}
              {busy ? `Uploading ${busy.done}/${busy.total} photos…` : `Upload ${photoCount} photos to ${todo.length} products`}</button>
          </div>

          <ul className="divide-y divide-line rounded-[10px] border border-line bg-surface">
            {rows.map((r) => {
              const p = r.productId ? byId.get(r.productId) : null;
              const has = p?.images?.length ?? 0;
              const sides = r.files.map((f) => (f.side === "view" ? "V" : f.side === "front" ? "F" : "B")).join(" ");
              return (
                <li key={r.key} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-[13px]">
                  <input type="checkbox" aria-label={`Upload photos of ${r.info.name}`} className="size-4 accent-[var(--color-brand)]"
                    checked={r.on} disabled={!r.productId || r.result === "done" || !!busy} onChange={(e) => patch(r.key, { on: e.target.checked })} />
                  {r.thumb ? <img src={r.thumb} alt="" className="h-12 w-16 rounded-[6px] bg-sunken object-contain" /> : <span className="h-12 w-16 rounded-[6px] bg-sunken" />}
                  <div className="min-w-[14rem] flex-1">
                    <p className="font-semibold text-ink">{r.info.name}</p>
                    <p className="text-muted">{[r.info.set, r.info.number, r.info.lang, r.info.grader && `${r.info.grader} ${r.info.grade}`, ...r.info.extras.filter((e) => !/\d/.test(e))].filter(Boolean).join(" · ")}
                      <span className="ml-2 font-mono text-[11.5px]" title="F = front, B = back, V = view">{r.files.length} photo{r.files.length > 1 ? "s" : ""}: {sides}</span></p>
                  </div>
                  <div className="flex min-w-[18rem] flex-[1.3] flex-col gap-1">
                    {r.candidates.length > 0 && (
                      <select aria-label={`Product for ${r.info.name}`} value={r.productId ?? ""} disabled={r.result === "done" || !!busy}
                        onChange={(e) => setProduct(r, e.target.value || null)}
                        className="h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[13px]">
                        <option value="">— Skip —</option>
                        {r.candidates.map((c) => <option key={c.id} value={c.id}>{label(c)}{c.images?.length ? ` (has ${c.images.length} photos)` : ""}</option>)}
                      </select>
                    )}
                    {(r.status === "none" || !r.productId) && r.result !== "done" && (
                      <div className="flex gap-1.5">
                        <input aria-label={`SKU for ${r.info.name}`} placeholder="Or type the SKU" value={skuInput[r.key] ?? ""} disabled={!!busy}
                          onChange={(e) => setSkuInput((s) => ({ ...s, [r.key]: e.target.value }))} onKeyDown={(e) => e.key === "Enter" && applySku(r)}
                          className="h-9 min-w-0 flex-1 rounded-[8px] border border-line bg-surface px-2 font-mono text-[12.5px]" />
                        <button onClick={() => applySku(r)} disabled={!!busy} className={button({ variant: "outline", size: "sm" })}>Use</button>
                      </div>
                    )}
                  </div>
                  <span className="w-36 text-right">
                    {r.result === "done" ? <span className="inline-flex items-center gap-1 font-semibold text-ok"><LuCheck className="size-4" />Uploaded</span>
                      : r.error ? <span className="inline-flex items-center gap-1 text-sale"><LuTriangleAlert className="size-4 shrink-0" />{r.error}</span>
                      : !r.productId ? <span className="text-muted">{r.status === "none" ? "Not in the shop" : "Please choose"}</span>
                      : has ? <span className="text-low">Has {has} photo{has > 1 ? "s" : ""} – new ones are added after</span>
                      : r.status === "choose" ? <span className="text-low">Please check</span>
                      : <span className="text-ok">Found</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
