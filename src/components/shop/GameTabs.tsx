// Game row under the catalogue header (Single cards, Graded, Sealed, New, Pre-orders).
// Text-only buttons, always all 5 games, no counts, no Graded button (Graded has its own menu entry) –
// owner, 22 Dec 2026. Selected game = its own colour (GAME_SELECTED), "All games" = Plum.
import { useI18n } from "../../lib/i18n";
import { navigate } from "../../lib/router";
import { GAMES, type Game } from "../../data/types";
import { GameTab } from "./GameTab";

export function GameTabs({ base, active }: { base: string; active: Game | null }) {
  const { t } = useI18n();
  return (
    <div className="container-x pt-4">
      <div role="tablist" aria-label={t("list.game")} className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-0.5">
        {([null, ...GAMES] as (Game | null)[]).map((g) => (
          <GameTab
            key={g ?? "all"}
            game={g}
            on={active === g}
            onClick={() => navigate(g ? `${base}?spiel=${g}` : base)}
            label={g ? t(`games.${g}`) : t("singles.all")}
          />
        ))}
      </div>
    </div>
  );
}
