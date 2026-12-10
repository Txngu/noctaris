// Print view of the saved binder (snapshot when opened): one binder page per sheet, real card images,
// grid, page labels and missing marks. The browser's "Save as PDF" turns it into a PDF – no extra service.
import { useEffect, useState } from "react";
import { LuPrinter, LuLoaderCircle } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { fetchBinder3, pageOf, type CardInfo, type Draft } from "../../data/binder3";
import { displayCardName } from "../../lib/displayName";

export function BinderPrint({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const { user, ready } = useAuth();
  const [data, setData] = useState<{ draft: Draft; cards: Map<number, CardInfo>; at: Date } | null>(null);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    if (!ready) return;
    if (!user || !supabase) return setErr(t("bnd.loginText"));
    fetchBinder3(supabase, id).then((r) => (r ? setData({ draft: r.draft, cards: r.cards, at: new Date() }) : setErr(t("bnd.notFound")))).catch(() => setErr(t("bnd.loadError")));
  }, [id, ready, user, t]);
  const total = data ? data.draft.items.filter((s) => data.cards.get(s.card_id)?.image_large || data.cards.get(s.card_id)?.image_small).length : 0;
  const allLoaded = !!data && loaded >= total;
  useEffect(() => { if (allLoaded) { const h = window.setTimeout(() => window.print(), 400); return () => window.clearTimeout(h); } }, [allLoaded]);

  if (err) return <p style={{ padding: 40, fontFamily: "system-ui" }}>{err}</p>;
  if (!data) return <p style={{ padding: 40, fontFamily: "system-ui" }}>{t("bnd.loading")}</p>;
  const d = data.draft;
  const label = (p: number) => d.page_meta.find((m) => m.page === p)?.label ?? "";
  const pages = Array.from({ length: d.pages }, (_, p) => p);
  const df = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="binder-print bg-white text-[#111]">
      <style>{`
        @page { size: A4 portrait; margin: 10mm; }
        @media print { .no-print { display: none !important; } body { background: #fff; } }
        .binder-print .sheet { break-after: page; page-break-after: always; }
        .binder-print .sheet:last-child { break-after: auto; page-break-after: auto; }
      `}</style>
      <div className="no-print sticky top-0 z-10 flex items-center gap-3 border-b bg-white px-5 py-3 text-[14px]">
        <b>{d.name}</b><span className="text-[#666]">{t("bnd.printNote")}</span>
        {!allLoaded && <span className="flex items-center gap-1 text-[#666]"><LuLoaderCircle className="size-4 animate-spin" />{loaded}/{total}</span>}
        <button onClick={() => window.print()} className="ml-auto flex items-center gap-2 rounded-[8px] bg-brand px-4 py-2 font-semibold text-white"><LuPrinter className="size-4" />{t("bnd.printNow")}</button>
      </div>
      {pages.map((p) => {
        const items = d.items.filter((s) => pageOf(s.pos, d.slots) === p);
        const by = new Map(items.map((s) => [s.pos % d.slots, s]));
        return (
          <section key={p} className="sheet mx-auto flex max-w-[190mm] flex-col px-2 py-4" style={{ minHeight: "270mm" }}>
            <header className="mb-3 flex items-baseline justify-between border-b border-[#ddd] pb-2 text-[12px]">
              <span><b className="text-[14px]">{d.name}</b> · {t("bnd.pageN", { n: p + 1 })}{label(p) ? ` – ${label(p)}` : ""}</span>
              <span className="text-[#777]">{df.format(data.at)}</span>
            </header>
            <div className="grid flex-1 content-start gap-[3mm]" style={{ gridTemplateColumns: `repeat(${d.cols}, minmax(0, 1fr))` }}>
              {Array.from({ length: d.slots }, (_, i) => {
                const s = by.get(i);
                const c = s ? data.cards.get(s.card_id) : undefined;
                return (
                  <div key={i} className="relative overflow-hidden rounded-[2mm] border border-[#ccc]" style={{ aspectRatio: "63 / 88", breakInside: "avoid" }}>
                    {c && (c.image_large || c.image_small) ? (
                      <img src={(c.image_large ?? c.image_small)!} alt={displayCardName(c.name, undefined, c.names)} onLoad={() => setLoaded((n) => n + 1)} onError={() => setLoaded((n) => n + 1)}
                        style={{ width: "100%", height: "100%", objectFit: "cover", transform: s?.flipped ? "rotate(180deg)" : undefined, opacity: s?.missing ? 0.35 : 1, filter: s?.missing ? "grayscale(1)" : undefined }} />
                    ) : c ? <span className="grid h-full place-items-center p-1 text-center text-[9px]">{displayCardName(c.name, undefined, c.names)} #{c.number}</span> : null}
                    {s?.missing && <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-sale py-[1mm] text-center text-[8pt] font-extrabold uppercase text-white">{t("bnd.missing")}</span>}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
