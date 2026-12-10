// Read-only view of a shared binder (link with a random token). Visitors need no account.
// Always shows the current saved binder; nothing here can change it (the database only offers a read function).
// Not cached in the browser, so a switched-off or renewed link shows nothing on the next visit.
import { useCallback, useEffect, useMemo, useState } from "react";
import { LuChevronLeft, LuChevronRight, LuLock, LuSearch, LuTag, LuX, LuEyeOff } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { formatPrice } from "../../lib/format";
import { cn } from "../../lib/cn";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink } from "../../components/ui/Button";
import { colorCss, fetchShared, pageOf, priceKey, type CardInfo, type SharedBinder as Shared } from "../../data/binder3";
import { dexIdsFor, makeMatcher, usePokedex } from "../../data/pokedex";
import { Dialog } from "./ui";
import { rarityLabel } from "../../data/jpEras";
import { displayCardName } from "../../lib/displayName";

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => { const m = window.matchMedia("(min-width: 1024px)"); const on = () => setWide(m.matches); m.addEventListener("change", on); return () => m.removeEventListener("change", on); }, []);
  return wide;
}

export function SharedBinder({ token }: { token: string }) {
  const { t, lang } = useI18n();
  const dex = usePokedex();
  const wide = useWide();
  const [b, setB] = useState<Shared | null | undefined>(undefined);
  const [err, setErr] = useState(false);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [flash, setFlash] = useState<number | null>(null);

  const load = useCallback(() => {
    if (!supabase) return setErr(true);
    setErr(false);
    fetchShared(supabase, token).then(setB).catch(() => setErr(true));
  }, [token]);
  useEffect(() => { load(); }, [load]);
  // Visitors should not be able to keep the page in a search engine.
  useEffect(() => {
    const m = document.createElement("meta");
    m.name = "robots"; m.content = "noindex, nofollow";
    document.head.appendChild(m);
    return () => m.remove();
  }, []);

  const cards = useMemo(() => new Map((b?.cards ?? []).map((c) => [c.id, c as CardInfo])), [b]);
  const prices = useMemo(() => new Map((b?.prices ?? []).map((p) => [priceKey(p.card_id, p.lang, p.variant), p.price_cents])), [b]);
  const perView = wide ? 2 : 1;
  if (err) return <div className="container-x py-16"><StateNotice kind="error" title={t("bnd.loadError")} action={<button onClick={load} className="underline">{t("bnd.retry")}</button>} /></div>;
  if (b === undefined) return <div className="container-x py-16"><div className="h-[60vh] animate-pulse rounded-tile bg-sunken" /></div>;
  if (b === null) return <div className="container-x py-16"><StateNotice kind="empty" title={t("bnd.sharedGone")} text={t("bnd.sharedGoneText")} action={<ButtonLink to="/">{t("bnd.toShop")}</ButtonLink>} /></div>;

  const s = b.settings ?? {};
  const color = colorCss(b.color);
  const rows = Math.ceil(b.slots / b.cols);
  const spreadMax = `max(300px, calc((100dvh - 230px) * ${((perView * b.cols * 63) / (rows * 88)).toFixed(4)} + ${perView * 36}px))`;
  const first = perView === 2 ? page - (page % 2) : page;
  const shown = perView === 2 ? [first, first + 1].filter((p) => p < b.pages) : [page];
  const label = (p: number) => b.page_meta.find((m) => m.page === p)?.label ?? "";
  const value = b.items.reduce((sum, x) => sum + (!x.missing ? prices.get(priceKey(x.card_id, x.lang, x.variant)) ?? 0 : 0), 0);
  const manualTotal = b.items.reduce((sum, x) => sum + (x.manual_price_cents ?? 0), 0);
  const prog = b.progress;
  const go = (p: number) => setPage(Math.max(0, Math.min(b.pages - 1, p)));
  const step = perView;
  const match = q.trim() ? makeMatcher(q, lang, dex) : null;
  const ids = q.trim() ? new Set(dexIdsFor(q, dex)) : new Set<number>();
  const hits = match ? b.items.filter((x) => { const c = cards.get(x.card_id); return !!c && (match(c.name, ...Object.values(c.names ?? {}), c.set_name, c.set_code, c.number) || (c.details?.dex_id ?? []).some((n) => ids.has(n))); }).slice(0, 60) : [];
  const openSlot = open != null ? b.items.find((x) => x.pos === open) : null;
  const openCard = openSlot ? cards.get(openSlot.card_id) : null;
  const nameOf = (c: CardInfo) => displayCardName(c.names?.[lang] ?? c.name, dex, c.names);

  return (
    <div className="min-h-[70vh] bg-night pb-10 text-white">
      <header className="border-b border-white/10 px-3 py-4 sm:px-6">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-5 gap-y-2">
          <span className="relative h-12 w-9 shrink-0 overflow-hidden rounded-r-[4px] rounded-l-[2px] shadow" style={{ background: color }}><span className="absolute inset-y-0 left-0 w-[22%] bg-black/30" /></span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-white/50"><LuLock className="size-3.5" />{t("bnd.sharedReadOnly")}</p>
            <h1 className="truncate text-[22px] font-extrabold leading-tight">{b.name}</h1>
            {b.description && <p className="mt-0.5 max-w-[680px] text-[13.5px] text-white/70">{b.description}</p>}
          </div>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
            <div><dt className="capitalize text-white/50">{t("bnd.cardsWord")}</dt><dd className="font-bold">{prog?.total ?? b.items.length}</dd></div>
            <div><dt className="capitalize text-white/50">{t("bnd.pagesWord")}</dt><dd className="font-bold">{b.pages}</dd></div>
            {prog && <div><dt className="text-white/50">{t("bnd.collected")}</dt><dd className="font-bold text-ok-soft">{prog.total ? Math.round(((prog.total - prog.missing) / prog.total) * 100) : 0}%</dd></div>}
            {s.value && <div><dt className="text-white/50">{t("bnd.value")}</dt><dd className="font-bold">{formatPrice(value, lang)}</dd></div>}
            {s.manual && manualTotal > 0 && <div><dt className="text-white/50">{t("bnd.myTotalShared")}</dt><dd className="font-bold text-accent">{formatPrice(manualTotal, lang)}</dd></div>}
          </dl>
        </div>
      </header>

      <div className="mx-auto max-w-[1400px] px-2 pt-4 sm:px-4">
        <div className="mx-auto flex max-w-[720px] flex-wrap items-center justify-center gap-2">
          <button onClick={() => go(page - step)} disabled={first === 0} aria-label={t("bnd.prevPage")} className="grid size-10 place-items-center rounded-full border border-white/15 hover:bg-white/10 disabled:opacity-30"><LuChevronLeft className="size-5" /></button>
          <select value={page} onChange={(e) => go(Number(e.target.value))} aria-label={t("bnd.pageSelect")} className="h-10 min-w-[160px] rounded-[8px] border border-white/15 bg-night-2 px-2 text-[13.5px] font-semibold">
            {Array.from({ length: b.pages }, (_, p) => <option key={p} value={p}>{t("bnd.pageN", { n: p + 1 })}{label(p) ? ` · ${label(p)}` : ""}</option>)}
          </select>
          <button onClick={() => go(first + step)} disabled={first + step >= b.pages} aria-label={t("bnd.nextPage")} className="grid size-10 place-items-center rounded-full border border-white/15 hover:bg-white/10 disabled:opacity-30"><LuChevronRight className="size-5" /></button>
          <label className="relative ml-auto w-full sm:w-[240px]">
            <LuSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-white/45" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("bnd.searchBinderPh")} aria-label={t("bnd.searchBinder")} className="h-10 w-full rounded-[8px] border border-white/15 bg-night-2 pl-8 pr-8 text-[13.5px] placeholder:text-white/40" />
            {q && <button onClick={() => setQ("")} aria-label={t("bnd.close")} className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full hover:bg-white/10"><LuX className="size-4" /></button>}
          </label>
        </div>
        {match && (
          <ul className="mx-auto mt-2 max-h-[240px] max-w-[720px] overflow-y-auto rounded-[10px] border border-white/15 bg-night-3 p-1.5">
            {hits.map((x) => { const c = cards.get(x.card_id)!; return (
              <li key={x.uid}><button onClick={() => { go(pageOf(x.pos, b.slots)); setFlash(x.pos); window.setTimeout(() => setFlash(null), 2400); setQ(""); }} className="flex w-full items-center gap-3 rounded-[7px] px-2 py-1.5 text-left text-[13px] hover:bg-white/10">
                <CardImage src={c.image_small} alt="" fit="cover" className="h-10 w-7 shrink-0 rounded-[3px]" />
                <span className="min-w-0 flex-1"><b className="block truncate">{nameOf(c)}</b><span className="text-white/50">{c.set_name} · #{c.number}</span></span>
                <span className="shrink-0 text-[12px] text-white/60">{t("bnd.pagePos", { page: pageOf(x.pos, b.slots) + 1, pos: (x.pos % b.slots) + 1 })}</span>
              </button></li>
            ); })}
            {!hits.length && <li className="px-2 py-2 text-[13px] text-white/50">{t("bnd.noMatch")}</li>}
          </ul>
        )}

        <div className={cn("mx-auto mt-4 grid gap-3", perView === 2 ? "grid-cols-2" : "grid-cols-1")} style={{ maxWidth: spreadMax }}>
          {shown.map((p) => {
            const start = p * b.slots;
            const by = new Map(b.items.filter((x) => x.pos >= start && x.pos < start + b.slots).map((x) => [x.pos, x]));
            return (
              <section key={p} aria-label={t("bnd.pageN", { n: p + 1 })} className="rounded-[14px] border border-white/10 p-2.5 shadow-[inset_0_0_60px_rgba(0,0,0,.35)] sm:p-3" style={{ background: color }}>
                <p className="mb-2 px-0.5 text-[12.5px] font-semibold text-white/70">{t("bnd.pageN", { n: p + 1 })}{label(p) ? ` · ${label(p)}` : ""}</p>
                <div className="grid gap-[3.5%] sm:gap-2" style={{ gridTemplateColumns: `repeat(${b.cols}, minmax(0, 1fr))` }}>
                  {Array.from({ length: b.slots }, (_, i) => {
                    const x = by.get(start + i);
                    if (!x) return <span key={i} className="aspect-[63/88] rounded-[5px] border border-dashed border-white/10" />;
                    const c = cards.get(x.card_id);
                    const n = c ? nameOf(c) : "";
                    const our = s.prices ? prices.get(priceKey(x.card_id, x.lang, x.variant)) ?? null : null;
                    return (
                      <button key={i} onClick={() => setOpen(x.pos)} aria-label={`${n} #${c?.number ?? ""}${x.missing ? ` – ${t("bnd.missing")}` : ""}`}
                        className={cn("relative block aspect-[63/88] overflow-hidden rounded-[5px] bg-black/20 transition hover:-translate-y-0.5 focus-visible:ring-[3px] focus-visible:ring-brand", flash === x.pos && "animate-pulse ring-[3px] ring-low")}>
                        <CardImage src={c?.image_small ?? c?.image_large ?? null} alt="" label={`${n} · #${c?.number ?? "—"}`} fit="cover" className={cn("size-full", x.flipped && "rotate-180", x.missing && "opacity-60 brightness-75 grayscale")} />
                        {x.missing && <span className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-[4px] bg-sale px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase text-white shadow"><LuEyeOff className="size-3" />{t("bnd.missing")}</span>}
                        {x.manual_price_cents != null ? (
                          <span className="absolute bottom-[3%] left-[4%] flex items-center gap-0.5 rounded-[4px] bg-night/90 px-1 py-px text-[10px] font-bold text-accent"><LuTag className="size-2.5" />{formatPrice(x.manual_price_cents, lang)}</span>
                        ) : our != null && <span className="absolute bottom-[3%] left-[4%] rounded-[4px] bg-night/85 px-1 py-px text-[10px] font-bold text-ok-soft">{formatPrice(our, lang)}</span>}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
        <p className="mx-auto mt-4 max-w-[720px] text-center text-[12px] text-white/40">{t("bnd.sharedNote")}</p>
      </div>

      {openSlot && openCard && (
        <Dialog title={nameOf(openCard)} onClose={() => setOpen(null)} wide>
          <div className="grid gap-5 sm:grid-cols-[260px_1fr]">
            <CardImage src={openCard.image_large ?? openCard.image_small} alt={nameOf(openCard)} className={cn("aspect-[63/88] w-full rounded-[10px]", openSlot.flipped && "rotate-180")} />
            <dl className="text-[13.5px]">
              {[
                [t("bnd.f.set"), openCard.set_name],
                [t("bnd.f.number"), `${openCard.number ?? "–"}${openCard.set_total ? ` / ${openCard.set_total}` : ""}`],
                [t("bnd.f.rarity"), rarityLabel(openCard.rarity)],
                [t("bnd.f.artist"), openCard.details?.illustrator],
                [t("bnd.f.position"), t("bnd.pagePos", { page: pageOf(openSlot.pos, b.slots) + 1, pos: (openSlot.pos % b.slots) + 1 })],
                ...(s.prices && prices.get(priceKey(openSlot.card_id, openSlot.lang, openSlot.variant)) != null ? [[t("bnd.ourPrice"), formatPrice(prices.get(priceKey(openSlot.card_id, openSlot.lang, openSlot.variant))!, lang)]] : []),
                ...(openSlot.manual_price_cents != null ? [[t("bnd.ownerPrice"), formatPrice(openSlot.manual_price_cents, lang)]] : []),
              ].filter(([, v]) => v).map(([k, v]) => (
                <div key={String(k)} className="flex justify-between gap-3 border-b border-line py-1.5 last:border-0"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
              ))}
            </dl>
          </div>
        </Dialog>
      )}
    </div>
  );
}
