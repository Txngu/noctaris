import { useState } from "react";
import { LuChevronDown, LuCheck, LuTriangleAlert, LuShieldCheck, LuLightbulb, LuSquareDashed, LuScanLine, LuSparkles, LuRotateCcw, LuRuler } from "react-icons/lu";
import { useI18n, pick } from "../lib/i18n";
import { useQuery } from "../data/useQuery";
import { PageHero } from "../components/layout/PageHero";
import { StateNotice } from "../components/ui/StateNotice";
import { CardImage } from "../components/ui/CardImage";
import { button } from "../components/ui/Button";
import { cn } from "../lib/cn";
import { WearCard, type WearLevel } from "../components/WearCard";

type Row = {
  code: string; sort: number; confirmed: boolean; images: string[];
  name_de: string; name_fr: string | null; name_en: string | null;
  summary_de: string | null; summary_fr: string | null; summary_en: string | null;
  wear_de: string | null; wear_fr: string | null; wear_en: string | null;
  defects_de: string | null; defects_fr: string | null; defects_en: string | null;
};

const STEPS = [
  { key: "light", Icon: LuLightbulb },
  { key: "corners", Icon: LuSquareDashed },
  { key: "edges", Icon: LuScanLine },
  { key: "front", Icon: LuSparkles },
  { key: "back", Icon: LuRotateCcw },
  { key: "bends", Icon: LuRuler },
] as const;

/** Step-by-step self-check, so customers can find the condition of their own cards. */
function SelfCheck() {
  const { t } = useI18n();
  return (
    <section id="pruefen" aria-labelledby="check-title" className="mb-8 rounded-tile border border-line bg-surface p-5 shadow-tile md:p-6">
      <h2 id="check-title" className="text-[20px] font-extrabold tracking-tight">{t("cond.checkTitle")}</h2>
      <p className="mt-1 text-[14.5px] text-muted">{t("cond.checkIntro")}</p>
      <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {STEPS.map(({ key, Icon }, i) => (
          <li key={key} className="flex gap-3 rounded-[10px] bg-sunken/60 p-3.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-brand/10 text-link"><Icon className="size-[18px]" /></span>
            <span>
              <span className="block text-[14px] font-bold">{i + 1}. {t(`cond.step_${key}`)}</span>
              <span className="mt-0.5 block text-[13.5px] leading-snug text-muted">{t(`cond.step_${key}Text`)}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[13.5px] font-semibold">{t("cond.checkThen")}</p>
    </section>
  );
}

const LEVELS: WearLevel[] = ["MT", "NM", "EX", "GD", "LP", "PL", "PO"];
const DEFECTS = ["whitening", "corners", "scratches", "clouding", "dent", "bend", "crease", "stain", "water", "ink", "altered"] as const;

/** See a card in each condition: drawn example (or our real photos), next to a Near Mint card, plus a corner close-up. */
function Compare({ rows }: { rows: Row[] }) {
  const { t, lang } = useI18n();
  const [lv, setLv] = useState<WearLevel>("EX");
  const row = rows.find((r) => r.code === lv);
  const photos = row?.images ?? [];
  const nmPhotos = rows.find((r) => r.code === "NM")?.images ?? [];
  return (
    <section aria-labelledby="cmp-title" className="mb-8 rounded-tile border border-line bg-surface p-5 shadow-tile md:p-6">
      <h2 id="cmp-title" className="text-[20px] font-extrabold tracking-tight">{t("cond.compareTitle")}</h2>
      <p className="mt-1 text-[14.5px] text-muted">{t("cond.compareIntro")}</p>
      <div role="tablist" aria-label={t("cond.scale")} className="mt-4 flex flex-wrap gap-2">
        {LEVELS.map((l) => (
          <button key={l} role="tab" aria-selected={lv === l} onClick={() => setLv(l)} className={cn("flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13.5px] font-bold transition", lv === l ? "border-transparent shadow-tile" : "border-line bg-surface hover:border-brand/40", lv === l && (TONE[l] ?? TONE_DEFAULT))}>
            {l}
          </button>
        ))}
      </div>
      {/* Real photos (admin uploads) come first; the drawing is only shown while there is no photo yet. */}
      <div className="mt-5 grid items-start gap-6 md:grid-cols-[1fr_1fr_1.1fr]">
        <figure className="text-center">
          {nmPhotos[0] ? <Photo src={nmPhotos[0]} alt={`NM – ${t("cond.example")}`} /> : <WearCard level="NM" className="mx-auto w-full max-w-[210px] drop-shadow-[0_12px_20px_rgba(20,10,60,0.25)]" />}
          <figcaption className="mt-2 text-[13px] font-semibold text-muted">NM · {t("cond.reference")}</figcaption>
        </figure>
        <figure className="text-center">
          {photos[0] ? <Photo key={lv} src={photos[0]} alt={`${lv} – ${t("cond.example")}`} /> : <WearCard key={lv} level={lv} className="anim-pop mx-auto w-full max-w-[210px] drop-shadow-[0_12px_20px_rgba(20,10,60,0.25)]" />}
          <figcaption className="mt-2 text-[13px] font-bold">{lv}{row ? ` · ${pick(row, "name", lang)}` : ""}</figcaption>
        </figure>
        <div>
          <p className="text-[13px] font-bold">{t("cond.cornerZoom")}</p>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <figure>{nmPhotos[0] ? <Corner src={nmPhotos[2] ?? nmPhotos[0]} zoomed={!nmPhotos[2]} /> : <WearCard level="NM" zoom="corner" className="w-full rounded-[10px] border border-line" />}<figcaption className="mt-1 text-center text-[12px] text-muted">NM</figcaption></figure>
            <figure>{photos[0] ? <Corner key={lv} src={photos[2] ?? photos[0]} zoomed={!photos[2]} /> : <WearCard key={lv} level={lv} zoom="corner" className="w-full rounded-[10px] border border-line" />}<figcaption className="mt-1 text-center text-[12px] font-bold">{lv}</figcaption></figure>
          </div>
          <p className="mt-3 rounded-[10px] bg-sunken/70 p-3 text-[13.5px] leading-snug">{t(`cond.visual_${lv}`)}</p>
          {row && pick(row, "summary", lang) && <p className="mt-2 text-[13.5px] text-muted">{pick(row, "summary", lang)}</p>}
        </div>
      </div>
      {photos.length > 1 && (
        <div className="mt-5">
          <p className="text-[13px] font-bold">{t("cond.realPhotos", { c: lv })}</p>
          <ul className="mt-2 flex gap-3 overflow-x-auto no-scrollbar">
            {photos.map((src) => <li key={src} className="shrink-0"><a href={src} target="_blank" rel="noreferrer"><CardImage src={src} alt={`${lv} – ${t("cond.example")}`} fit="cover" className="h-44 w-32 rounded-[8px]" /></a></li>)}
          </ul>
        </div>
      )}
      {!photos.length && <p className="mt-4 text-[12px] text-faint">{t("cond.illustrationNote")}</p>}
    </section>
  );
}

/** A real card photo, card-shaped, sharp, click = full size. */
function Photo({ src, alt }: { src: string; alt: string }) {
  return (
    <a href={src} target="_blank" rel="noreferrer" className="mx-auto block w-full max-w-[210px]">
      <CardImage src={src} alt={alt} fit="cover" className="aspect-[63/88] rounded-[4.5%/3.2%] shadow-[0_12px_20px_-8px_rgba(20,10,60,0.35)]" />
    </a>
  );
}
/** Corner close-up: the 3rd photo, or the top-left corner of the front photo enlarged. */
function Corner({ src, zoomed }: { src: string; zoomed: boolean }) {
  return (
    <span className="block aspect-square w-full overflow-hidden rounded-[10px] border border-line bg-sunken">
      <img src={src} alt="" loading="lazy" className={zoomed ? "h-[300%] w-[300%] max-w-none object-cover object-left-top" : "h-full w-full object-cover"} />
    </span>
  );
}

/** A–Z of common defects (what they are – the grade is set by our scale). */
function Glossary() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="gl-title" className="mt-8">
      <h2 id="gl-title" className="text-[20px] font-extrabold tracking-tight">{t("cond.glossaryTitle")}</h2>
      <p className="mt-1 text-[14.5px] text-muted">{t("cond.glossaryIntro")}</p>
      <dl className="mt-4 grid gap-3 md:grid-cols-2">
        {[...DEFECTS].sort((a, b) => t(`cond.def_${a}`).localeCompare(t(`cond.def_${b}`))).map((d) => (
          <div key={d} className="rounded-[10px] border border-line bg-surface p-4">
            <dt className="text-[14.5px] font-bold">{t(`cond.def_${d}`)}</dt>
            <dd className="mt-1 text-[13.5px] leading-snug text-muted">{t(`cond.def_${d}Text`)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Fixed grade colours (approved). Text colour per grade so every chip reads at ≥ 4.5:1 (audit B-5):
// dark (Aubergine) text on the light grades, white on the dark ones; NM/PO use palette tokens that get lighter in dark mode.
const TONE: Record<string, string> = {
  MT: "bg-[#15803d] text-white",
  NM: "bg-ok text-white dark:text-night",
  EX: "bg-[#4fa36a] text-night",
  GD: "bg-[#c9a227] text-night",
  LP: "bg-[#d97b2b] text-night",
  PL: "bg-[#dc5f2b] text-night",
  PO: "bg-sale text-white dark:text-night",
};
const TONE_DEFAULT = "bg-brand text-on-brand";

/** Noctaris' own condition scale – texts come from admin (only confirmed ones are public). */
export function ConditionGuide() {
  const { t, lang } = useI18n();
  const q = useQuery("condition-guide", async (db) => {
    const { data, error } = await db.from("condition_guide").select("*").order("sort");
    if (error) throw error;
    return data as Row[];
  });
  const rows = q.status === "ok" ? q.data.filter((r) => r.confirmed) : [];
  return (
    <>
      <PageHero compact crumbs={[{ label: t("nav.more") }, { label: t("cond.title") }]} titleA="" titleB={t("cond.title")} text={t("cond.intro")} />
      <div className="container-x py-8">
        <SelfCheck />
        {q.status !== "loading" && <Compare rows={rows} />}
        {q.status === "loading" && <div className="h-60 animate-pulse rounded-tile bg-sunken" />}
        {q.status === "error" && <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}
        {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
        {q.status === "ok" && !rows.length && <StateNotice kind="empty" title={t("cond.soonTitle")} text={t("cond.soonText")} />}
        {rows.length > 0 && (
          <>
            {/* Scale at a glance */}
            <ol className="flex flex-wrap gap-2" aria-label={t("cond.scale")}>
              {rows.map((r, i) => (
                <li key={r.code}>
                  <a href={`#cond-${r.code}`} onClick={(e) => { e.preventDefault(); document.getElementById(`cond-${r.code}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] font-semibold shadow-tile hover:border-brand/40">
                    <span className={cn("grid size-6 place-items-center rounded-full text-[10.5px] font-extrabold", TONE[r.code] ?? TONE_DEFAULT)}>{i + 1}</span>
                    {r.code} · {pick(r, "name", lang)}
                  </a>
                </li>
              ))}
            </ol>
            <ul className="mt-6 space-y-4">
              {rows.map((r) => (
                <li key={r.code} id={`cond-${r.code}`} className="scroll-mt-40">
                 <details open className="group rounded-tile border border-line bg-surface p-5 shadow-tile md:p-6">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 [&::-webkit-details-marker]:hidden">
                    <span className={cn("grid h-12 min-w-12 place-items-center rounded-[12px] px-2 text-[17px] font-extrabold", TONE[r.code] ?? TONE_DEFAULT)}>{r.code}</span>
                    <div>
                      <h2 className="text-[20px] font-extrabold tracking-tight">{pick(r, "name", lang)}</h2>
                      {pick(r, "summary", lang) && <p className="text-[14.5px] text-muted">{pick(r, "summary", lang)}</p>}
                    </div>
                    <LuChevronDown className="ml-auto size-5 text-faint transition group-open:rotate-180" />
                  </summary>
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    {pick(r, "wear", lang) && (
                      <div className="rounded-[10px] bg-ok/8 p-4">
                        <p className="flex items-center gap-2 text-[13px] font-bold text-ok"><LuCheck className="size-4" /> {t("cond.acceptable")}</p>
                        <p className="mt-1 text-[14px]">{pick(r, "wear", lang)}</p>
                      </div>
                    )}
                    {pick(r, "defects", lang) && (
                      <div className="rounded-[10px] bg-low/12 p-4">
                        <p className="flex items-center gap-2 text-[13px] font-bold text-[#a16207] dark:text-low"><LuTriangleAlert className="size-4" /> {t("cond.notAcceptable")}</p>
                        <p className="mt-1 text-[14px]">{pick(r, "defects", lang)}</p>
                      </div>
                    )}
                  </div>
                  {r.images.length > 0 && (
                    <ul className="mt-4 flex gap-3 overflow-x-auto no-scrollbar">
                      {r.images.map((src) => (
                        <li key={src} className="shrink-0"><a href={src} target="_blank" rel="noreferrer"><CardImage src={src} alt={`${r.code} – ${t("cond.example")}`} fit="cover" className="h-44 w-32 rounded-[8px]" /></a></li>
                      ))}
                    </ul>
                  )}
                 </details>
                </li>
              ))}
            </ul>
            <p className="mt-6 flex items-start gap-2 text-[13px] text-muted"><LuShieldCheck className="mt-0.5 size-4 shrink-0" /> {t("cond.note")}</p>
          </>
        )}
        {q.status !== "loading" && <Glossary />}
      </div>
    </>
  );
}
