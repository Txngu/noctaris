import { LuArrowRight } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { ART } from "../../data/art";
import { CardImage } from "../ui/CardImage";
import { LogoMark } from "../layout/Logo";

type Tile = { key: string; title: string; to: string; bg: string; card?: { src: string; alt: string } };

// Placeholder scenes: a colour per game + real card art where a free source exists.
const TILES: Tile[] = [
  { key: "pokemon", title: "games.pokemon", to: "/spiel/pokemon", bg: "linear-gradient(155deg,#ffd75e 0%,#f3a514 55%,#a8580a 100%)", card: ART.pikachu },
  { key: "onepiece", title: "games.onepiece", to: "/spiel/onepiece", bg: "linear-gradient(155deg,#f0616b 0%,#b3243a 55%,#4d0c1d 100%)" },
  { key: "magic", title: "games.magic", to: "/spiel/magic", bg: "linear-gradient(155deg,#5b74e8 0%,#2a3394 55%,#0f1240 100%)", card: ART.blackLotus },
  { key: "yugioh", title: "games.yugioh", to: "/spiel/yugioh", bg: "linear-gradient(155deg,#b38cff 0%,#6b2fd6 55%,#2a0c63 100%)" },
  { key: "singles", title: "nav.singles", to: "/einzelkarten", bg: "linear-gradient(155deg,#8f6bff 0%,#4b26c4 55%,#1b0d55 100%)", card: ART.charizard },
  { key: "accessories", title: "nav.accessories", to: "/zubehoer", bg: "linear-gradient(155deg,#4a4766 0%,#22203a 55%,#0c0b17 100%)" },
];

export function CategoryTiles() {
  const { t } = useI18n();
  return (
    <section aria-label={t("nav.games")} className="container-x">
      <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 lg:grid-cols-6 lg:gap-3.5">
        {TILES.map((tile) => (
          <li key={tile.key} className="w-[44vw] max-w-[220px] shrink-0 snap-start md:w-auto md:max-w-none">
            <Link
              to={tile.to}
              className="group relative isolate block aspect-[4/5] overflow-hidden rounded-tile shadow-tile md:aspect-[5/6] lg:aspect-[4/5]"
            >
              <span className="absolute inset-0 -z-20" style={{ background: tile.bg }} />
              <LogoMark className="absolute -right-8 -top-8 -z-10 size-48 text-white opacity-[0.12] transition-transform duration-700 group-hover:rotate-45" />
              {tile.card && (
                <span className="absolute left-1/2 top-[9%] -z-10 aspect-[63/88] w-[58%] -translate-x-1/2 rotate-[-6deg] rounded-[4.5%/3.2%] shadow-[0_18px_30px_-8px_rgb(0_0_0/0.5)] transition-transform duration-500 group-hover:-translate-y-1 group-hover:rotate-[-3deg]">
                  <CardImage src={tile.card.src} alt="" className="size-full rounded-[inherit] bg-transparent" fit="cover" />
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 -z-10 h-3/5 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />
              <span className="flex h-full items-end justify-between gap-2 p-4">
                <span className="min-w-0 text-white">
                  <span className="block text-[17px] font-bold leading-tight tracking-tight lg:text-[18px]">{t(tile.title)}</span>
                  <span className="mt-1 block text-[12.5px] leading-snug text-white/80">{t(`tiles.${tile.key}`)}</span>
                </span>
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-[#12122a] transition-transform group-hover:translate-x-0.5">
                  <LuArrowRight className="size-4" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
