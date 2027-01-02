import { useEffect, useRef, useState } from "react";
import { LuTrash2, LuChevronDown, LuCamera, LuLoaderCircle, LuX, LuExternalLink, LuMinus, LuPlus } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";
import { formatPrice } from "../../lib/format";
import { supabase } from "../../lib/supabase";
import { CardImage } from "../ui/CardImage";
import { langCode, langLabel } from "../db/games";
import { tradePayout, parsePrice } from "../../shared/tradeMath.mjs";
import { photoUrl, uploadTradePhoto, type TradeLine } from "../../data/trade";
import { VARIANTS, OTHER_VARIANT, languagesFor, variantName } from "./tradeBits";

type Props = {
  lines: TradeLine[];
  conditions: string[];
  cashPct: number | null;
  creditPct: number | null;
  userId: string | null;
  submitKey: string;
  focusUid: string | null;
  onChange: (uid: string, patch: Partial<TradeLine>) => void;
  onRemove: (uid: string) => void;
};

const field = "h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[13.5px] outline-none focus:border-brand focus-visible:ring-2 focus-visible:ring-brand/30";

/** Price box: typing keeps the text, the cents are stored when it is a valid price. */
function PriceInput({ value, onChange, label, autoFocus }: { value: number | null; onChange: (c: number | null) => void; label: string; autoFocus?: boolean }) {
  const { lang } = useI18n();
  const show = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", lang === "en" ? "." : ","));
  const [text, setText] = useState(show(value));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== ref.current) setText(show(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  const bad = text.trim() !== "" && parsePrice(text) == null;
  return (
    <span className="relative block">
      <span aria-hidden="true" className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[13px] text-faint">€</span>
      <input ref={ref} value={text} inputMode="decimal" aria-label={label} aria-invalid={bad || value == null}
        onChange={(e) => { setText(e.target.value); const c = parsePrice(e.target.value); onChange(c); }}
        onBlur={() => setText(show(value))}
        placeholder="0,00"
        className={cn(field, "pl-6 text-right tabular-nums", (bad || value == null) && "border-low/60")} />
    </span>
  );
}

function Qty({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex h-9 items-center rounded-[8px] border border-line bg-surface focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/30">
      <button type="button" onClick={() => onChange(Math.max(1, value - 1))} aria-label={t("trade.less")} className="grid h-full w-8 place-items-center text-muted hover:text-ink disabled:opacity-40" disabled={value <= 1}><LuMinus className="size-3.5" /></button>
      <input value={value} aria-label={label} inputMode="numeric" onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "")); if (n >= 1 && n <= 999) onChange(n); }}
        className="h-full w-9 bg-transparent text-center text-[13.5px] tabular-nums outline-none" />
      <button type="button" onClick={() => onChange(Math.min(999, value + 1))} aria-label={t("trade.more1")} className="grid h-full w-8 place-items-center text-muted hover:text-ink"><LuPlus className="size-3.5" /></button>
    </span>
  );
}

function Photos({ line, userId, submitKey, onChange }: { line: TradeLine; userId: string | null; submitKey: string; onChange: (p: string[]) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!supabase) return;
    for (const p of line.photos) if (!urls[p]) void photoUrl(supabase, p).then((u) => u && setUrls((x) => ({ ...x, [p]: u })));
  }, [line.photos]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!userId) return <p className="text-[12.5px] text-muted">{t("trade.photoSignIn")}</p>;
  const pick = async (files: FileList | null) => {
    if (!files || !supabase) return;
    setErr("");
    setBusy(true);
    const out = [...line.photos];
    try {
      for (const f of Array.from(files).slice(0, 4 - out.length)) out.push(await uploadTradePhoto(supabase, userId, submitKey, f));
      onChange(out);
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      setErr(t(m === "trade_photo_type" ? "trade.photoType" : m === "trade_photo_size" ? "trade.photoSize" : "trade.photoError"));
      onChange(out);
    } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {line.photos.map((p) => (
          <span key={p} className="relative">
            {urls[p] ? <img src={urls[p]} alt={t("trade.photo")} width={64} height={64} className="size-16 rounded-[8px] border border-line object-cover" /> : <span className="grid size-16 place-items-center rounded-[8px] border border-line bg-sunken"><LuLoaderCircle className="size-4 animate-spin text-faint" /></span>}
            <button type="button" onClick={() => { onChange(line.photos.filter((x) => x !== p)); void supabase?.storage.from("trade-photos").remove([p]); }}
              aria-label={t("trade.photoRemove")} className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-night text-white shadow"><LuX className="size-3.5" /></button>
          </span>
        ))}
        {line.photos.length < 4 && (
          <label className={cn("inline-flex h-16 cursor-pointer items-center gap-1.5 rounded-[8px] border border-dashed border-line px-3 text-[13px] font-semibold text-link hover:border-brand/50", busy && "pointer-events-none opacity-60")}>
            {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuCamera aria-hidden="true" className="size-4" />} {t("trade.photoAdd")}
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {err && <p role="alert" className="mt-1 text-[12.5px] text-sale">{err}</p>}
    </div>
  );
}

/** Compact, editable list – works for a few cards and for big collections (owner spec §9). */
export function TradeList({ lines, conditions, cashPct, creditPct, userId, submitKey, focusUid, onChange, onRemove }: Props) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const eur = (c: number | null) => (c == null ? "–" : formatPrice(c, lang));
  return (
    <ul className="divide-y divide-line rounded-tile border border-line bg-surface">
      {lines.map((l, idx) => {
        const total = l.price_cents == null ? null : l.price_cents * l.qty;
        const langs = languagesFor(l);
        const variants = [...VARIANTS[l.game], OTHER_VARIANT];
        const isOpen = open === l.uid;
        return (
          <li key={l.uid} className="p-3 sm:p-3.5">
            <div className="grid grid-cols-[44px_1fr_auto] items-start gap-3 xl:grid-cols-[44px_minmax(150px,1.4fr)_repeat(3,minmax(84px,0.8fr))_auto_104px_104px_auto_auto] xl:items-center">
              <CardImage src={l.image} alt="" label={l.name} className="aspect-[63/88] w-11 rounded-[4px]" />
              <div className="min-w-0">
                {l.card_id == null ? (
                  <input value={l.name} onChange={(e) => onChange(l.uid, { name: e.target.value.slice(0, 200) })} aria-label={t("trade.cardName")} placeholder={t("trade.cardName")}
                    className={cn(field, "font-bold", !l.name.trim() && "border-low/60")} />
                ) : (
                  <p className="line-clamp-2 text-[14px] font-bold leading-tight">{l.name}</p>
                )}
                {l.card_id == null ? (
                  <div className="mt-1 grid grid-cols-[1fr_80px] gap-1">
                    <input value={l.set_name ?? ""} onChange={(e) => onChange(l.uid, { set_name: e.target.value.slice(0, 200) || null })} aria-label={t("trade.setName")} placeholder={t("trade.setName")} className={cn(field, "h-8 text-[12.5px]")} />
                    <input value={l.number ?? ""} onChange={(e) => onChange(l.uid, { number: e.target.value.slice(0, 40) || null })} aria-label={t("trade.number")} placeholder="#" className={cn(field, "h-8 text-[12.5px]")} />
                  </div>
                ) : (
                  <p className="mt-0.5 line-clamp-1 text-[12.5px] text-muted">{[l.set_name, l.set_code, l.number ? `#${l.number}` : null].filter(Boolean).join(" · ")}</p>
                )}
                <p className="mt-0.5 text-[11.5px] text-faint xl:hidden">{t(`games.${l.game}`)}</p>
              </div>
              <button type="button" onClick={() => onRemove(l.uid)} aria-label={t("trade.remove", { name: l.name || t("trade.cardName") })}
                className="grid size-9 place-items-center rounded-full text-muted hover:bg-sale/10 hover:text-sale xl:order-last"><LuTrash2 className="size-4" /></button>

              <div className="col-span-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:contents">
                <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-muted xl:sr-only">{t("trade.language")}</span>
                  <select value={l.lang} onChange={(e) => onChange(l.uid, { lang: e.target.value })} className={field}>
                    {(langs.includes(l.lang) ? langs : [l.lang, ...langs]).map((x) => <option key={x} value={x}>{langCode(x)} · {langLabel(x, lang)}</option>)}
                  </select></label>
                <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-muted xl:sr-only">{t("trade.condition")}</span>
                  <select value={l.condition} onChange={(e) => onChange(l.uid, { condition: e.target.value })} className={field}>
                    {conditions.map((c) => <option key={c} value={c}>{c} · {t(`condName.${c}`)}</option>)}
                  </select></label>
                <label className="block"><span className="mb-0.5 block text-[11px] font-semibold text-muted xl:sr-only">{t("trade.variant")}</span>
                  <select value={l.variant} onChange={(e) => onChange(l.uid, { variant: e.target.value })} className={field}>
                    {(variants.includes(l.variant) ? variants : [l.variant, ...variants]).map((v) => <option key={v} value={v}>{variantName(v, t)}</option>)}
                  </select></label>
                <span className="block"><span className="mb-0.5 block text-[11px] font-semibold text-muted xl:sr-only">{t("trade.qty")}</span>
                  <Qty value={l.qty} onChange={(n) => onChange(l.uid, { qty: n })} label={t("trade.qty")} /></span>
                <span className="block"><span className="mb-0.5 block text-[11px] font-semibold text-muted xl:sr-only">{t("trade.pricePer")}</span>
                  <PriceInput value={l.price_cents} onChange={(c) => onChange(l.uid, { price_cents: c })} label={t("trade.priceFor", { name: l.name || `#${idx + 1}` })} autoFocus={focusUid === l.uid} /></span>
                <span className="block text-right xl:text-right">
                  <span className="mb-0.5 block text-[11px] font-semibold text-muted xl:sr-only">{t("trade.total")}</span>
                  <span className="block text-[14px] font-bold tabular-nums">{eur(total)}</span>
                  <span className="block text-[11.5px] text-muted tabular-nums">
                    {[cashPct != null && total != null ? `${t("trade.cashShort")} ${eur(tradePayout(total, cashPct))}` : null,
                      creditPct != null && total != null ? `${t("trade.creditShort")} ${eur(tradePayout(total, creditPct))}` : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </div>
              <div className="col-span-3 xl:col-span-1">
                <button type="button" onClick={() => setOpen(isOpen ? null : l.uid)} aria-expanded={isOpen}
                  className="inline-flex h-9 items-center gap-1 rounded-[8px] px-2 text-[12.5px] font-semibold text-muted hover:bg-sunken hover:text-ink">
                  {t("trade.details")}{(l.cm_url || l.note || l.photos.length) ? <span className="size-1.5 rounded-full bg-brand" aria-hidden="true" /> : null}
                  <LuChevronDown aria-hidden="true" className={cn("size-4 transition", isOpen && "rotate-180")} />
                </button>
              </div>
            </div>
            {isOpen && (
              <div className="mt-3 grid gap-3 rounded-[10px] bg-sunken/60 p-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[12px] font-semibold">{t("trade.cmLink")}</span>
                  <span className="flex gap-1.5">
                    <input value={l.cm_url} onChange={(e) => onChange(l.uid, { cm_url: e.target.value.slice(0, 500) })} type="url" inputMode="url" placeholder="https://www.cardmarket.com/…" className={field}
                      aria-invalid={!!l.cm_url && !/^https:\/\/([a-z0-9-]+\.)*cardmarket\.com(\/|$)/i.test(l.cm_url.trim())} />
                    {/^https:\/\/([a-z0-9-]+\.)*cardmarket\.com(\/|$)/i.test(l.cm_url.trim()) && (
                      <a href={l.cm_url.trim()} target="_blank" rel="noopener noreferrer nofollow" aria-label={t("trade.openLink")} className="grid size-9 shrink-0 place-items-center rounded-[8px] border border-line text-link hover:border-brand/40"><LuExternalLink className="size-4" /></a>
                    )}
                  </span>
                  {!!l.cm_url && !/^https:\/\/([a-z0-9-]+\.)*cardmarket\.com(\/|$)/i.test(l.cm_url.trim()) && <span className="mt-1 block text-[12px] text-sale">{t("trade.cmLinkBad")}</span>}
                </label>
                <label className="block">
                  <span className="mb-1 block text-[12px] font-semibold">{t("trade.note")}</span>
                  <input value={l.note} onChange={(e) => onChange(l.uid, { note: e.target.value.slice(0, 1000) })} placeholder={t("trade.notePh")} className={field} />
                </label>
                <div className="sm:col-span-2">
                  <span className="mb-1 block text-[12px] font-semibold">{t("trade.photos")}</span>
                  <Photos line={l} userId={userId} submitKey={submitKey} onChange={(p) => onChange(l.uid, { photos: p })} />
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
