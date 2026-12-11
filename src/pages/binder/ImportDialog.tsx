// "Import card list": PDF / Excel / CSV → matched cards → review → one safe save.
// Nothing in the binder changes before "Import"; the save is one database transaction (all or nothing).
import { useMemo, useRef, useState } from "react";
import { LuCheck, LuCircleAlert, LuDownload, LuFileUp, LuLoaderCircle, LuRefreshCw, LuUpload, LuX } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { cn } from "../../lib/cn";
import { formatMoney } from "../../lib/format";
import { button } from "../../components/ui/Button";
import { CardImage } from "../../components/ui/CardImage";
import { CURRENCIES, fetchSets3, maxCapacity, newUid, variantsOf, type Currency, type Draft, type Limits, type SetRow3, type Slot } from "../../data/binder3";
import * as Ops from "../../data/binderOps";
import { usePokedex } from "../../data/pokedex";
import { rarityLabel } from "../../data/jpEras";
import { Dialog } from "./ui";
import { displaySetName, displayCardName } from "../../lib/displayName";
import {
  FIELDS, REQUIRED, buildRows, errorReport, findHeader, markDuplicates, matchRows, parseNumber, readListFile,
  type Field, type ImportRow, type Mapping, type ReadResult, type Status,
} from "./importList";

type Step = "upload" | "map" | "review" | "done";
type Result = { cards: number; prices: number; maxes: number; pages: number; skipped: number; unmatched: number; updated: number };

export function ImportDialog({ d, limits, curPage, onCommit, onClose }: {
  d: Draft; limits: Limits; curPage: number;
  onCommit: (next: Draft, events: { action: string; detail?: Record<string, unknown> }[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const dex = usePokedex();
  const [step, setStep] = useState<Step>("upload");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [file, setFile] = useState<ReadResult | null>(null);
  const [fileName, setFileName] = useState("");
  const [sheet, setSheet] = useState(0);
  const [header, setHeader] = useState(-1);
  const [mapping, setMapping] = useState<Mapping>([]);
  const [catalogue, setCatalogue] = useState<"en" | "ja">("en");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [sets, setSets] = useState<SetRow3[]>([]);
  // options
  const [qtyMode, setQtyMode] = useState<"copies" | "wanted">("copies");
  const [dupMode, setDupMode] = useState<"skip" | "add" | "update">("skip");
  const [where, setWhere] = useState<"end" | "start" | "page">("end");
  const [page, setPage] = useState(curPage);
  const [usePrice, setUsePrice] = useState(true);
  const [maxMeaning, setMaxMeaning] = useState<"max" | "ignore">("max");
  const [keepPercent, setKeepPercent] = useState(true);
  const [currency, setCurrency] = useState<Currency>("EUR");
  const [filter, setFilter] = useState<Status | "all">("all");
  const [result, setResult] = useState<Result | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const table = file?.tables[sheet];
  const has = (f: Field) => mapping.includes(f);
  const missingRequired = REQUIRED.filter((f) => !has(f) && !((f === "set" || f === "number") && has("setnum")));

  // ── 1. read the file (in this browser only) ──
  const open = async (f: File) => {
    setErr("");
    setBusy("read");
    try {
      const r = await readListFile(f);
      setFileName(f.name);
      setFile(r);
      const best = r.tables.map((tb, i) => ({ i, h: findHeader(tb.rows) })).find((x) => x.h.header >= 0) ?? { i: 0, h: findHeader(r.tables[0]?.rows ?? []) };
      setSheet(best.i);
      setHeader(best.h.header);
      setMapping(best.h.mapping);
      setStep("map");
    } catch (e) {
      const m = String((e as Error).message);
      setErr(t(`imp.err.${["too_big", "empty", "bad_type", "old_excel", "not_xlsx", "bad_zip"].includes(m) ? m : "read"}`, { mb: 10 }));
    } finally {
      setBusy(null);
    }
  };
  const pickSheet = (i: number) => {
    setSheet(i);
    const h = findHeader(file?.tables[i]?.rows ?? []);
    setHeader(h.header);
    setMapping(h.mapping);
  };

  // ── 2. → 3. match ──
  const analyse = async () => {
    if (!supabase || !table) return;
    setErr("");
    setBusy("match");
    try {
      const list = sets.length ? sets : [...(await fetchSets3(supabase, "en")), ...(await fetchSets3(supabase, "ja"))];
      setSets(list);
      const built = buildRows(table, header, mapping, catalogue === "ja" ? "ja" : "");
      await matchRows(supabase, built, list, dex, lang, catalogue);
      markDuplicates(built, d.items);
      setRows(built);
      setStep("review");
    } catch (e) {
      setErr(String((e as Error).message) === "needs_update" ? t("bnd.needsUpdate") : t("imp.err.match"));
    } finally {
      setBusy(null);
    }
  };
  const recheck = async (r: ImportRow) => {
    if (!supabase) return;
    const fixed = { ...r, problems: r.problems.filter((p) => !["noName", "noSet", "noNumber", "badNumber", "setUnknown", "numberUnknown", "nameConflict"].includes(p)), candidates: [], pick: null, setMatch: [] };
    fixed.num = parseNumber(r.raw.number ?? (r.num ? `${r.num.num}${r.num.total ? `/${r.num.total}` : ""}` : ""));
    if (!fixed.name) fixed.problems.push("noName");
    if (!fixed.setText) fixed.problems.push("noSet");
    if (!fixed.num) fixed.problems.push("noNumber");
    fixed.status = fixed.problems.some((p) => ["noName", "noSet", "noNumber"].includes(p)) ? "missing" : "notfound";
    await matchRows(supabase, [fixed], sets, dex, lang, catalogue);
    setRows((cur) => { const n = cur.map((x) => (x.row === r.row ? fixed : x)); markDuplicates(n, d.items); return [...n]; });
  };
  const patch = (row: number, p: Partial<ImportRow>) => setRows((cur) => cur.map((x) => (x.row === row ? { ...x, ...p } : x)));

  // ── what will be imported ──
  const plan = useMemo(() => {
    const take = rows.filter((r) => r.include && r.status === "exact" && r.pick && !(dupMode === "skip" && (r.duplicateOf || r.inBinder)));
    const updates = dupMode === "update" ? take.filter((r) => r.inBinder) : [];
    const fresh = dupMode === "update" ? take.filter((r) => !r.inBinder) : take;
    const slots: Slot[] = [];
    for (const r of fresh) {
      const c = r.pick!;
      const variant = r.variant && variantsOf(c).includes(r.variant) ? r.variant : variantsOf(c)[0];
      const copies = qtyMode === "copies" ? r.qty ?? 1 : 1;
      for (let i = 0; i < copies; i++) {
        slots.push({
          pos: -1, uid: newUid(), card_id: c.id, variant, lang: r.lang === "en" ? "" : r.lang, missing: false, flipped: false, locked: false,
          manual_price_cents: usePrice ? r.price : null, manual_currency: r.currency ?? currency,
          max_price_cents: maxMeaning === "max" ? r.max : null, want_qty: qtyMode === "wanted" && (r.qty ?? 1) > 1 ? r.qty : null,
          percent: keepPercent ? r.percent : null, manual_note: r.note, cm_url: r.cmUrl,
        });
      }
    }
    const placed = slots.length ? Ops.placeImport(d, slots, where, page, limits) : null;
    return { take, updates, fresh, slots, placed };
  }, [rows, dupMode, qtyMode, usePrice, currency, maxMeaning, keepPercent, d, where, page, limits]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length, exact: 0, multiple: 0, missing: 0, notfound: 0, conflict: 0, invalid: 0, dup: 0, badPrice: 0 };
    for (const r of rows) {
      c[r.status]++;
      if (r.duplicateOf || r.inBinder) c.dup++;
      if (r.problems.some((p) => p === "badPrice" || p === "badMax")) c.badPrice++;
    }
    return c;
  }, [rows]);
  const priceTotal = plan.slots.reduce((s, x) => s + (x.manual_price_cents ?? 0), 0);

  // ── 4. import ──
  const run = async () => {
    if (busy || !plan.placed?.ok && plan.slots.length) return;
    setBusy("save");
    setErr("");
    let next: Draft = plan.placed?.ok ? plan.placed.draft : d;
    let updated = 0;
    if (plan.updates.length) {
      const byKey = new Map(plan.updates.map((r) => [`${r.pick!.id}|${r.variant ?? variantsOf(r.pick!)[0]}`, r]));
      next = { ...next, items: next.items.map((s) => {
        const r = byKey.get(`${s.card_id}|${s.variant}`);
        if (!r) return s;
        byKey.delete(`${s.card_id}|${s.variant}`); // first copy only
        updated++;
        return { ...s, manual_price_cents: usePrice && r.price != null ? r.price : s.manual_price_cents, manual_currency: usePrice && r.price != null ? r.currency ?? currency : s.manual_currency,
          max_price_cents: maxMeaning === "max" && r.max != null ? r.max : s.max_price_cents, manual_note: r.note ?? s.manual_note, cm_url: r.cmUrl ?? s.cm_url };
      }) };
    }
    const pagesAdded = plan.placed?.ok ? plan.placed.pagesAdded : 0;
    const ok = await onCommit(next, [{ action: "list_imported", detail: { file: fileName.slice(0, 80), cards: plan.slots.length, updated, pages: pagesAdded } }]);
    setBusy(null);
    if (!ok) { setErr(t("imp.err.save")); return; }
    setResult({
      cards: plan.slots.length, prices: plan.slots.filter((s) => s.manual_price_cents != null).length, maxes: plan.slots.filter((s) => s.max_price_cents != null).length,
      pages: pagesAdded, skipped: rows.filter((r) => r.include && r.status === "exact" && dupMode === "skip" && (r.duplicateOf || r.inBinder)).length,
      unmatched: rows.filter((r) => r.status !== "exact").length, updated,
    });
    setStep("done");
  };
  const download = () => {
    const blob = new Blob([errorReport(rows, (r) => r.problems.map((p) => t(`imp.p.${p}`)).join(", ") || t(`imp.s.${r.status}`))], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName.replace(/\.[^.]+$/, "") || "import"}-not-imported.csv`;
    a.click();
    const u = a.href;
    window.setTimeout(() => URL.revokeObjectURL(u), 1500);
  };

  const chip = (s: Status) => (
    <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold",
      s === "exact" ? "bg-ok/15 text-ok" : s === "multiple" ? "bg-low/15 text-low" : "bg-sale/10 text-sale")}>{t(`imp.s.${s}`)}</span>
  );
  const shown = rows.filter((r) => filter === "all" || r.status === filter);
  const capNow = d.pages * d.slots;
  const after = plan.placed?.ok ? plan.placed.draft : d;

  return (
    <Dialog title={t("imp.title")} onClose={() => !busy && onClose()} wide>
      <ol className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-[12px] font-semibold text-muted" aria-label={t("imp.steps")}>
        {(["upload", "map", "review", "done"] as Step[]).map((s, i) => <li key={s} className={cn(step === s && "text-link")}>{i + 1}. {t(`imp.step.${s}`)}</li>)}
      </ol>
      {err && <p role="alert" className="mb-3 flex items-start gap-2 rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] text-sale"><LuCircleAlert className="mt-0.5 size-4 shrink-0" />{err}</p>}

      {step === "upload" && (
        <div>
          <button onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) void open(f); }}
            className={cn("flex w-full flex-col items-center gap-2 rounded-[12px] border-2 border-dashed px-4 py-10 text-center transition", drag ? "border-brand bg-tint/40" : "border-line hover:border-brand/60")}>
            {busy === "read" ? <LuLoaderCircle className="size-8 animate-spin text-link" /> : <LuFileUp className="size-8 text-link" />}
            <b className="text-[15px]">{t("imp.drop")}</b>
            <span className="text-[12.5px] text-muted">{t("imp.formats", { mb: 10 })}</span>
          </button>
          <input ref={input} type="file" accept=".pdf,.xlsx,.xlsm,.csv,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void open(f); }} />
          <div className="mt-4 rounded-[10px] bg-sunken p-3 text-[13px]">
            <p className="font-semibold">{t("imp.needTitle")}</p>
            <p className="mt-1 text-muted">{t("imp.needText")}</p>
            <p className="mt-2 text-[12px] text-muted">{t("imp.privacy")}</p>
          </div>
        </div>
      )}

      {step === "map" && file && table && (
        <div className="space-y-4 text-[13.5px]">
          {file.warnings.map((w) => <p key={w} className="rounded-[8px] bg-low/10 px-3 py-2 text-[13px] text-low">{t(`imp.w.${w}`)}</p>)}
          <div className="flex flex-wrap items-end gap-3">
            {file.tables.length > 1 && (
              <label className="block">{t("imp.sheet")}
                <select value={sheet} onChange={(e) => pickSheet(Number(e.target.value))} className="mt-1 block h-10 rounded-[8px] border border-line bg-surface px-2">{file.tables.map((tb, i) => <option key={i} value={i}>{tb.name}</option>)}</select>
              </label>
            )}
            <label className="block">{t("imp.headerRow")}
              <select value={header} onChange={(e) => { const h = Number(e.target.value); setHeader(h); setMapping((table.rows[h] ?? []).map(() => null)); }} className="mt-1 block h-10 rounded-[8px] border border-line bg-surface px-2">
                <option value={-1}>{t("imp.noHeader")}</option>
                {table.rows.slice(0, 30).map((r, i) => <option key={i} value={i}>{i + 1}: {(r ?? []).filter(Boolean).slice(0, 4).join(" · ").slice(0, 60)}</option>)}
              </select>
            </label>
            <label className="block">{t("imp.catalogue")}
              <select value={catalogue} onChange={(e) => setCatalogue(e.target.value as "en" | "ja")} className="mt-1 block h-10 rounded-[8px] border border-line bg-surface px-2">
                <option value="en">{t("bnd.lang.en")}</option><option value="ja">{t("bnd.lang.ja")}</option>
              </select>
            </label>
          </div>
          <p className="text-muted">{t("imp.mapHint")}</p>
          <div className="overflow-x-auto rounded-[10px] border border-line">
            <table className="min-w-full text-left text-[12.5px]">
              <thead className="bg-sunken">
                <tr>{(table.rows[header] ?? table.rows[0] ?? []).map((h, i) => (
                  <th key={i} className="min-w-[130px] p-2 align-top">
                    <span className="block truncate font-semibold">{header >= 0 ? String(h ?? "—") : `${t("imp.column")} ${i + 1}`}</span>
                    <select value={mapping[i] ?? ""} onChange={(e) => setMapping((m) => { const n = [...m]; const v = (e.target.value || null) as Field | null; if (v) for (let k = 0; k < n.length; k++) if (n[k] === v) n[k] = null; n[i] = v; return n; })}
                      className={cn("mt-1 h-8 w-full rounded-[6px] border bg-surface px-1", mapping[i] && REQUIRED.includes(mapping[i]!) ? "border-brand" : "border-line")} aria-label={t("imp.mapFor", { n: i + 1 })}>
                      <option value="">{t("imp.ignore")}</option>
                      {FIELDS.filter((f) => f !== "game").map((f) => <option key={f} value={f}>{t(`imp.f.${f}`)}{REQUIRED.includes(f) ? " *" : ""}</option>)}
                    </select>
                  </th>
                ))}</tr>
              </thead>
              <tbody>
                {table.rows.slice(header + 1, header + 6).map((r, i) => <tr key={i} className="border-t border-line">{(table.rows[header] ?? table.rows[0] ?? []).map((_, k) => <td key={k} className="max-w-[200px] truncate p-2 text-muted">{String(r?.[k] ?? "")}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
          {missingRequired.length > 0 && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] text-sale">{t("imp.missingRequired")} ({missingRequired.map((f) => t(`imp.f.${f}`)).join(", ")})</p>}
          <div className="flex justify-between gap-2">
            <button onClick={() => { setStep("upload"); setFile(null); }} className={button({ variant: "ghost", size: "sm" })}>{t("bnd.back")}</button>
            <button disabled={!!missingRequired.length || busy === "match"} onClick={() => void analyse()} className={button({ size: "sm" })}>
              {busy === "match" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuRefreshCw className="size-4" />}{t("imp.match")}
            </button>
          </div>
        </div>
      )}

      {step === "review" && (
        <div className="space-y-4 text-[13.5px]">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([["imp.c.rows", counts.all], ["imp.s.exact", counts.exact], ["imp.s.multiple", counts.multiple], ["imp.c.notOk", counts.missing + counts.notfound + counts.conflict + counts.invalid],
              ["imp.c.dup", counts.dup], ["imp.c.badPrice", counts.badPrice], ["imp.c.instances", plan.slots.length], ["imp.c.pagesAdded", plan.placed?.ok ? plan.placed.pagesAdded : 0]] as [string, number][]).map(([k, v]) => (
              <div key={k} className="rounded-[8px] bg-sunken px-2.5 py-2"><dt className="text-[12px] text-muted">{t(k)}</dt><dd className="text-[17px] font-bold tabular-nums">{v}</dd></div>
            ))}
          </dl>
          <p className="text-[12.5px] text-muted">{t("imp.capacity", { now: d.items.length, cap: capNow, after: after.items.length, capAfter: after.pages * after.slots, max: maxCapacity(limits, d.slots).toLocaleString() })}
            {priceTotal > 0 && <> · {t("imp.priceTotal", { sum: formatMoney(priceTotal, currency, lang) })}</>}</p>
          {plan.placed && !plan.placed.ok && <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] text-sale">{t(`bnd.op.${plan.placed.error}`, { cards: maxCapacity(limits, d.slots).toLocaleString(), pages: limits.binder_max_pages })}</p>}

          <details className="rounded-[10px] border border-line p-3" open>
            <summary className="cursor-pointer font-semibold">{t("imp.options")}</summary>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="block">{t("imp.o.qty")}
                <select value={qtyMode} onChange={(e) => setQtyMode(e.target.value as "copies" | "wanted")} className="mt-1 block h-9 w-full rounded-[8px] border border-line bg-surface px-2">
                  <option value="copies">{t("imp.o.qtyCopies")}</option><option value="wanted">{t("imp.o.qtyWanted")}</option>
                </select></label>
              <label className="block">{t("imp.o.dup")}
                <select value={dupMode} onChange={(e) => setDupMode(e.target.value as "skip" | "add" | "update")} className="mt-1 block h-9 w-full rounded-[8px] border border-line bg-surface px-2">
                  <option value="skip">{t("imp.o.dupSkip")}</option><option value="add">{t("imp.o.dupAdd")}</option><option value="update">{t("imp.o.dupUpdate")}</option>
                </select></label>
              <label className="block">{t("imp.o.where")}
                <span className="mt-1 flex gap-2">
                  <select value={where} onChange={(e) => setWhere(e.target.value as "end" | "start" | "page")} className="h-9 flex-1 rounded-[8px] border border-line bg-surface px-2">
                    <option value="end">{t("imp.o.end")}</option><option value="start">{t("imp.o.start")}</option><option value="page">{t("imp.o.page")}</option>
                  </select>
                  {where === "page" && <select value={page} onChange={(e) => setPage(Number(e.target.value))} aria-label={t("imp.o.page")} className="h-9 w-24 rounded-[8px] border border-line bg-surface px-2">{Array.from({ length: d.pages }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}</select>}
                </span></label>
              <label className="block">{t("imp.o.currency")}
                <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className="mt-1 block h-9 w-full rounded-[8px] border border-line bg-surface px-2">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
              {has("price") && <label className="flex items-start gap-2"><input type="checkbox" checked={usePrice} onChange={(e) => setUsePrice(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand)]" /><span>{t("imp.o.price")}</span></label>}
              {has("max") && (
                <label className="block">{t("imp.o.maxMeaning")}
                  <select value={maxMeaning} onChange={(e) => setMaxMeaning(e.target.value as "max" | "ignore")} className="mt-1 block h-9 w-full rounded-[8px] border border-line bg-surface px-2">
                    <option value="max">{t("imp.o.maxIsMax")}</option><option value="ignore">{t("imp.o.maxIgnore")}</option>
                  </select></label>
              )}
              {has("percent") && <label className="flex items-start gap-2"><input type="checkbox" checked={keepPercent} onChange={(e) => setKeepPercent(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand)]" /><span>{t("imp.o.percent")}</span></label>}
            </div>
          </details>

          <div className="flex flex-wrap gap-1.5" role="tablist">
            {(["all", "exact", "multiple", "conflict", "missing", "notfound", "invalid"] as const).map((k) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={cn("rounded-full border px-2.5 py-1 text-[12px] font-semibold", filter === k ? "border-brand bg-tint text-tint-ink" : "border-line text-muted")}>
                {k === "all" ? t("imp.c.rows") : t(`imp.s.${k}`)} ({k === "all" ? counts.all : counts[k]})
              </button>
            ))}
          </div>
          <ul className="max-h-[46vh] divide-y divide-line overflow-y-auto rounded-[10px] border border-line">
            {shown.slice(0, 400).map((r) => (
              <li key={r.row} className={cn("flex gap-3 p-2.5", !r.include && "opacity-50")}>
                <input type="checkbox" checked={r.include} onChange={(e) => patch(r.row, { include: e.target.checked })} aria-label={t("imp.include", { n: r.row })} className="mt-1 size-4 shrink-0 accent-[var(--color-brand)]" />
                <CardImage src={r.pick?.image_small ?? null} alt="" fit="cover" className="h-[62px] w-[44px] shrink-0 rounded-[4px]" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[11px] text-faint">#{r.row}</span>{chip(r.status)}
                    {(r.duplicateOf || r.inBinder) && <span className="rounded-full bg-sunken px-2 py-0.5 text-[11px] font-semibold text-muted">{r.duplicateOf ? t("imp.dupRow", { n: r.duplicateOf }) : t("imp.inBinder", { n: r.inBinder! })}</span>}
                  </div>
                  {r.pick ? (
                    <p className="mt-0.5"><b>{displayCardName(r.pick.names?.[lang] ?? r.pick.name, dex, r.pick.names)}</b> <span className="text-muted">· {r.pick.set_name} · #{r.pick.number}{r.pick.set_total ? `/${r.pick.set_total}` : ""} · {rarityLabel(r.pick.rarity)}{r.lang ? ` · ${r.lang.toUpperCase()}` : ""}</span></p>
                  ) : (
                    <div className="mt-1 grid grid-cols-[1.4fr_1.2fr_0.8fr_auto] gap-1.5">
                      <input value={r.name} onChange={(e) => patch(r.row, { name: e.target.value })} placeholder={t("imp.f.name")} aria-label={t("imp.f.name")} className="h-8 min-w-0 rounded-[6px] border border-line bg-surface px-2 text-[12.5px]" />
                      <input value={r.setText} onChange={(e) => patch(r.row, { setText: e.target.value })} placeholder={t("imp.f.set")} aria-label={t("imp.f.set")} list="imp-sets" className="h-8 min-w-0 rounded-[6px] border border-line bg-surface px-2 text-[12.5px]" />
                      <input value={String(r.raw.number ?? (r.num ? `${r.num.num}${r.num.total ? `/${r.num.total}` : ""}` : ""))} onChange={(e) => patch(r.row, { raw: { ...r.raw, number: e.target.value } })} placeholder={t("imp.f.number")} aria-label={t("imp.f.number")} className="h-8 min-w-0 rounded-[6px] border border-line bg-surface px-2 text-[12.5px]" />
                      <button onClick={() => void recheck(r)} className="h-8 rounded-[6px] border border-line px-2 text-[12px] font-semibold hover:bg-sunken">{t("imp.check")}</button>
                    </div>
                  )}
                  {r.status === "multiple" && (
                    <select value="" onChange={(e) => { const c = r.candidates.find((x) => x.id === Number(e.target.value)); if (c) patch(r.row, { pick: c, status: "exact", candidates: [c] }); }} className="mt-1 h-8 w-full rounded-[6px] border border-low bg-surface px-2 text-[12.5px]">
                      <option value="">{t("imp.choose", { n: r.candidates.length })}</option>
                      {r.candidates.map((c) => <option key={c.id} value={c.id}>{displayCardName(c.name, dex, c.names)} · {c.set_name} · #{c.number} · {rarityLabel(c.rarity)} · {c.lang?.toUpperCase()}</option>)}
                    </select>
                  )}
                  {r.problems.length > 0 && <p className="mt-0.5 text-[12px] text-sale">{r.problems.map((p) => t(`imp.p.${p}`)).join(" · ")}</p>}
                  <p className="mt-0.5 text-[12px] text-muted">
                    {[r.price != null && `${t("bnd.myPrice")}: ${formatMoney(r.price, r.currency ?? currency, lang)}`, r.max != null && `${t("bnd.maxPrice")}: ${formatMoney(r.max, r.currency ?? currency, lang)}`,
                      r.qty != null && `× ${r.qty}`, r.percent != null && `${r.percent.toLocaleString(lang)} %`, r.cmUrl && "Cardmarket ✓"].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </li>
            ))}
            {shown.length > 400 && <li className="p-2.5 text-[12px] text-muted">{t("imp.more", { n: shown.length - 400 })}</li>}
          </ul>
          <datalist id="imp-sets">{sets.slice(0, 600).map((s) => <option key={s.id} value={displaySetName(s)} />)}</datalist>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex gap-2">
              <button onClick={() => setStep("map")} className={button({ variant: "ghost", size: "sm" })}>{t("imp.changeMapping")}</button>
              <button onClick={download} className={button({ variant: "outline", size: "sm" })}><LuDownload className="size-4" />{t("imp.report")}</button>
            </span>
            <span className="flex gap-2">
              <button onClick={onClose} className={button({ variant: "ghost", size: "sm" })}><LuX className="size-4" />{t("bnd.cancel")}</button>
              <button disabled={!!busy || (!plan.slots.length && !plan.updates.length) || (plan.placed !== null && !plan.placed.ok)} onClick={() => void run()} className={button({ size: "sm" })}>
                {busy === "save" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuUpload className="size-4" />}{t("imp.go", { n: plan.slots.length })}
              </button>
            </span>
          </div>
          {counts.exact < counts.all && <p className="text-[12px] text-muted">{t("imp.skipNote")}</p>}
        </div>
      )}

      {step === "done" && result && (
        <div className="space-y-3 text-[14px]">
          <p className="flex items-center gap-2 text-[16px] font-bold text-ok"><LuCheck className="size-5" />{t("imp.doneTitle")}</p>
          <ul className="grid gap-1">
            <li>{t("imp.r.cards", { n: result.cards })}</li>
            <li>{t("imp.r.prices", { n: result.prices })} · {t("imp.r.maxes", { n: result.maxes })}</li>
            {result.updated > 0 && <li>{t("imp.r.updated", { n: result.updated })}</li>}
            <li>{t("imp.r.pages", { n: result.pages })}</li>
            <li>{t("imp.r.skipped", { n: result.skipped })} · {t("imp.r.unmatched", { n: result.unmatched })}</li>
          </ul>
          <div className="flex gap-2">
            {result.unmatched > 0 && <button onClick={download} className={button({ variant: "outline", size: "sm" })}><LuDownload className="size-4" />{t("imp.report")}</button>}
            <button onClick={onClose} className={button({ size: "sm" })}>{t("bnd.close")}</button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
