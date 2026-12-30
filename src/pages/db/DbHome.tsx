import { useAuth } from "../../lib/auth";
import { LuArrowRight, LuLibrary } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { fetchGameStats, TCG_GAMES, type GameStats, type TcgGame } from "../../data/catalog";
import { GAME_STYLE } from "../../components/db/games";
import { formatDate } from "../../components/db/Price";
import { StateNotice } from "../../components/ui/StateNotice";
import { button } from "../../components/ui/Button";
import { LogoMark } from "../../components/layout/Logo";

const norm = (v: string) => v.normalize("NFD").replace(/[^a-z!]/gi, "").toLowerCase();

function GameTile({ id, stats }: { id: TcgGame; stats?: GameStats }) {
  const { t, lang } = useI18n();
  const s = GAME_STYLE[id];
  const has = !!stats && stats.set_count > 0;
  const nf = new Intl.NumberFormat(lang);
  return (
    <Link
      to={`/cards/${id}`}
      className="group relative isolate flex min-h-[230px] flex-col justify-between overflow-hidden rounded-tile p-5 text-white shadow-tile transition-shadow hover:shadow-pop"
    >
      <span className="absolute inset-0 -z-20" style={{ background: s.bg }} />
      <span className="absolute inset-0 -z-10 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
      <LogoMark className="absolute -right-10 -top-10 -z-10 size-48 text-white opacity-[0.12] transition-transform duration-700 group-hover:rotate-45" />
      <span
        /* yellow top of the Pokémon tile → dark name, same rule as the Pokémon banner (audit B-1) */
        className={`text-[26px] leading-none ${id === "pokemon" ? "text-[#2a1700]" : "drop-shadow-sm"} ${s.markClass}`}
        style={s.serif ? { fontFamily: '"Cinzel", Georgia, serif' } : undefined}
      >
        {s.mark}
      </span>
      <span>
        {norm(s.mark) !== norm(stats?.name ?? t(`games.${id}`)) && (
          <span className="block text-[17px] font-bold">{stats?.name ?? t(`games.${id}`)}</span>
        )}
        {has ? (
          <span className="mt-1 flex gap-4 text-[13px] text-white/85">
            <span><b className="font-bold text-white">{nf.format(stats!.set_count)}</b> {t("db.sets")}</span>
            <span><b className="font-bold text-white">{nf.format(stats!.card_count)}</b> {t("db.cards")}</span>
          </span>
        ) : (
          <span className="mt-1 block text-[13px] text-white/75">{t("db.noData")}</span>
        )}
        <span className="mt-3 flex items-center justify-between text-[12px] text-white/70">
          <span>
            {stats?.last_sync ? t("db.updated", { date: formatDate(stats.last_sync, lang) ?? "" }) : ""}
          </span>
          <span className="grid size-9 place-items-center rounded-full bg-white text-night transition-transform group-hover:translate-x-0.5">
            <LuArrowRight className="size-4" />
          </span>
        </span>
      </span>
    </Link>
  );
}

export function DbHome() {
  const { t } = useI18n();
  // My collection is only reachable for signed-in customers (account area).
  const { user } = useAuth();
  const q = useQuery("tcg-game-stats", fetchGameStats);
  const byId = new Map(q.status === "ok" ? q.data.map((g) => [g.id, g]) : []);

  return (
    <>
      <section className="relative isolate overflow-hidden border-b border-line bg-[radial-gradient(80%_120%_at_85%_20%,#efe6ff_0%,#faf9fd_60%)] dark:bg-[radial-gradient(70%_120%_at_85%_20%,#2a1766_0%,#0b0a16_65%)]">
        <LogoMark className="absolute -right-24 top-1/2 -z-10 size-[440px] -translate-y-1/2 text-link opacity-[0.07]" />
        <div className="container-x py-12 md:py-16">
          <p className="kicker">{t("db.kicker")}</p>
          <h1 className="display mt-3 text-[40px] sm:text-[52px]">
            {t("db.title1")} <span className="text-link dark:text-link">{t("db.title2")}</span>
          </h1>
          <p className="mt-4 max-w-xl text-[16px] leading-relaxed text-muted">{t("db.intro")}</p>
          {user && (
            <Link to="/collection" className={`${button({ variant: "outline", size: "lg" })} mt-7`}>
              <LuLibrary className="size-5" /> {t("db.collection")}
            </Link>
          )}
        </div>
      </section>

      <section className="container-x py-8 md:py-10">
        {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />}
        {q.status === "error" && (
          <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />
        )}
        {(q.status === "ok" || q.status === "loading") && (
          <ul className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4" aria-busy={q.status === "loading"}>
            {TCG_GAMES.map((g) => (
              <li key={g}>
                <GameTile id={g} stats={byId.get(g)} />
              </li>
            ))}
          </ul>
        )}
        {q.status === "ok" && q.data.every((g) => g.set_count === 0) && (
          <p className="mt-6 text-center text-[13.5px] text-muted">{t("db.noDataText")}</p>
        )}
      </section>
    </>
  );
}
