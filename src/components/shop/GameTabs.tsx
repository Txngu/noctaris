// Game row for listing pages (e.g. Sealed products): All games · Pokémon · One Piece · … – same look as the
// Single cards row, so the visitor can switch game without leaving the page.
import { useI18n } from "../../lib/i18n";
import { navigate } from "../../lib/router";
import { GAMES, NOT_SEALED, type Game } from "../../data/types";
import { useQuery } from "../../data/useQuery";
import { GAME_STYLE } from "../db/games";
import { cn } from "../../lib/cn";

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
  const q = useQuery(`gametabs:${base}`, sealedCounts);
  const counts = q.status === "ok" ? q.data : undefined;
  const games = GAMES.filter((g) => !counts || (counts.get(g) ?? 0) > 0 || active === g);
  const total = counts ? [...counts.values()].reduce((a, b) => a + b, 0) : null;
  return (
    <div className="container-x relative z-10 -mt-5">
      <div role="tablist" aria-label={t("list.game")} className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1 pt-0.5">
        {([null, ...games] as (Game | null)[]).map((g) => {
          const on = active === g;
          const style = g ? GAME_STYLE[g as keyof typeof GAME_STYLE] : null;
          const n = g ? counts?.get(g) : total;
          return (
            <button key={g ?? "all"} role="tab" aria-selected={on} onClick={() => navigate(g ? `${base}?spiel=${g}` : base)}
              className={cn("flex shrink-0 items-center gap-3 rounded-[12px] border px-3.5 py-2.5 text-left shadow-tile transition", on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface hover:border-brand/40")}>
              <span className="grid size-9 place-items-center rounded-full text-[11px] font-extrabold text-white" style={{ background: style?.bg ?? "linear-gradient(150deg,var(--t-special-rarity),var(--t-primary))" }}>
                {g ? (style!.mark.match(/[A-Za-zé]/g) ?? []).slice(0, 2).join("").toUpperCase() : "★"}
              </span>
              <span>
                <span className="block text-[14px] font-bold leading-tight">{g ? t(`games.${g}`) : t("singles.all")}</span>
                {n != null && <span className={cn("text-[12px]", on ? "opacity-80" : "text-muted")}>{t("list.productsCount", { n })}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
