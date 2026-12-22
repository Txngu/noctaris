// Game row for Single cards and Graded cards: All games · Pokémon · … · Graded Cards.
// All 5 games are always shown (owner, 22 Dec 2026).
import { useI18n } from "../../lib/i18n";
import { navigate } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { fetchSinglesAll } from "../../data/shop";
import { useSettings } from "../../data/useSettings";
import { GAMES, type Game } from "../../data/types";
import { GameTab, GameTabLink } from "./GameTab";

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
  // Always all 5 games, also when one has no products yet (owner, 22 Dec 2026).
  const games = GAMES;
  const count = (n: number) => (ok ? t("singles.cardsCount", { n }) : "\u00a0");
  return (
    <div className="container-x relative z-10 -mt-5 flex flex-col-reverse gap-2 lg:flex-row lg:items-stretch">
      <div role="tablist" aria-label={t("list.game")} className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1 pt-0.5">
        {[null, ...games].map((g) => (
          <GameTab
            key={g ?? "all"}
            game={g}
            on={active === g}
            onClick={() => navigate(g ? `/einzelkarten?spiel=${g}` : "/einzelkarten")}
            label={g ? t(`games.${g}`) : t("singles.all")}
            sub={count(g ? c!.per(g) : c!.all)}
          />
        ))}
      </div>
      {/* Graded cards have their own page – kept outside the scrolling row so it is always visible. */}
      <GameTabLink to="/graded" on={active === "graded"} label={t("singles.gradedTab")} sub={count(c.graded)} className="self-start lg:self-auto" />
    </div>
  );
}
