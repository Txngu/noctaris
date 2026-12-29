// Friendly pages when something does not work (owner, 29 Dec 2026): no internet, a server problem, a page that
// does not exist. A small drawing in the shop's colours, a short sentence, and a way back – never technical text.
import type { ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";
import { ButtonLink, button } from "./Button";

export type IssueKind = "offline" | "error" | "notFound";

/** Two trading cards; the front one shows what happened (no signal, a crack, a question mark). */
export function IssueScene({ kind, className }: { kind: IssueKind; className?: string }) {
  return (
    <svg viewBox="0 0 160 120" className={cn("h-28 w-auto", className)} aria-hidden="true">
      <ellipse cx="80" cy="110" rx="46" ry="5" fill="var(--color-line)" opacity=".7" />
      {/* back card */}
      <g transform="rotate(-11 62 60)">
        <rect x="38" y="16" width="52" height="74" rx="6" fill="var(--color-sunken)" stroke="var(--color-line)" strokeWidth="1.5" />
        <rect x="44" y="22" width="40" height="62" rx="3.5" fill="none" stroke="var(--color-line)" strokeWidth="1.2" />
      </g>
      {/* front card */}
      <g transform="rotate(8 96 60)">
        <rect x="70" y="14" width="54" height="78" rx="6" fill="var(--color-surface)" stroke="var(--color-brand)" strokeWidth="1.8" />
        <rect x="76" y="20" width="42" height="34" rx="3" fill="var(--color-tint)" />
        <rect x="76" y="60" width="30" height="4" rx="2" fill="var(--color-line)" />
        <rect x="76" y="69" width="40" height="4" rx="2" fill="var(--color-line)" />
        <rect x="76" y="78" width="22" height="4" rx="2" fill="var(--color-line)" />
        {kind === "offline" && (
          <g fill="none" stroke="var(--color-brand)" strokeWidth="2.4" strokeLinecap="round">
            <path d="M86 36a16 16 0 0 1 22 0" opacity=".45" />
            <path d="M90.5 41a9.5 9.5 0 0 1 13 0" opacity=".7" />
            <circle cx="97" cy="46" r="1.6" fill="var(--color-brand)" stroke="none" />
            <path d="M85 28l24 22" stroke="var(--color-sale)" />
          </g>
        )}
        {kind === "error" && (
          <path d="M97 20l-4 9 6 5-5 8 4 6-3 6" fill="none" stroke="var(--color-brand)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {kind === "notFound" && (
          <text x="97" y="45" textAnchor="middle" fontSize="22" fontWeight="800" fill="var(--color-brand)">?</text>
        )}
      </g>
    </svg>
  );
}

const TEXT: Record<IssueKind, [string, string]> = {
  offline: ["net.offlineTitle", "net.offlineText"],
  error: ["net.errorTitle", "net.errorText"],
  notFound: ["page.notFoundTitle", "page.notFoundText"],
};

/** A whole page for a problem. `onRetry` defaults to reloading the page. */
export function IssuePage({ kind, onRetry, extra }: { kind: IssueKind; onRetry?: () => void; extra?: ReactNode }) {
  const { t } = useI18n();
  const [title, text] = TEXT[kind];
  return (
    <section className="container-x py-16 md:py-24" role={kind === "notFound" ? undefined : "alert"}>
      <div className="mx-auto max-w-md text-center">
        <IssueScene kind={kind} className="mx-auto" />
        <h1 className="mt-6 text-[26px] font-extrabold tracking-tight md:text-[28px]">{t(title)}</h1>
        <p className="mt-2 text-muted">{t(text)}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          {kind === "notFound"
            ? <ButtonLink to="/einzelkarten">{t("cart.continue")}</ButtonLink>
            : <button onClick={onRetry ?? (() => location.reload())} className={button()}>{t("net.reload")}</button>}
          <ButtonLink to="/" variant="outline">{t("page.home")}</ButtonLink>
        </div>
        {extra}
      </div>
    </section>
  );
}
