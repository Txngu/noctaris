import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";

/** Games Noctaris sells – typographic placeholders for the official game logos. */
const ITEMS = [
  { name: "Pokémon", to: "/spiel/pokemon", font: "font-extrabold tracking-tight" },
  { name: "ONE PIECE", to: "/spiel/onepiece", font: "font-extrabold tracking-[0.02em]" },
  { name: "MAGIC", to: "/spiel/magic", font: "font-semibold tracking-[0.12em]", serif: true },
  { name: "Yu-Gi-Oh!", to: "/spiel/yugioh", font: "font-extrabold italic tracking-tight" },
  { name: "Lorcana", to: "/spiel/lorcana", font: "font-semibold italic tracking-[0.02em]", serif: true },
  { name: "DIGIMON", to: "/spiel/digimon", font: "font-extrabold tracking-[0.06em]" },
  { name: "RIFTBOUND", to: "/spiel/riftbound", font: "font-bold tracking-[0.14em]" },
];

/**
 * Endless scrolling row: the content is rendered twice and moved by half its width, so it loops without a jump.
 * Pauses on hover/focus; stands still for people who prefer reduced motion.
 */
function Marquee({ children, seconds, reverse, label, repeat = 1 }: { children: React.ReactNode; seconds: number; reverse?: boolean; label: string; repeat?: number }) {
  // Each half must be wider than the screen, otherwise a gap shows – short lists are repeated.
  const half = Array.from({ length: repeat }, (_, i) => <div key={i} className="flex shrink-0 items-center">{children}</div>);
  return (
    <div className="marquee group relative overflow-hidden" aria-label={label}>
      <div className="marquee-track flex w-max" style={{ animationDuration: `${seconds}s`, animationDirection: reverse ? "reverse" : "normal" }}>
        <div className="flex shrink-0">{half}</div>
        <div className="flex shrink-0" aria-hidden="true" inert>{half}</div>
      </div>
    </div>
  );
}

export function GameStrip() {
  const { t } = useI18n();
  return (
    <section className="border-y border-line py-6" aria-label={t("nav.games")}>
      <Marquee seconds={64} repeat={2} label={t("nav.games")}>
        {ITEMS.map((g) => (
          <Link
            key={g.name}
            to={g.to}
            className={`mx-8 whitespace-nowrap text-[22px] text-faint transition-colors hover:text-ink md:mx-12 md:text-[26px] ${g.font}`}
            style={g.serif ? { fontFamily: '"Cinzel", Georgia, serif' } : undefined}
          >
            {g.name}
          </Link>
        ))}
      </Marquee>
    </section>
  );
}
