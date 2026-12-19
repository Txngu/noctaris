// Round game badge for the game rows (Single cards, Graded, Sealed): the game's own colours with an original
// symbol instead of two letters. No character items or official logos (trademarks) – generic motifs only.
import type { IconType } from "react-icons";
import { LuAnchor, LuGem, LuLink, LuSparkles, LuStar, LuZap } from "react-icons/lu";
import { GAME_STYLE } from "../db/games";
import { cn } from "../../lib/cn";

const SYMBOL: Record<string, IconType> = {
  pokemon: LuZap, // electric energy
  onepiece: LuAnchor, // the sea / pirate voyage
  yugioh: LuLink, // a chain
  magic: LuSparkles, // spells
  riftbound: LuGem, // rift crystal
};

export function GameBadge({ game, className }: { game: string | null; className?: string }) {
  const style = game ? GAME_STYLE[game as keyof typeof GAME_STYLE] : null;
  const Icon = (game && SYMBOL[game]) || LuStar;
  const bright = game === "pokemon"; // yellow backdrop → dark symbol, like the Pokémon banner
  return (
    <span
      aria-hidden="true"
      className={cn("grid size-9 shrink-0 place-items-center rounded-full shadow-[inset_0_0_0_1px_rgba(255,255,255,0.25)]", bright ? "text-[#2a1700]" : "text-white", className)}
      style={{ background: style?.bg ?? "linear-gradient(150deg,var(--t-special-rarity),var(--t-primary))" }}
    >
      <Icon className="size-[18px]" strokeWidth={2.25} />
    </span>
  );
}

/** Small graded-slab symbol: a slab with a label strip showing a "10". */
export function SlabIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true" className={className}>
      <rect x="5.5" y="2" width="13" height="20" rx="1.6" />
      <path d="M5.5 7.8h13" />
      <rect x="8.6" y="10" width="6.8" height="9.4" rx="0.8" strokeWidth="1.3" />
      <path d="M8.6 15.2h6.8" strokeWidth="1.1" />
      <text x="12" y="6.6" textAnchor="middle" fontSize="4.6" fontWeight="800" fill="currentColor" stroke="none" fontFamily="inherit">10</text>
    </svg>
  );
}
