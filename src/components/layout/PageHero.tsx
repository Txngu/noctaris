import type { ReactNode } from "react";
import { LuChevronRight } from "react-icons/lu";
import { Link } from "../../lib/router";
import { useI18n } from "../../lib/i18n";
import { CardImage } from "../ui/CardImage";
import { LogoMark } from "./Logo";
import { cn } from "../../lib/cn";
import { BackButton } from "../ui/BackButton";
import { GAME_PATTERN, GAME_STYLE, NOCTARIS_BANNER } from "../db/games";
import type { TcgGame } from "../../data/catalog";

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
  catalog,
  back = "/",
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
  /**
   * Catalogue pages (Single cards, Graded, Sealed): the game-page banner look – the game's own colours when a game
   * is chosen, otherwise the Noctaris night colours of the active theme (no game branding).
   */
  catalog?: { game: TcgGame | null | undefined };
  /** Where "Back" goes when the page was opened directly; false = no Back button. */
  back?: string | false;
}) {
  const { t } = useI18n();
  const g = catalog?.game ?? null;
  const bright = g === "pokemon"; // yellow backdrop → dark text, like the Pokémon game page
  const tone = catalog ? (bright ? "text-[#2a1700]" : "text-white") : "";
  const soft = catalog ? (bright ? "text-[#2a1700]/75" : "text-white/80") : "text-muted";
  return (
    <section className={cn("relative isolate overflow-hidden", catalog ? tone : "border-b border-line")} style={catalog ? { background: g ? GAME_STYLE[g].bg : NOCTARIS_BANNER.bg } : undefined}>
      {catalog ? (
        <>
          <div className="absolute inset-0 -z-10" style={g ? GAME_PATTERN[g] : NOCTARIS_BANNER.pattern} aria-hidden="true" />
          {!bright && <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(8,6,25,0.45),rgba(8,6,25,0.1)_55%,transparent)]" aria-hidden="true" />}
          <div className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-black/30 to-transparent" aria-hidden="true" />
          {!g && <LogoMark className="absolute -right-24 top-1/2 -z-10 size-[460px] -translate-y-1/2 text-white opacity-[0.07]" />}
        </>
      ) : (
        <>
          <div className="absolute inset-0 -z-10 bg-[radial-gradient(70%_130%_at_85%_30%,#ecdfff_0%,#f6efff_40%,#fdf4f8_70%,#faf9fd_100%)] dark:bg-[radial-gradient(60%_120%_at_80%_40%,#3a1f8a_0%,#1a1042_45%,#0b0a16_100%)]" />
          <LogoMark className="absolute -right-24 top-1/2 -z-10 size-[460px] -translate-y-1/2 text-link opacity-[0.06] dark:opacity-[0.12]" />
        </>
      )}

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
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {back !== false && <BackButton fallback={back} tone={catalog ? (bright ? "onBright" : "onDark") : "light"} />}
          <nav aria-label="Breadcrumb" className={cn("flex flex-wrap items-center gap-1 text-[13px]", soft)}>
            <Link to="/" className={catalog ? "hover:underline" : "hover:text-link"}>{t("list.home")}</Link>
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                <LuChevronRight className={cn("size-3.5", !catalog && "text-faint")} />
                {c.to ? <Link to={c.to} className={catalog ? "hover:underline" : "hover:text-link"}>{c.label}</Link> : <span className={catalog ? tone : "text-ink"} aria-current="page">{c.label}</span>}
              </span>
            ))}
          </nav>
        </div>
        <div className="max-w-[640px]">
          {kicker && <p className={cn("kicker mt-5", catalog && soft)}>{kicker}</p>}
          <h1 className={cn("display text-[36px] sm:text-[46px] lg:text-[52px]", kicker ? "mt-2" : "mt-4", catalog && !bright && "drop-shadow-[0_2px_12px_rgba(0,0,0,0.25)]", catalog && tone)}>
            {titleA}
            <span className={catalog ? (bright ? "text-[#7a3d00]" : "text-white/75") : "text-link dark:text-link"}>{titleB}</span>
          </h1>
          {/* Catalogue banners (Single cards / Graded / Sealed) always have the same height, so switching between them
              doesn't make the page below jump: text is kept to two lines and reserves two lines. */}
          {text && <p className={cn("mt-3 max-w-[560px] text-[15.5px] leading-relaxed", catalog ? cn("line-clamp-2 min-h-[3.25em]", bright ? "text-[#2a1700]/85" : "text-white/90") : "text-muted")}>{text}</p>}
          {catalog && !text && <p aria-hidden="true" className="mt-3 min-h-[3.25em] text-[15.5px]" />}
          {children && <div className="mt-6">{children}</div>}
        </div>
      </div>
    </section>
  );
}
