import { navigate, useLocation } from "../../lib/router";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { LuPlus, LuSearch, LuX, LuTrash2, LuLoaderCircle, LuUpload, LuArrowLeft, LuArrowRight, LuDatabase, LuTriangleAlert, LuCheck } from "react-icons/lu";
import { supabase } from "../../lib/supabase";
import { addThumbFromMain, frontBack, hasThumb, imageFiles, mainOf, makeMainPhoto, setSide, sideOf, ownThumbOf, removePhoto, reorderPhotos, thumbOf, thumbSource as thumbSourceOf, uploadProductPhoto, uploadThumbOnly, thumbnailFromPhoto, thumbnailFromUpload } from "../../lib/productImages";
import { CardImage } from "../../components/ui/CardImage";
import { button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { displaySetName, displayCardName } from "../../lib/displayName";
import { rarityLabel } from "../../data/jpEras";
import { matchesSearch, ilikeOr } from "../../shared/searchText.mjs";

export type Row = Record<string, unknown>;
export type FieldType = "text" | "textarea" | "number" | "money" | "select" | "checkbox" | "date" | "datetime" | "list" | "tags" | "images" | "image" | "readonly" | "custom";

export type Field = {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  help?: string;
  options?: { value: string; label: string }[];
  wide?: boolean;
  /** For type "custom": renders its own editor. */
  render?: (row: Row, set: (patch: Row) => void) => ReactNode;
  showIf?: (row: Row) => boolean;
  /** Text fields: id of a <datalist> with suggestions. */
  list?: string;
};

export type Resource = {
  table: string;
  title: string;
  pk?: string;
  select?: string;
  order: { column: string; ascending?: boolean };
  searchColumns?: string[];
  columns: { key: string; label: string; render?: (r: Row) => ReactNode }[];
  fields: Field[];
  defaults?: Row;
  beforeSave?: (r: Row) => Row;
  canCreate?: boolean;
  canDelete?: boolean;
  note?: string;
  /** Big tables: search, filters, sorting and pages run in the database (50 rows per page). */
  server?: {
    filters: ServerFilter[];
    sorts: { value: string; label: string; column: string; ascending: boolean }[];
    /** Columns searched with "contains" (case-insensitive). */
    search: string[];
  };
};

export type ServerFilter = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  /** Default: column = value. Custom: e.g. stock ranges. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apply?: (q: any, value: string) => any;
};

const PAGE = 50;

const input = "h-10 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";

/** Columns the database fills in itself (generated columns) – never sent on insert/update. */
const DB_FILLED = ["search_text", "alias_norm", "diff"];

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);

/**
 * Pictures of a product. Drop photos on the box, paste them (Ctrl+V) or click to choose.
 * The owner decides what each photo is for (22 Dec 2026):
 *  • "Main picture" – the big picture on the product page (= the first photo; "Make main picture" moves one there);
 *  • "Thumbnail" – the small picture in lists, search, cart and the hover preview: the main picture's own,
 *    another photo's ("Use as thumbnail") or a separate upload ("Upload own thumbnail").
 * Changing the main picture keeps the chosen thumbnail.
 */
function ImagesEditor({ value, onChange, single, row }: { value: string[]; onChange: (v: string[]) => void; single?: boolean; row?: Row }) {
  // Single card linked to the card database: the shop thumbnail is the card's picture unless an own one is chosen,
  // and the photos are the front / back of this copy (behind the camera icon; owner, 22 Dec 2026).
  const linkedCardId = row && row.kind === "single" && row.card_id ? Number(row.card_id) : null;
  const [cardPic, setCardPic] = useState<string | null>(null);
  useEffect(() => {
    setCardPic(null);
    if (!linkedCardId || !supabase) return;
    let alive = true;
    void supabase.from("tcg_cards").select("image_small,image_large").eq("id", linkedCardId).maybeSingle().then(({ data }) => {
      const d = data as { image_small: string | null; image_large: string | null } | null;
      if (alive) setCardPic(d?.image_small ?? d?.image_large ?? null);
    });
    return () => { alive = false; };
  }, [linkedCardId]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [url, setUrl] = useState("");
  const [over, setOver] = useState(false);
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErr("");
    try { await fn(); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    setBusy("");
  };
  const add = (files: File[]) => files.length && run(`Uploading ${files.length} picture(s)…`, async () => {
    const urls: string[] = [];
    for (const f of single ? files.slice(0, 1) : files) urls.push(await uploadProductPhoto(f));
    onChange(single ? urls : [...value, ...urls]);
  });

  const thumbSource = thumbSourceOf(value);
  const move = (i: number, d: number) => { const n = [...value]; [n[i], n[i + d]] = [n[i + d], n[i]]; onChange(reorderPhotos(value, n)); };
  const makeMain = (i: number) => onChange(makeMainPhoto(value, i));
  const remove = (i: number) => onChange(removePhoto(value, i));
  const useAsThumb = (i: number) => onChange(thumbnailFromPhoto(value, i));
  const uploadThumb = (f: File) => run("Saving thumbnail…", async () => { const ref = await uploadThumbOnly(f); onChange(thumbnailFromUpload(value, ref)); });

  const tag = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold";
  const action = "rounded px-1.5 py-0.5 text-left font-semibold text-link hover:bg-surface";
  const canAdd = !single || value.length === 0;
  return (
    <div onPaste={(e) => { const f = imageFiles(e.clipboardData.files); if (f.length && canAdd) { e.preventDefault(); void add(f); } }}>
      {linkedCardId && (
        /* Single card: thumbnail = linked card picture (default) or an own picture */
        <div className="mb-3 rounded-[10px] border border-line bg-surface p-3 text-[12px]">
          <p className="font-semibold">Thumbnail in the shop <span className="font-normal text-faint">(lists, search, cart)</span></p>
          <div className="mt-2 flex flex-wrap items-start gap-3" role="radiogroup" aria-label="Thumbnail">
            {[
              { key: "card", on: thumbSource !== "own", label: "Linked card picture", pic: cardPic, pick: () => value.length && useAsThumb(0) },
              { key: "own", on: thumbSource === "own", label: "Own picture", pic: thumbSource === "own" ? thumbOf(value[0]) : null, pick: undefined },
            ].map((o) => (
              <div key={o.key} className={cn("w-32 rounded-[8px] border-2 p-1.5", o.on ? "border-brand" : "border-line")}>
                <CardImage src={o.pic} alt="" label={o.key === "own" && !o.pic ? "none yet" : undefined} className="aspect-[63/88] w-full rounded-[4px] bg-sunken" />
                {o.pick ? (
                  <button type="button" role="radio" aria-checked={o.on} onClick={o.pick} className="mt-1 flex w-full items-center gap-1 font-semibold">
                    {o.on && <LuCheck className="size-3.5 text-link" />}{o.label}
                  </button>
                ) : (
                  <label role="radio" aria-checked={o.on} className={cn("mt-1 flex items-center gap-1 font-semibold", value.length ? "cursor-pointer" : "cursor-not-allowed opacity-60")}>
                    {o.on && <LuCheck className="size-3.5 text-link" />}{o.on ? "Own picture · change…" : "Upload own picture…"}
                    <input type="file" accept="image/*" disabled={!value.length} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadThumb(f); }} />
                  </label>
                )}
              </div>
            ))}
          </div>
          {!value.length && <p className="mt-2 text-faint">Add the photos of this copy first – then an own picture can be chosen.</p>}
        </div>
      )}
      {value.length > 0 && !single && !linkedCardId && (
        /* What the shop shows: the main picture + the thumbnail, side by side */
        <div className="mb-3 flex flex-wrap items-end gap-4 rounded-[10px] border border-line bg-surface p-3 text-[12px]">
          <figure className="w-28">
            <CardImage src={ownThumbOf(value[0])} hiSrc={mainOf(value[0])} alt="" className="aspect-square w-full rounded-[6px] bg-sunken" />
            <figcaption className="mt-1 font-semibold">Main picture</figcaption>
            <span className="text-faint">product page</span>
          </figure>
          <figure className="w-20">
            <CardImage src={thumbOf(value[0])} alt="" className="aspect-square w-full rounded-[6px] bg-sunken" />
            <figcaption className="mt-1 font-semibold">Thumbnail</figcaption>
            <span className="text-faint">{thumbSource === "own" ? "own upload" : thumbSource === 0 ? "from main picture" : `from picture ${thumbSource + 1}`}</span>
          </figure>
          <div className="flex flex-col gap-1">
            <label className={cn(action, "cursor-pointer")}>
              Upload own thumbnail…
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadThumb(f); }} />
            </label>
            {thumbSource !== 0 && <button type="button" onClick={() => useAsThumb(0)} className={action}>Use the main picture's thumbnail</button>}
            {!hasThumb(value[0]) && value[0].includes("/product-images/") && (
              <button type="button" onClick={() => void run("Making thumbnail…", async () => { const first = await addThumbFromMain(value[0]); onChange([first, ...value.slice(1)]); })} className={action}>Make small version of the main picture</button>
            )}
            <span className="max-w-[260px] text-faint">Thumbnail = lists, search, cart and the photo preview in the shop.</span>
          </div>
        </div>
      )}
      <ul className="flex flex-wrap gap-3">
        {value.map((src, i) => (
          <li key={src + i} className={cn("w-[176px] rounded-[10px] border bg-sunken p-2 text-[11.5px]", i === 0 ? "border-brand/50" : "border-line")}>
            <CardImage src={ownThumbOf(src)} hiSrc={mainOf(src)} alt="" className="aspect-square w-full rounded-[6px] bg-surface" />
            <p className="mt-1 text-faint">Picture {i + 1}</p>
            {linkedCardId && (
              <div className="mt-1 flex gap-1" role="group" aria-label={`Picture ${i + 1}: side`}>
                {(["f", "b"] as const).map((sd) => {
                  const on = sideOf(src) === sd || (sd === "f" && !sideOf(src) && frontBack(value).front === src);
                  return (
                    <button key={sd} type="button" aria-pressed={on} onClick={() => onChange(setSide(value, i, on && sideOf(src) === sd ? null : sd))}
                      className={cn(tag, on ? "bg-brand text-on-brand" : "border border-line text-muted hover:border-brand/50 hover:text-link")}>
                      {on && <LuCheck className="size-3" />}{sd === "f" ? "Front" : "Back"}
                    </button>
                  );
                })}
              </div>
            )}
            {!single && !linkedCardId && (
              <div className="mt-1 flex min-h-[22px] flex-wrap gap-1">
                {i === 0 && <span className={cn(tag, "bg-brand text-on-brand")}><LuCheck className="size-3" />Main picture</span>}
                {thumbSource === i && <span className={cn(tag, "bg-tint text-tint-ink")}><LuCheck className="size-3" />Thumbnail</span>}
              </div>
            )}
            {!single && !linkedCardId && (
              <div className="mt-1 flex flex-col items-start">
                {i !== 0 && <button type="button" onClick={() => makeMain(i)} className={action}>Make main picture</button>}
                {thumbSource !== i && <button type="button" onClick={() => useAsThumb(i)} className={action}>Use as thumbnail</button>}
              </div>
            )}
            <div className="mt-1 flex items-center">
              <span className="ml-auto flex">
                <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="grid size-6 place-items-center rounded hover:bg-surface disabled:opacity-30" aria-label="Move left"><LuArrowLeft className="size-3.5" /></button>
                <button type="button" onClick={() => remove(i)} className="grid size-6 place-items-center rounded text-sale hover:bg-surface" aria-label="Remove"><LuX className="size-3.5" /></button>
                <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} className="grid size-6 place-items-center rounded hover:bg-surface disabled:opacity-30" aria-label="Move right"><LuArrowRight className="size-3.5" /></button>
              </span>
            </div>
          </li>
        ))}
      </ul>
      {canAdd && (
        <label
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void add(imageFiles(e.dataTransfer.files)); }}
          className={cn("mt-2 flex cursor-pointer flex-col items-center gap-1 rounded-[10px] border-2 border-dashed px-4 py-5 text-center text-[13px] transition", over ? "border-brand bg-tint" : "border-line hover:border-brand/50")}
        >
          {busy ? <LuLoaderCircle className="size-5 animate-spin" /> : <LuUpload className="size-5 text-link" />}
          <span className="font-semibold">{busy || (single ? "Drop a picture here, paste it (Ctrl+V) or click" : "Drop photos here, paste them (Ctrl+V) or click to choose")}</span>
          <span className="text-faint">A thumbnail is made automatically. You can choose the main picture and the thumbnail above.</span>
          <input type="file" accept="image/*" multiple={!single} className="sr-only" onChange={(e) => { void add(imageFiles(e.target.files)); e.target.value = ""; }} />
        </label>
      )}
      {canAdd && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="…or paste an image URL" className={cn(input, "h-9 w-64")} />
          <button type="button" disabled={!/^https?:\/\//.test(url)} onClick={() => { onChange(single ? [url] : [...value, url]); setUrl(""); }} className={button({ variant: "outline", size: "sm" })}>Add</button>
        </div>
      )}
      {busy && value.length > 0 && !canAdd && <p className="mt-1 text-[12px] text-muted">{busy}</p>}
      {err && <p className="mt-1 text-[12px] text-sale">{err}</p>}
    </div>
  );
}

function FieldEditor({ f, row, set }: { f: Field; row: Row; set: (patch: Row) => void }) {
  const v = row[f.key];
  switch (f.type) {
    case "textarea":
      return <textarea rows={5} value={(v as string) ?? ""} onChange={(e) => set({ [f.key]: e.target.value })} className={cn(input, "h-auto py-2")} />;
    case "number":
      return <input type="number" value={v == null ? "" : String(v)} onChange={(e) => set({ [f.key]: e.target.value === "" ? null : Number(e.target.value) })} className={input} />;
    case "money":
      return (
        <div className="relative">
          <input type="number" step="0.01" min="0" value={v == null ? "" : (Number(v) / 100).toFixed(2)} onChange={(e) => set({ [f.key]: e.target.value === "" ? null : Math.round(Number(e.target.value) * 100) })} className={cn(input, "pr-8")} />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-faint">€</span>
        </div>
      );
    case "select":
      return (
        <select value={(v as string) ?? ""} onChange={(e) => set({ [f.key]: e.target.value || null })} className={input}>
          {!f.required && <option value="">—</option>}
          {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    case "checkbox":
      return <input type="checkbox" checked={!!v} onChange={(e) => set({ [f.key]: e.target.checked })} className="size-5 accent-brand" />;
    case "date":
      return <input type="date" value={(v as string)?.slice(0, 10) ?? ""} onChange={(e) => set({ [f.key]: e.target.value || null })} className={input} />;
    case "datetime": {
      const local = v ? new Date(v as string) : null;
      const str = local ? new Date(local.getTime() - local.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
      return <input type="datetime-local" value={str} onChange={(e) => set({ [f.key]: e.target.value ? new Date(e.target.value).toISOString() : null })} className={input} />;
    }
    case "list":
      return <textarea rows={4} value={((v as string[]) ?? []).join("\n")} onChange={(e) => set({ [f.key]: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} placeholder="One per line" className={cn(input, "h-auto py-2")} />;
    case "tags":
      return <input value={((v as string[]) ?? []).join(", ")} onChange={(e) => set({ [f.key]: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} placeholder="comma, separated" className={input} />;
    case "images":
      return <ImagesEditor value={(v as string[]) ?? []} onChange={(n) => set({ [f.key]: n })} row={row} />;
    case "image":
      return <ImagesEditor single value={v ? [v as string] : []} onChange={(n) => set({ [f.key]: n[0] ?? null })} />;
    case "readonly":
      return <div className="rounded-[8px] bg-sunken px-3 py-2 text-[13.5px]">{typeof v === "object" && v ? <pre className="whitespace-pre-wrap font-sans">{JSON.stringify(v, null, 2)}</pre> : String(v ?? "—")}</div>;
    case "custom":
      return <>{f.render?.(row, set)}</>;
    default:
      return <input list={f.list} value={(v as string) ?? ""} onChange={(e) => set({ [f.key]: e.target.value })} className={input} />;
  }
}

export function AdminTable({ res }: { res: Resource }) {
  const pk = res.pk ?? "id";
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);

  // Server mode state (kept for this browser tab so filters survive opening a product and coming back).
  const stateKey = `noc-admin-${res.table}`;
  const saved = useMemo(() => { try { return JSON.parse(sessionStorage.getItem(stateKey) ?? "null") as { f: Record<string, string>; sort: string; q: string } | null; } catch { return null; } }, [stateKey]);
  const [filters, setFilters] = useState<Record<string, string>>(saved?.f ?? {});
  const [sort, setSort] = useState(saved?.sort ?? res.server?.sorts[0]?.value ?? "");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [sq, setSq] = useState(saved?.q ?? ""); // debounced search for server mode
  useEffect(() => { if (saved?.q) setQ(saved.q); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!res.server) return; const h = window.setTimeout(() => setSq(q.trim()), 300); return () => window.clearTimeout(h); }, [q, res.server]);
  useEffect(() => { if (res.server) try { sessionStorage.setItem(stateKey, JSON.stringify({ f: filters, sort, q: sq })); } catch { /* ignore */ } }, [filters, sort, sq, res.server, stateKey]);
  useEffect(() => setPage(0), [filters, sort, sq]);

  const load = useCallback(async () => {
    if (!supabase) return;
    setErr("");
    if (res.server) {
      const srv = res.server;
      let query = supabase.from(res.table).select(res.select ?? "*", { count: "exact" });
      // products: merged copies ("…~dup-…", hidden, stock 0) are history only – not listed
      if (res.table === "products") query = query.or("sku.is.null,sku.not.like.*~dup-*"); // keeps products without SKU
      for (const f of srv.filters) {
        const v = filters[f.key];
        if (!v) continue;
        query = f.apply ? f.apply(query, v) : query.eq(f.key, v);
      }
      if (sq) {
        const term = sq.replace(/[%,()*]/g, " ").trim();
        if (term) query = query.or(ilikeOr(srv.search, term));
      }
      const so = srv.sorts.find((x) => x.value === sort) ?? srv.sorts[0];
      if (so) query = query.order(so.column, { ascending: so.ascending, nullsFirst: false });
      const { data, error, count } = await query.order(pk, { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) setErr(error.message);
      else { setRows(data as unknown as Row[]); setTotal(count ?? 0); }
      return;
    }
    const { data, error } = await supabase.from(res.table).select(res.select ?? "*").order(res.order.column, { ascending: res.order.ascending ?? false }).limit(1000);
    if (error) setErr(error.message);
    else setRows(data as unknown as Row[]);
  }, [res, filters, sort, sq, page, pk]);
  useEffect(() => {
    setRows(null);
    setEdit(null);
    load();
  }, [load]);
  // Deep link from other admin pages: ?open=<id> opens that row; ?back=… returns there after saving.
  const { query } = useLocation();
  const openId = query.get("open");
  const back = query.get("back");
  useEffect(() => {
    if (!openId || !rows) return;
    const r = rows.find((x) => String(x[pk]) === openId);
    if (r) { setIsNew(false); setEdit({ ...r }); return; }
    // Not among the first 1000 rows – load just this one.
    supabase?.from(res.table).select(res.select ?? "*").eq(pk, openId).maybeSingle().then(({ data }) => {
      if (data) { setIsNew(false); setEdit({ ...(data as unknown as Row) }); }
    });
  }, [openId, rows, pk, res]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (res.server) return rows ?? [];
    if (!rows || !s) return rows ?? [];
    return rows.filter((r) => (res.searchColumns ?? res.columns.map((c) => c.key)).some((k) => matchesSearch(String(r[k] ?? ""), s)));
  }, [rows, q, res]);

  const save = async () => {
    if (!supabase || !edit) return;
    const missing = res.fields.filter((f) => f.required && (f.showIf?.(edit) ?? true) && (edit[f.key] == null || edit[f.key] === ""));
    if (missing.length) return setSaveErr(`Please fill in: ${missing.map((f) => f.label).join(", ")}`);
    setSaving(true);
    setSaveErr("");
    const payload = res.beforeSave ? res.beforeSave({ ...edit }) : { ...edit };
    // Only send real, writable columns of this table (embedded/joined values stay out).
    // beforeSave returns the whole row – only the keys it ADDS or CHANGES count as extra columns; otherwise every
    // loaded column was sent back, incl. generated ones (bug 22 Dec 2026: 'column "search_text" can only be updated to DEFAULT').
    const computed = Object.keys(payload).filter((k) => !(k in edit) || payload[k] !== edit[k]);
    const allowed = new Set([pk, ...res.fields.filter((f) => f.type !== "readonly" && f.type !== "custom").map((f) => f.key), ...Object.keys(res.defaults ?? {}), ...computed]);
    for (const k of DB_FILLED) allowed.delete(k);
    // The key itself is only sent for new rows that bring their own key (identity keys refuse any value on update).
    const clean = Object.fromEntries(Object.entries(payload).filter(([k, v]) => allowed.has(k) && !(k === pk && (!isNew || v == null || v === ""))));
    const { error } = isNew
      ? await supabase.from(res.table).insert(clean)
      : await supabase.from(res.table).update(clean).eq(pk, edit[pk] as string);
    setSaving(false);
    if (error) return setSaveErr(error.code === "23505" ? "This already exists (duplicate slug/code)." : error.message);
    setEdit(null);
    if (back?.startsWith("/admin")) return navigate(back);
    load();
  };

  const remove = async () => {
    if (!supabase || !edit) return;
    const { error } = await supabase.from(res.table).delete().eq(pk, edit[pk] as string);
    setConfirmDel(false);
    if (error) return setSaveErr(error.message);
    setEdit(null);
    load();
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-extrabold tracking-tight">{res.title}</h1>
        <div className="flex gap-2">
          <label className="relative">
            <span className="sr-only">Search</span>
            <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={res.server ? "Name, SKU, set, number…" : "Search…"} className={cn(input, res.server ? "w-72 pl-9" : "w-56 pl-9")} />
          </label>
          {res.canCreate !== false && (
            <button onClick={() => { setEdit({ ...(res.defaults ?? {}) }); setIsNew(true); setSaveErr(""); }} className={button({ size: "sm" })}>
              <LuPlus className="size-4" /> New
            </button>
          )}
        </div>
      </div>
      {res.note && <p className="mt-2 text-[13px] text-muted">{res.note}</p>}
      {res.server && (
        <div className="mt-4 flex flex-wrap items-end gap-2 rounded-tile border border-line bg-surface p-3">
          {res.server.filters.map((f) => (
            <label key={f.key} className="text-[12px] font-semibold text-muted">
              {f.label}
              <select value={filters[f.key] ?? ""} onChange={(e) => setFilters((x) => ({ ...x, [f.key]: e.target.value }))}
                className={cn("mt-1 block h-9 min-w-[120px] rounded-[8px] border bg-surface px-2 text-[13px] font-normal text-ink", filters[f.key] ? "border-brand" : "border-line")}>
                <option value="">All</option>
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          ))}
          <label className="text-[12px] font-semibold text-muted">
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="mt-1 block h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px] font-normal text-ink">
              {res.server.sorts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          {(Object.values(filters).some(Boolean) || q) && (
            <button onClick={() => { setFilters({}); setQ(""); }} className={cn(button({ variant: "ghost", size: "sm" }), "h-9")}>Reset filters</button>
          )}
          <span className="ml-auto self-center text-[13px] text-muted">{rows ? `${total.toLocaleString("de-DE")} found` : "…"}</span>
        </div>
      )}

      {err && <p className="mt-4 flex items-center gap-2 rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] text-sale"><LuTriangleAlert className="size-4" /> {err}</p>}
      {!rows && !err && <div className="mt-4 h-40 animate-pulse rounded-tile bg-sunken" />}
      {rows && (
        <div className="mt-4 overflow-x-auto rounded-tile border border-line bg-surface">
          <table className="w-full text-left text-[13.5px]">
            <thead className="bg-sunken text-[12px] uppercase tracking-wide text-muted">
              <tr>{res.columns.map((c) => <th key={c.key} className="px-3 py-2.5 font-semibold">{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={String(r[pk])} onClick={() => { setEdit({ ...r }); setIsNew(false); setSaveErr(""); }} className="cursor-pointer border-t border-line hover:bg-tint/40">
                  {res.columns.map((c) => <td key={c.key} className="px-3 py-2.5 align-middle">{c.render ? c.render(r) : String(r[c.key] ?? "—")}</td>)}
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={res.columns.length} className="px-3 py-10 text-center text-muted">{res.server && (q || Object.values(filters).some(Boolean)) ? "Nothing matches these filters." : "No entries yet."}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {res.server && rows && total > PAGE && (
        <div className="mt-3 flex items-center justify-center gap-2 text-[13px]">
          <button disabled={page === 0} onClick={() => setPage(page - 1)} className={button({ variant: "outline", size: "sm" })}>Previous</button>
          <span className="text-muted">Page {page + 1} of {Math.ceil(total / PAGE)}</span>
          <button disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)} className={button({ variant: "outline", size: "sm" })}>Next</button>
        </div>
      )}

      {edit && (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={res.title}>
          <div className="absolute inset-0 bg-night/50" onClick={() => setEdit(null)} />
          <div className="absolute inset-y-0 right-0 flex w-full max-w-2xl flex-col bg-surface shadow-pop">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <h2 className="text-[18px] font-bold">{isNew ? `New – ${res.title}` : `Edit – ${res.title}`}</h2>
              <button onClick={() => setEdit(null)} aria-label="Close" className="grid size-9 place-items-center rounded-lg hover:bg-sunken"><LuX className="size-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {res.fields.filter((f) => f.showIf?.(edit) ?? true).map((f) => (
                  <label key={f.key} className={cn("block", (f.wide || ["textarea", "list", "images", "custom", "readonly"].includes(f.type)) && "sm:col-span-2", f.type === "checkbox" && "flex items-center gap-2.5 self-end")}>
                    <span className={cn("block text-[13px] font-semibold", f.type !== "checkbox" && "mb-1")}>{f.label}{f.required && <span className="text-link"> *</span>}</span>
                    <FieldEditor f={f} row={edit} set={(patch) => setEdit((e) => ({ ...e!, ...patch }))} />
                    {f.help && <span className="mt-1 block text-[12px] text-faint">{f.help}</span>}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 border-t border-line px-5 py-3">
              {saveErr && <p className="mr-auto text-[13px] text-sale">{saveErr}</p>}
              {!isNew && res.canDelete !== false && (
                confirmDel ? (
                  <span className="mr-auto flex items-center gap-2 text-[13px]">
                    Delete permanently?
                    <button onClick={remove} className={cn(button({ size: "sm" }), "bg-sale hover:bg-sale")}>Yes, delete</button>
                    <button onClick={() => setConfirmDel(false)} className={button({ variant: "outline", size: "sm" })}>Cancel</button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmDel(true)} className={cn(button({ variant: "ghost", size: "sm" }), "mr-auto text-sale")}><LuTrash2 className="size-4" /> Delete</button>
                )
              )}
              <button onClick={() => setEdit(null)} className={button({ variant: "outline", size: "sm" })}>Cancel</button>
              <button onClick={save} disabled={saving} className={button({ size: "sm" })}>{saving && <LuLoaderCircle className="size-4 animate-spin" />} Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Product helper: pick a card from the Kartendatenbank and copy its data. */
export function CardLookup({ onPick }: { onPick: (c: Row) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const search = async () => {
    if (!supabase || q.trim().length < 2) return;
    setBusy(true);
    const { data } = await supabase
      .from("tcg_card_list")
      .select("id,game,name,names,number,rarity,image_large,image_small,set_id")
      .or(ilikeOr(["name"], q))
      .in("game", ["pokemon", "onepiece", "magic", "yugioh"])
      .limit(30);
    const rows = (data ?? []) as Row[];
    const setIds = [...new Set(rows.map((r) => r.set_id))];
    const { data: sets } = setIds.length ? await supabase.from("tcg_sets").select("id,name,name_noctaris,names,code,external_id,lang,region").in("id", setIds) : { data: [] };
    const setMap = new Map((sets ?? []).map((s) => [s.id, s]));
    setResults(rows.map((r) => ({ ...r, set: setMap.get(r.set_id as number) })));
    setBusy(false);
  };
  return (
    <div className="rounded-[10px] border border-dashed border-brand/40 bg-tint/40 p-3">
      <p className="flex items-center gap-1.5 text-[13px] font-semibold"><LuDatabase className="size-4 text-link" /> Fill from Kartendatenbank (single cards)</p>
      <div className="mt-2 flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), search())} placeholder="Card name, e.g. Charizard ex" className={input} />
        <button type="button" onClick={search} className={button({ variant: "outline", size: "sm" })}>{busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuSearch className="size-4" />}</button>
      </div>
      {results.length > 0 && (
        <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto">
          {results.map((r) => {
            const set = r.set as { name: string; name_noctaris: string | null; names: Record<string, string> | null; code: string | null; external_id: string; lang: string; region: string } | undefined;
            return (
              <li key={String(r.id)}>
                <button type="button" onClick={() => { onPick(r); setResults([]); }} className="flex w-full items-center gap-3 rounded-[8px] bg-surface p-1.5 text-left hover:ring-2 hover:ring-brand/30">
                  <CardImage src={r.image_small as string} alt="" fit="cover" className="aspect-[63/88] w-10 rounded" />
                  <span className="min-w-0 text-[12.5px]">
                    <b className="block truncate">{displayCardName(String(r.name), undefined, r.names as Record<string, string> | null)} #{String(r.number ?? "")}</b>
                    <span className="text-muted">{displaySetName(set)} · {String(r.game)}{set?.region === "as" ? ` · ${set.lang}` : ""} · {rarityLabel(r.rarity as string | null)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
