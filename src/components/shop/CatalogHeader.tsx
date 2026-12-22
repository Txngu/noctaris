// Compact header for catalogue pages (Single cards, Graded, Sealed, New, Pre-orders) – owner, 22 Dec 2026:
// customers should see at once that they are browsing a catalogue; the first row of products stays above the fold.
// Neutral brand background, breadcrumb, one title. The big game banner stays on the game page (/spiel/<game>).
import type { ReactNode } from "react";
import { LuChevronRight } from "react-icons/lu";
import { Link } from "../../lib/router";
import { useI18n } from "../../lib/i18n";
import { BackButton } from "../ui/BackButton";

export function CatalogHeader({ game, section, sectionTo, extra }: {
  /** Game key or null for all games. */
  game: string | null;
  /** Section name, e.g. "Single cards". */
  section: string;
  /** Link of the section without a game (for the breadcrumb). */
  sectionTo: string;
  /** Small line under the title (e.g. a count). */
  extra?: ReactNode;
}) {
  const { t } = useI18n();
  const gameName = game ? t(`games.${game}`) : null;
  const title = gameName ? t("list.headerTitle", { game: gameName, section }) : section;
  return (
    <header className="border-b border-line bg-surface">
      <div className="container-x py-4 md:py-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <BackButton fallback="/" />
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
            <Link to="/" className="hover:text-link hover:underline">{t("list.home")}</Link>
            <LuChevronRight aria-hidden="true" className="size-3.5" />
            {gameName ? (
              <>
                <Link to={`/spiel/${game}`} className="hover:text-link hover:underline">{gameName}</Link>
                <LuChevronRight aria-hidden="true" className="size-3.5" />
                <Link to={sectionTo} className="hover:text-link hover:underline">{section}</Link>
              </>
            ) : (
              <span aria-current="page" className="text-ink">{section}</span>
            )}
          </nav>
        </div>
        <h1 className="mt-2.5 text-[26px] font-extrabold leading-tight tracking-tight md:text-[30px]">{title}</h1>
        {extra && <p className="mt-1 text-[13.5px] text-muted">{extra}</p>}
      </div>
    </header>
  );
}
