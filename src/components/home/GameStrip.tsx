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

export function GameStrip() {
  const { t } = useI18n();
  return (
    <section className="container-x" aria-label={t("nav.games")}>
      <ul className="flex flex-wrap items-center justify-around gap-x-8 gap-y-4 border-y border-line py-8">
        {ITEMS.map((g) => (
          <li key={g.name}>
            <Link
              to={g.to}
              className={`text-[22px] text-faint transition-colors hover:text-ink md:text-[26px] ${g.font}`}
              style={g.serif ? { fontFamily: '"Cinzel", Georgia, serif' } : undefined}
            >
              {g.name}
            </Link>
          </li>
        ))}
        <li>
          <Link to="/sealed" className="text-[13px] font-bold uppercase tracking-[0.2em] text-faint hover:text-ink">
            {t("brands.more")}
          </Link>
        </li>
      </ul>
    </section>
  );
}
