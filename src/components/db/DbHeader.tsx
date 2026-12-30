import { useAuth } from "../../lib/auth";
import type { ReactNode } from "react";
import { LuChevronRight, LuLibrary } from "react-icons/lu";
import { Link } from "../../lib/router";
import { useI18n } from "../../lib/i18n";
import { button } from "../ui/Button";
import { cn } from "../../lib/cn";
import { BackButton } from "../ui/BackButton";

export type Crumb = { label: string; to?: string };

/** Page head used by every Kartendatenbank page: breadcrumb, title, optional side slot. */
export function DbHeader({ crumbs, title, children, side }: { crumbs: Crumb[]; title: ReactNode; children?: ReactNode; side?: ReactNode }) {
  const { t } = useI18n();
  // My collection is only reachable for signed-in customers (account area).
  const { user } = useAuth();
  return (
    <header className="border-b border-line bg-surface">
      <div className="container-x py-6 md:py-8">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* Opened directly → the closest level above (set → game sets → card database). */}
        <BackButton fallback={[...crumbs].reverse().find((c) => c.to)?.to ?? "/cards"} />
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[13px] text-muted">
          <Link to="/" className="hover:text-link">Noctaris</Link>
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              <LuChevronRight className="size-3.5 text-faint" />
              {c.to ? (
                <Link to={c.to} className="hover:text-link">{c.label}</Link>
              ) : (
                <span className="text-ink" aria-current="page">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[28px] font-extrabold leading-tight tracking-tight md:text-[36px]">{title}</h1>
            {children}
          </div>
          {side ?? (user && (
            <Link to="/collection" className={cn(button({ variant: "outline", size: "md" }))}>
              <LuLibrary className="size-[18px]" /> {t("db.collection")}
            </Link>
          ))}
        </div>
      </div>
    </header>
  );
}
