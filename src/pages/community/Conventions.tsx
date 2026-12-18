import { useEffect, useMemo, useRef, useState } from "react";
import { LuCalendarDays, LuChevronLeft, LuChevronRight, LuMapPin, LuHeart, LuArrowRight, LuSearch, LuUsers, LuStore, LuGlobe, LuSwords, LuGamepad2, LuGem, LuDrama } from "react-icons/lu";
import { useI18n, type Lang } from "../../lib/i18n";
import { useQuery } from "../../data/useQuery";
import { fetchConventions, type Convention } from "../../data/community";
import { PageHero } from "../../components/layout/PageHero";
import { CardImage } from "../../components/ui/CardImage";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { LogoMark } from "../../components/layout/Logo";
import { cn } from "../../lib/cn";
import { matchesSearch } from "../../shared/searchText.mjs";

const loc = (lang: Lang) => (lang === "en" ? "en-GB" : `${lang}-LU`);
const TAGS = ["tcg", "comiccon", "gaming", "collector"] as const;
const TAG_STYLE: Record<string, string> = {
  tcg: "bg-[#dcecff] text-[#1d5fb8] dark:bg-[#132f55] dark:text-[#8cc0ff]",
  comiccon: "bg-[#ffe9dc] text-[#b4501d] dark:bg-[#4a2614] dark:text-[#ffb48c]",
  gaming: "bg-[#ece4ff] text-[#5a2be0] dark:bg-[#2b1d66] dark:text-[#c6b4ff]",
  collector: "bg-[#ddf5e6] text-[#137a3a] dark:bg-[#123d24] dark:text-[#7ee2a5]",
};
const TAG_ICON = { tcg: LuSwords, comiccon: LuDrama, gaming: LuGamepad2, collector: LuGem } as const;
const MONTH_COLORS = ["#8b8aa6", "#16a34a", "#8b5cf6", "#3b82f6", "#6d3bf5", "#22b8cf", "#a78bfa", "#16a34a", "#8b5cf6", "#f97316", "#06b6d4", "#3b82f6"];
const SAVED_KEY = "noctaris-saved-cons";

function dateRange(c: Convention, lang: Lang) {
  const a = new Date(c.starts_on);
  const b = c.ends_on ? new Date(c.ends_on) : null;
  const f = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(loc(lang), o);
  if (!b || +a === +b) return f(a, { day: "numeric", month: "short", year: "numeric" });
  return `${f(a, { day: "numeric", month: a.getMonth() === b.getMonth() ? undefined : "short" })} – ${f(b, { day: "numeric", month: "short", year: "numeric" })}`;
}

/** Leaflet (free, open source) loaded on demand from a CDN, OpenStreetMap/CARTO tiles. */
function useLeaflet() {
  const [L, setL] = useState<any>((window as any).L ?? null); // eslint-disable-line @typescript-eslint/no-explicit-any
  useEffect(() => {
    if (L) return;
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    s.onload = () => setL((window as any).L); // eslint-disable-line @typescript-eslint/no-explicit-any
    document.head.appendChild(s);
  }, [L]);
  return L;
}

function ConMap({ items, lang }: { items: Convention[]; lang: Lang }) {
  const { t } = useI18n();
  const L = useLeaflet();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const layer = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any

  useEffect(() => {
    if (!L || !box.current || map.current) return;
    map.current = L.map(box.current, { zoomControl: true, scrollWheelZoom: false }).setView([50, 10], 4);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
      maxZoom: 18,
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
  }, [L]);

  useEffect(() => {
    if (!L || !layer.current) return;
    layer.current.clearLayers();
    const pts: [number, number][] = [];
    for (const c of items) {
      if (c.lat == null || c.lng == null) continue;
      const color = MONTH_COLORS[new Date(c.starts_on).getMonth()];
      const icon = L.divIcon({
        className: "",
        iconSize: [0, 0],
        html: `<div style="transform:translate(-14px,-36px);display:flex;align-items:center;gap:6px"><svg width="28" height="36" viewBox="0 0 28 36"><path d="M14 0C6.3 0 0 6.1 0 13.7 0 24 14 36 14 36s14-12 14-22.3C28 6.1 21.7 0 14 0z" fill="${color}"/><circle cx="14" cy="13.5" r="5.5" fill="#fff"/></svg><span style="background:#fff;border-radius:8px;padding:3px 7px;font:600 11.5px/1.2 'Plus Jakarta Sans',sans-serif;color:#12122a;box-shadow:0 2px 8px rgba(18,18,42,.15);white-space:nowrap">${c.city}<br><span style="font-weight:500;color:#5f5e76">${new Date(c.starts_on).toLocaleDateString(loc(lang), { month: "short" })}</span></span></div>`,
      });
      L.marker([c.lat, c.lng], { icon, title: c.name }).bindPopup(`<b>${c.name}</b><br>${dateRange(c, lang)}`).addTo(layer.current);
      pts.push([c.lat, c.lng]);
    }
    if (pts.length > 1) map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 6 });
    else if (pts.length === 1) map.current.setView(pts[0], 6);
  }, [L, items, lang]);

  return (
    <div className="relative overflow-hidden rounded-tile border border-line bg-[#eef0fb] shadow-tile dark:bg-[#1b1a35]">
      <div className="absolute left-4 top-4 z-[500] rounded-[10px] bg-surface/95 px-3 py-2 shadow-tile">
        <p className="flex items-center gap-1.5 text-[14px] font-bold"><LuMapPin className="size-4 text-link" /> {t("conv.mapTitle")}</p>
        <p className="text-[12px] text-muted">{t("conv.mapSub")}</p>
      </div>
      <div ref={box} className="h-[420px] w-full lg:h-full lg:min-h-[520px]" role="region" aria-label={t("conv.mapTitle")} />
    </div>
  );
}

export function Conventions() {
  const { t, lang } = useI18n();
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState<number | null>(null);
  const [region, setRegion] = useState<"all" | "europe" | "world">("all");
  const [tags, setTags] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"month" | "name">("month");
  const [saved, setSaved] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]"); } catch { return []; } });
  useEffect(() => { try { localStorage.setItem(SAVED_KEY, JSON.stringify(saved)); } catch { /* ignore */ } }, [saved]);

  const q = useQuery(`cons-${year}`, (db) => fetchConventions(db, year));
  const all = q.status === "ok" ? q.data : [];
  const byMonth = useMemo(() => Array.from({ length: 12 }, (_, m) => all.filter((c) => new Date(c.starts_on).getMonth() === m).length), [all]);
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    const list = all.filter((c) =>
      (month == null || new Date(c.starts_on).getMonth() === month) &&
      (region === "all" || (region === "europe" ? c.region === "europe" : c.region !== "europe")) &&
      (!tags.length || tags.some((tg) => c.tags.includes(tg))) &&
      (!s || matchesSearch([c.name, c.city, c.country], s)),
    );
    return sort === "name" ? [...list].sort((a, b) => a.name.localeCompare(b.name, lang)) : list;
  }, [all, month, region, tags, search, sort, lang]);

  return (
    <>
      <PageHero crumbs={[{ label: t("nav.conventions") }]} kicker={t("conv.kicker")} titleA={t("conv.titleA")} titleB={t("conv.titleB")} text={t("conv.text")}>
        <ButtonLink to="/events">{t("conv.cta")}</ButtonLink>
      </PageHero>

      <section className="container-x mt-6">
        <div className="rounded-tile border border-line bg-surface p-5 shadow-tile">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex gap-3">
              <LuCalendarDays className="mt-0.5 size-7 text-link" />
              <div>
                <h2 className="text-[19px] font-bold">{t("conv.yearTitle", { y: year })}</h2>
                <p className="text-[13px] text-muted">{t("conv.yearSub")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => { setYear((y) => y - 1); setMonth(null); }} aria-label={String(year - 1)} className="grid size-9 place-items-center rounded-full border border-line hover:border-brand/40"><LuChevronLeft className="size-4" /></button>
              <span className="rounded-[8px] border border-line px-4 py-1.5 text-[14px] font-bold">{year}</span>
              <button onClick={() => { setYear((y) => y + 1); setMonth(null); }} aria-label={String(year + 1)} className="grid size-9 place-items-center rounded-full border border-line hover:border-brand/40"><LuChevronRight className="size-4" /></button>
            </div>
          </div>
          <ol className="no-scrollbar relative mt-5 flex justify-between gap-1 overflow-x-auto">
            <span className="absolute inset-x-6 top-[17px] h-px bg-line" aria-hidden="true" />
            {byMonth.map((n, m) => (
              <li key={m} className="relative">
                <button onClick={() => setMonth((cur) => (cur === m ? null : m))} aria-pressed={month === m} className={cn("flex w-[64px] flex-col items-center rounded-[10px] py-2 transition", month === m ? "bg-tint" : "hover:bg-sunken")}>
                  <span className="size-3 rounded-full ring-4 ring-surface" style={{ background: MONTH_COLORS[m], opacity: n ? 1 : 0.35 }} />
                  <span className="mt-2 text-[13px] font-bold capitalize">{new Date(year, m, 1).toLocaleDateString(loc(lang), { month: "short" }).replace(".", "")}</span>
                  <span className="text-[11.5px] text-muted">{t("conv.events", { n })}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="container-x mt-5 flex flex-wrap items-center gap-2">
        <LuMapPin className="size-5 text-muted" />
        {([["all", t("conv.allRegions"), null], ["europe", t("conv.europe"), LuGlobe], ["world", t("conv.world"), LuGlobe]] as const).map(([v, label, Icon]) => (
          <button key={v} onClick={() => setRegion(v)} aria-pressed={region === v} className={cn("flex h-10 items-center gap-1.5 rounded-full border px-4 text-[13.5px] font-semibold", region === v ? "border-brand bg-tint text-tint-ink" : "border-line bg-surface hover:border-brand/40")}>
            {Icon && <Icon className="size-4" />} {label}
          </button>
        ))}
        {TAGS.map((tg) => {
          const Icon = TAG_ICON[tg];
          const on = tags.includes(tg);
          return (
            <button key={tg} onClick={() => setTags((l) => (on ? l.filter((x) => x !== tg) : [...l, tg]))} aria-pressed={on} className={cn("flex h-10 items-center gap-1.5 rounded-full border px-4 text-[13.5px] font-semibold", on ? "border-brand bg-tint text-tint-ink" : "border-line bg-surface hover:border-brand/40")}>
              <Icon className="size-4" /> {t(`conv.${tg}`)}
            </button>
          );
        })}
        <label className="relative ml-auto w-full sm:w-72">
          <span className="sr-only">{t("conv.search")}</span>
          <LuSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("conv.search")} className="h-10 w-full rounded-full border border-line bg-surface pl-9 pr-4 text-[13.5px] outline-none focus:border-brand/60" />
        </label>
      </section>

      <section className="container-x mt-5 grid gap-5 lg:grid-cols-[1.05fr_1fr]">
        <div>
          <div className="flex items-end justify-between gap-3 border-l-4 border-brand pl-3">
            <div>
              <h2 className="text-[20px] font-extrabold tracking-tight">{t("conv.listTitle", { n: filtered.length })}</h2>
              <p className="text-[12.5px] text-muted">{t("conv.listSub")}</p>
            </div>
            <select value={sort} onChange={(e) => setSort(e.target.value as "month" | "name")} aria-label={t("conv.sortMonth")} className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[12.5px]">
              <option value="month">{t("conv.sortMonth")}</option>
              <option value="name">{t("conv.sortName")}</option>
            </select>
          </div>
          <div className="mt-3 space-y-3">
            {q.status === "loading" && Array.from({ length: 3 }, (_, i) => <div key={i} className="h-32 animate-pulse rounded-tile bg-sunken" />)}
            {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} />}
            {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
            {q.status === "ok" && filtered.length === 0 && <StateNotice kind="empty" title={t("conv.empty")} />}
            {filtered.map((c) => {
              const isSaved = saved.includes(c.id);
              return (
                <article key={c.id} className="grid grid-cols-[120px_1fr] gap-4 rounded-tile border border-line bg-surface p-3 shadow-tile sm:grid-cols-[150px_1fr]">
                  <div className="relative overflow-hidden rounded-[10px] bg-[linear-gradient(150deg,#3a1f8a,#0b0a16)]">
                    {c.image_url ? <CardImage src={c.image_url} alt="" fit="cover" className="absolute inset-0 size-full" /> : <LogoMark className="absolute -bottom-6 -right-6 size-28 text-white opacity-25" />}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[16px] font-bold leading-tight">{c.name}</h3>
                      <button onClick={() => setSaved((l) => (isSaved ? l.filter((x) => x !== c.id) : [...l, c.id]))} aria-pressed={isSaved} aria-label={isSaved ? t("conv.saved") : t("conv.save")} className="-mr-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-full hover:bg-sunken">
                        <LuHeart className={cn("size-[18px]", isSaved && "fill-brand text-link")} />
                      </button>
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted"><LuCalendarDays className="size-4" /> {dateRange(c, lang)}</p>
                    <p className="flex items-center gap-1.5 text-[13px] text-muted"><LuMapPin className="size-4" /> {c.city}, {c.country}</p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="flex flex-wrap gap-1">{c.tags.map((tg) => <span key={tg} className={cn("rounded-[6px] px-2 py-0.5 text-[11.5px] font-semibold", TAG_STYLE[tg] ?? "bg-sunken text-muted")}>{TAG_STYLE[tg] ? t(`conv.${tg}`) : tg}</span>)}</span>
                      {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-[8px] border border-line px-3 py-1.5 text-[12.5px] font-semibold text-link hover:border-brand/40">{t("conv.eventPage")} <LuArrowRight className="size-3.5" /></a>}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
        <ConMap items={filtered} lang={lang} />
      </section>

      <section className="container-x mt-8"><div className="grid gap-4 rounded-tile border border-line bg-surface p-5 shadow-tile md:grid-cols-3">
        {([[LuCalendarDays, "box1", "/events"], [LuUsers, "box2", "/info/ueber-uns"], [LuStore, "box3", "/neuheiten"]] as const).map(([Icon, k, to]) => (
          <div key={k} className="flex gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-full bg-tint text-tint-ink"><Icon className="size-6" /></span>
            <div>
              <h3 className="text-[16px] font-bold">{t(`conv.${k}Title`)}</h3>
              <p className="mt-1 text-[13px] text-muted">{t(`conv.${k}Text`)}</p>
              <ButtonLink to={to} variant="outline" size="sm" className="mt-3">{t(`conv.${k}Cta`)}</ButtonLink>
            </div>
          </div>
        ))}
      </div></section>
    </>
  );
}
