// Game row for listing pages (e.g. Sealed products): All games · Pokémon · One Piece · … – same look as the
// Single cards row, so the visitor can switch game without leaving the page.
import { useI18n } from "../../lib/i18n";
import { navigate } from "../../lib/router";
import { GAMES, NOT_SEALED, type Game } from "../../data/types";
import { useQuery } from "../../data/useQuery";
import { GameTab } from "./GameTab";

/** Sealed products per game – counted for ALL games, so the numbers stay when a game tab is open. */
async function sealedCounts(db: import("@supabase/supabase-js").SupabaseClient) {
  const m = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("products").select("game").not("kind", "in", `(${NOT_SEALED.join(",")})`).neq("status", "draft").range(from, from + 999);
    if (error) throw error;
    for (const r of (data ?? []) as { game: string }[]) m.set(r.game, (m.get(r.game) ?? 0) + 1);
    if ((data ?? []).length < 1000) break;
  }
  return m;
}

export function GameTabs({ base, active }: { base: string; active: Game | null }) {
  const { t } = useI18n();
  // Counts are sealed products – only shown on the Sealed pages (New / Pre-orders use the row without numbers).
  const q = useQuery(`gametabs:${base}`, (db) => (base === "/sealed" ? sealedCounts(db) : Promise.resolve(null)));
  const counts = q.status === "ok" && q.data ? q.data : undefined;
  // Always all 5 games, also when one has no products yet (owner, 22 Dec 2026).
  const games = GAMES;
  const total = counts ? [...counts.values()].reduce((a, b) => a + b, 0) : null;
  return (
    <div className="container-x relative z-10 -mt-5">
      <div role="tablist" aria-label={t("list.game")} className="no-scrollbar flex gap-2 overflow-x-auto pb-1 pt-0.5">
        {([null, ...games] as (Game | null)[]).map((g) => {
          const n = g ? counts?.get(g) : total;
          return (
            <GameTab
              key={g ?? "all"}
              game={g}
              on={active === g}
              onClick={() => navigate(g ? `${base}?spiel=${g}` : base)}
              label={g ? t(`games.${g}`) : t("singles.all")}
              sub={base !== "/sealed" ? undefined : n != null ? t("list.productsCount", { n }) : "\u00a0"}
            />
          );
        })}
      </div>
    </div>
  );
}
