import type { CSSProperties } from "react";
import { useI18n } from "../../lib/i18n";
import { ART } from "../../data/art";
import { ButtonLink } from "../ui/Button";
import { CardImage } from "../ui/CardImage";

/** A graded-card slab drawn in CSS around a real card image (placeholder art). */
function Slab({ src, label, grade, className, style }: { src: string; label: string; grade: string; className?: string; style?: CSSProperties }) {
  return (
    <div
      className={`absolute w-[150px] rounded-[10px] border border-white/70 bg-gradient-to-b from-white/90 to-white/60 p-2 shadow-[0_24px_40px_-12px_rgb(30_20_80/0.45)] backdrop-blur-sm dark:border-white/20 dark:from-white/20 dark:to-white/5 lg:w-[170px] ${className ?? ""}`}
      style={style}
      aria-hidden="true"
    >
      <div className="mb-2 flex items-center justify-between rounded-[5px] bg-white px-2 py-1.5 text-[8.5px] font-bold text-[#12122a] ring-1 ring-[#d9534f]/50">
        <span className="truncate">{label}</span>
        <span className="text-[13px] font-extrabold text-[#c62f2a]">{grade}</span>
      </div>
      <CardImage src={src} alt="" fit="cover" className="aspect-[63/88] rounded-[4px] bg-transparent" />
    </div>
  );
}

/** Deck boxes drawn as simple shapes – placeholder until real product photos exist. */
function DeckBoxes() {
  const box = "absolute rounded-[10px] shadow-[0_24px_40px_-14px_rgb(0_0_0/0.55)]";
  return (
    <div aria-hidden="true" className="absolute inset-y-0 right-0 w-[52%]">
      <div className={`${box} bottom-[16%] right-[38%] h-[46%] w-[34%] bg-gradient-to-br from-[#2b2840] to-[#0f0e1a]`}>
        <div className="absolute inset-x-0 top-[22%] h-px bg-white/10" />
      </div>
      <div className={`${box} bottom-[10%] right-[10%] h-[62%] w-[38%] bg-gradient-to-br from-[#8a63ff] to-[#3c1ca8]`}>
        <div className="absolute inset-x-0 top-[20%] h-px bg-white/25" />
        <svg viewBox="0 0 64 64" className="absolute left-1/2 top-[52%] size-10 -translate-x-1/2 -translate-y-1/2 opacity-40">
          <path fill="#fff" d="M32 4l3.6 24.4L60 32l-24.4 3.6L32 60l-3.6-24.4L4 32l24.4-3.6z" />
        </svg>
      </div>
      <div className={`${box} bottom-[6%] right-[48%] h-[30%] w-[30%] bg-gradient-to-br from-[#1d1b2e] to-[#07060d]`} />
    </div>
  );
}

export function PromoBanners() {
  const { t } = useI18n();
  return (
    <section className="container-x grid gap-4 lg:grid-cols-2 lg:gap-5">
      <article className="relative isolate min-h-[250px] overflow-hidden rounded-banner border border-line bg-[linear-gradient(110deg,#fbfaff_0%,#f4efff_55%,#e9e0ff_100%)] shadow-tile dark:bg-[linear-gradient(110deg,#14132a_0%,#1d1645_60%,#2c1a6d_100%)]">
        <div className="relative z-10 sm:max-w-[52%] p-7 md:p-9">
          <p className="kicker">{t("promo.gradedKicker")}</p>
          <h2 className="mt-2 text-[24px] font-extrabold leading-tight tracking-tight md:text-[27px]">{t("promo.gradedTitle")}</h2>
          <p className="mt-2 text-[14px] text-muted">{t("promo.gradedText")}</p>
          <ButtonLink to="/graded" variant="light" className="mt-6">
            {t("promo.gradedCta")}
          </ButtonLink>
        </div>
        <div className="absolute inset-y-0 right-0 hidden w-[48%] sm:block">
          <Slab src={ART.charizard.src} label="CHARIZARD EX · 151" grade="10" className="right-[38%] top-[16%] -rotate-[8deg]" />
          <Slab src={ART.pikachu.src} label="PIKACHU · 151" grade="10" className="right-[6%] top-[10%] rotate-[6deg]" />
        </div>
      </article>

      <article className="relative isolate min-h-[250px] overflow-hidden rounded-banner border border-line bg-[linear-gradient(110deg,#ffffff_0%,#f6f5fa_60%,#ecebf3_100%)] shadow-tile dark:bg-[linear-gradient(110deg,#1b1440_0%,#2a1a6b_60%,#3b22a0_100%)]">
        <div className="relative z-10 sm:max-w-[56%] p-7 md:p-9">
          <p className="kicker">{t("promo.accKicker")}</p>
          <h2 className="mt-2 text-[24px] font-extrabold leading-tight tracking-tight md:text-[27px]">{t("promo.accTitle")}</h2>
          <p className="mt-2 text-[14px] text-muted">{t("promo.accText")}</p>
          <ButtonLink to="/zubehoer" variant="light" className="mt-6">
            {t("promo.accCta")}
          </ButtonLink>
        </div>
        <div className="hidden sm:block">
          <DeckBoxes />
        </div>
      </article>
    </section>
  );
}
