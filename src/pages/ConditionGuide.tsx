import { LuCheck, LuTriangleAlert, LuShieldCheck, LuLightbulb, LuSquareDashed, LuScanLine, LuSparkles, LuRotateCcw, LuRuler } from "react-icons/lu";
import { useI18n, pick } from "../lib/i18n";
import { useQuery } from "../data/useQuery";
import { PageHero } from "../components/layout/PageHero";
import { StateNotice } from "../components/ui/StateNotice";
import { CardImage } from "../components/ui/CardImage";
import { button } from "../components/ui/Button";
import { cn } from "../lib/cn";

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
            <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-brand/10 text-brand"><Icon className="size-[18px]" /></span>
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

const TONE: Record<string, string> = { NM: "bg-ok", EX: "bg-[#4fa36a]", GD: "bg-[#c9a227]", LP: "bg-[#d97b2b]", PO: "bg-sale" };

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
                    <span className={cn("grid size-6 place-items-center rounded-full text-[10.5px] font-extrabold text-white", TONE[r.code] ?? "bg-brand")}>{i + 1}</span>
                    {r.code} · {pick(r, "name", lang)}
                  </a>
                </li>
              ))}
            </ol>
            <ul className="mt-6 space-y-4">
              {rows.map((r) => (
                <li key={r.code} id={`cond-${r.code}`} className="scroll-mt-24 rounded-tile border border-line bg-surface p-5 shadow-tile md:p-6">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={cn("grid h-12 min-w-12 place-items-center rounded-[12px] px-2 text-[17px] font-extrabold text-white", TONE[r.code] ?? "bg-brand")}>{r.code}</span>
                    <div>
                      <h2 className="text-[20px] font-extrabold tracking-tight">{pick(r, "name", lang)}</h2>
                      {pick(r, "summary", lang) && <p className="text-[14.5px] text-muted">{pick(r, "summary", lang)}</p>}
                    </div>
                  </div>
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
                </li>
              ))}
            </ul>
            <p className="mt-6 flex items-start gap-2 text-[13px] text-muted"><LuShieldCheck className="mt-0.5 size-4 shrink-0" /> {t("cond.note")}</p>
          </>
        )}
      </div>
    </>
  );
}
