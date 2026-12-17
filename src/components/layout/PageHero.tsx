import type { ReactNode } from "react";
import { LuChevronRight } from "react-icons/lu";
import { Link } from "../../lib/router";
import { useI18n } from "../../lib/i18n";
import { CardImage } from "../ui/CardImage";
import { LogoMark } from "./Logo";
import { cn } from "../../lib/cn";

export type HeroArt = { src: string; alt: string }[];

/**
 * Page banner used by category, Einzelkarten, events and conventions pages
 * (references: breadcrumb, black + violet title, intro text, artwork right).
 * The artwork is a PLACEHOLDER fan of real card images until Noctaris
 * provides its own banner images.
 */
export function PageHero({
  crumbs,
  kicker,
  titleA,
  titleB,
  text,
  art = [],
  artShape = "card",
  children,
  compact,
}: {
  crumbs: { label: string; to?: string }[];
  kicker?: string;
  titleA: string;
  titleB: string;
  text?: string;
  art?: HeroArt;
  /** "box": sealed products (square, whole product visible) instead of fanned cards. */
  artShape?: "card" | "box";
  children?: ReactNode;
  compact?: boolean;
}) {
  const { t } = useI18n();
  return (
    <section className="relative isolate overflow-hidden border-b border-line">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(70%_130%_at_85%_30%,#ecdfff_0%,#f6efff_40%,#fdf4f8_70%,#faf9fd_100%)] dark:bg-[radial-gradient(60%_120%_at_80%_40%,#3a1f8a_0%,#1a1042_45%,#0b0a16_100%)]" />
      <LogoMark className="absolute -right-24 top-1/2 -z-10 size-[460px] -translate-y-1/2 text-link opacity-[0.06] dark:opacity-[0.12]" />

      {art.length > 0 && (
        <div className="pointer-events-none absolute inset-y-0 right-[3%] hidden w-[38%] md:block" aria-hidden="true">
          {art.slice(0, 3).map((c, i) => (
            <span
              key={i}
              className={artShape === "box" ? "absolute top-1/2 aspect-square h-[70%] rounded-[12px] bg-white/90 p-2 shadow-[0_24px_44px_-14px_rgb(40_20_110/0.35)] dark:bg-white/10" : "absolute top-1/2 aspect-[63/88] h-[86%] rounded-[4.5%/3.2%] shadow-[0_24px_44px_-14px_rgb(40_20_110/0.45)]"}
              style={{
                right: `${(artShape === "box" ? [52, 26, 0] : [46, 22, 0])[i] ?? 0}%`,
                transform: `translateY(-50%) rotate(${(artShape === "box" ? [-4, 0, 4] : [-9, 3, 12])[i] ?? 0}deg)`,
                zIndex: i === 1 ? 2 : 1,
              }}
            >
              <CardImage src={c.src} alt="" fit={artShape === "box" ? "contain" : "cover"} className="size-full rounded-[inherit] bg-transparent" />
            </span>
          ))}
        </div>
      )}

      <div className={cn("container-x relative", compact ? "py-6 md:py-8" : "py-7 md:py-10")}>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[13px] text-muted">
          <Link to="/" className="hover:text-link">{t("list.home")}</Link>
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              <LuChevronRight className="size-3.5 text-faint" />
              {c.to ? <Link to={c.to} className="hover:text-link">{c.label}</Link> : <span className="text-ink" aria-current="page">{c.label}</span>}
            </span>
          ))}
        </nav>
        <div className="max-w-[640px]">
          {kicker && <p className="kicker mt-5">{kicker}</p>}
          <h1 className={cn("display text-[36px] sm:text-[46px] lg:text-[52px]", kicker ? "mt-2" : "mt-4")}>
            {titleA}
            <span className="text-link dark:text-link">{titleB}</span>
          </h1>
          {text && <p className="mt-3 max-w-[560px] text-[15.5px] leading-relaxed text-muted">{text}</p>}
          {children && <div className="mt-6">{children}</div>}
        </div>
      </div>
    </section>
  );
}
