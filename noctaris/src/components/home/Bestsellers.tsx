import { useRef, useState } from "react";
import { LuArrowLeft, LuArrowRight, LuCrown } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useQuery } from "../../data/useQuery";
import { fetchBestsellers } from "../../data/queries";
import type { Game } from "../../data/types";
import { cn } from "../../lib/cn";
import { ProductTile, ProductTileSkeleton } from "../product/ProductTile";
import { StateNotice } from "../ui/StateNotice";
import { button } from "../ui/Button";

const TABS: (Game | "all")[] = ["all", "pokemon", "onepiece", "magic", "yugioh", "accessories"];
const SHORT: Record<string, string> = { magic: "Magic" };

export function Bestsellers() {
  const { t } = useI18n();
  const [tab, setTab] = useState<Game | "all">("all");
  const rail = useRef<HTMLUListElement>(null);
  const q = useQuery(`bestsellers-${tab}`, (db) => fetchBestsellers(db, tab));

  const scroll = (dir: 1 | -1) => {
    const el = rail.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <section className="container-x" aria-labelledby="bestseller-title">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h2 id="bestseller-title" className="flex items-center gap-3 text-[24px] font-extrabold tracking-tight">
          <LuCrown className="size-7 stroke-[1.75] text-brand" />
          {t("bestseller.title")}
        </h2>
        <div className="flex min-w-0 max-w-full items-center gap-3 md:ml-auto">
          <div role="tablist" aria-label={t("bestseller.title")} className="no-scrollbar -mx-1 flex min-w-0 gap-1 overflow-x-auto px-1">
            {TABS.map((g) => (
              <button
                key={g}
                role="tab"
                aria-selected={tab === g}
                onClick={() => setTab(g)}
                className={cn(
                  "h-9 shrink-0 rounded-[8px] px-3.5 text-[13.5px] font-semibold transition",
                  tab === g ? "bg-tint text-tint-ink" : "text-muted hover:bg-sunken hover:text-ink",
                )}
              >
                {g === "all" ? t("bestseller.all") : SHORT[g] ?? t(`games.${g}`)}
              </button>
            ))}
          </div>
          <div className="hidden gap-1.5 md:flex">
            <button onClick={() => scroll(-1)} aria-label={t("bestseller.prev")} className={cn(button({ variant: "outline", size: "sm" }), "size-9 px-0")}>
              <LuArrowLeft className="size-4" />
            </button>
            <button onClick={() => scroll(1)} aria-label={t("bestseller.next")} className={cn(button({ variant: "outline", size: "sm" }), "size-9 px-0")}>
              <LuArrowRight className="size-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="mt-5" role="tabpanel">
        {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
        {q.status === "error" && (
          <StateNotice
            kind="error"
            title={t("state.error")}
            action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>}
          />
        )}
        {q.status === "ok" && q.data.length === 0 && <StateNotice kind="empty" title={t("state.emptyTitle")} text={t("state.emptyText")} />}
        {(q.status === "loading" || (q.status === "ok" && q.data.length > 0)) && (
          <ul
            ref={rail}
            aria-busy={q.status === "loading"}
            className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-4 pb-2 md:mx-0 md:px-0 lg:gap-3.5"
          >
            {(q.status === "loading" ? Array.from({ length: 6 }, () => null) : q.data).map((p, i) => (
              <li key={p?.id ?? i} className="flex w-[62vw] max-w-[260px] shrink-0 snap-start sm:w-[calc((100%-2*0.75rem)/3)] lg:w-[calc((100%-5*0.875rem)/6)]">
                {p ? <ProductTile product={p} className="w-full" /> : <ProductTileSkeleton />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
