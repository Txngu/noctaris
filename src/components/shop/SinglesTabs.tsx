// Game row for Single cards and Graded cards: All games · Pokémon · … · Graded Cards.
// Games without cards are hidden (the selected one always stays).
import { useI18n } from "../../lib/i18n";
import { Link, navigate } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { fetchSinglesAll } from "../../data/shop";
import { useSettings } from "../../data/useSettings";
import { GAMES, type Game } from "../../data/types";
import { GameBadge, SlabIcon } from "./GameBadge";
import { cn } from "../../lib/cn";

export function SinglesTabs({ active, counts }: { active: Game | null | "graded"; counts?: { all: number; per: (g: Game) => number; graded: number } }) {
  const { t } = useI18n();
  const q = useQuery("singles-all", fetchSinglesAll);
  const settings = useSettings();
  const ok = q.status === "ok";
  let c = counts;
  if (!c) {
    const min = settings.singles_min_cents ?? 100;
    const list = ok ? q.data.filter((p) => p.stock > 0 || p.status === "preorder") : [];
    const singles = list.filter((p) => p.kind === "single" && p.price_cents >= min);
    c = { all: singles.length, per: (g) => singles.filter((p) => p.game === g).length, graded: list.filter((p) => p.kind === "graded").length };
  }
  const games = GAMES.filter((g) => !ok || c!.per(g) > 0 || active === g);
  const tab = "flex shrink-0 items-center gap-3 rounded-[12px] border px-3.5 py-2.5 text-left shadow-tile transition";
  const on = "border-brand bg-brand text-on-brand";
  const off = "border-line bg-surface hover:border-brand/40";
  return (
    <div className="container-x relative z-10 -mt-5 flex flex-col-reverse gap-2.5 lg:flex-row lg:items-stretch">
      <div role="tablist" aria-label={t("list.game")} className="no-scrollbar flex min-w-0 flex-1 gap-2.5 overflow-x-auto pb-1 pt-0.5">
        {[null, ...games].map((g) => {
          const isOn = active === g;
          return (
            <button key={g ?? "all"} role="tab" aria-selected={isOn} onClick={() => navigate(g ? `/einzelkarten?spiel=${g}` : "/einzelkarten")} className={cn(tab, isOn ? on : off)}>
              <GameBadge game={g} />
              <span>
                <span className="block text-[14px] font-bold leading-tight">{g ? t(`games.${g}`) : t("singles.all")}</span>
                <span className={cn("text-[12px]", isOn ? "opacity-80" : "text-muted")}>{ok ? t("singles.cardsCount", { n: g ? c!.per(g) : c!.all }) : " "}</span>
              </span>
            </button>
          );
        })}
      </div>
      {/* Graded cards have their own page – kept outside the scrolling row so it is always visible. */}
      <Link to="/graded" aria-current={active === "graded" ? "page" : undefined} className={cn(tab, active === "graded" ? on : off)}>
        <span aria-hidden="true" className={cn("grid size-9 place-items-center rounded-full", active === "graded" ? "bg-white/20" : "bg-sunken text-link")}><SlabIcon className="size-5" /></span>
        <span>
          <span className="block text-[14px] font-bold leading-tight">{t("singles.gradedTab")}</span>
          <span className={cn("text-[12px]", active === "graded" ? "opacity-80" : "text-muted")}>{ok ? t("singles.cardsCount", { n: c.graded }) : " "}</span>
        </span>
      </Link>
    </div>
  );
}
