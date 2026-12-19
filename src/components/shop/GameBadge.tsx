// Round game badge for the game rows (Single cards, Graded, Sealed): the game's colours, two letters and a small
// hat on top for personality. The hats are ORIGINAL Noctaris drawings (a purple cap with the Noctaris star, a
// pirate tricorn, a chain, a wizard hat, a crystal crown) – never character items or official logos.
import type { ReactNode } from "react";
import { GAME_STYLE } from "../db/games";
import { cn } from "../../lib/cn";

const LETTERS: Record<string, string> = { pokemon: "PO", onepiece: "OP", yugioh: "YU", magic: "MA", riftbound: "RI" };

const HAT: Record<string, ReactNode> = {
  // Noctaris-purple cap with a light front panel and the Noctaris star
  pokemon: (
    <>
      <path d="M6 19C6 8 11.5 2.5 19.5 2.5S32 8 32 17v2Z" fill="#572E9E" />
      <path d="M10.5 17.5C10.5 10 14 5 19.5 5c5 0 8 3.5 8.5 9v3.5Z" fill="#E7DFFF" />
      <path d="M28 17.2c5-1 10.5-.6 12 1 .8 1.2-2 2.4-7 2.4h-6Z" fill="#3d1f73" />
      <path d="M5 18.6h25v2.2H5Z" fill="#3d1f73" />
      <circle cx="19.5" cy="2.6" r="1.3" fill="#3d1f73" />
      <path d="m19.5 7.8 1.1 3 3 1.1-3 1.1-1.1 3-1.1-3-3-1.1 3-1.1Z" fill="#572E9E" />
    </>
  ),
  // pirate tricorn with a gold rim
  onepiece: (
    <>
      <path d="M1 17c5-7 10-8 13-5 1-8 11-8 12 0 3-3 8-2 13 5-9 5-29 5-38 0Z" fill="#1d1a22" />
      <path d="M1 17c9 5 29 5 38 0" fill="none" stroke="#d9a93a" strokeWidth="1.4" />
      <circle cx="20" cy="12.5" r="2.2" fill="#f4efe6" />
    </>
  ),
  // a golden chain lying over the badge
  yugioh: (
    <g fill="none" stroke="#d6b45a" strokeWidth="2.2" transform="translate(0,-14)">
      <ellipse cx="7" cy="33" rx="4.2" ry="2.6" transform="rotate(-35 7 33)" />
      <ellipse cx="13.5" cy="29.3" rx="4.2" ry="2.6" transform="rotate(-15 13.5 29.3)" />
      <ellipse cx="20" cy="28.3" rx="4.2" ry="2.6" />
      <ellipse cx="26.5" cy="29.3" rx="4.2" ry="2.6" transform="rotate(15 26.5 29.3)" />
      <ellipse cx="33" cy="33" rx="4.2" ry="2.6" transform="rotate(35 33 33)" />
    </g>
  ),
  // wizard hat with a small star
  magic: (
    <g transform="translate(4,-3) scale(0.8)">
      <path d="M12 30c3-8 6-19 13-27-1 7 1 17 4 27Z" fill="#1a1f5e" />
      <path d="M4 30.5c8-3 24-3 32 0-8 3-24 3-32 0Z" fill="#5a4fc2" />
      <path d="M12.6 28.4c5-1.2 10.6-1.2 15.8 0" fill="none" stroke="#ffd68a" strokeWidth="1.4" />
      <path d="m20.5 16 .9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9Z" fill="#ffd68a" />
    </g>
  ),
  // crown of rift crystals
  riftbound: (
    <g transform="translate(0,-2)">
      <path d="M9 20l2.5-11L14 20Z" fill="#7fe8de" />
      <path d="M15.5 20 20 3l4.5 17Z" fill="#3fd1c4" />
      <path d="M26 20l2.5-11L31 20Z" fill="#7fe8de" />
      <path d="M20 3v17h4.5Z" fill="#2aa79c" />
      <path d="M7 19.5h26v2H7Z" fill="#0f3f52" />
    </g>
  ),
};

export function GameBadge({ game, className }: { game: string | null; className?: string }) {
  const style = game ? GAME_STYLE[game as keyof typeof GAME_STYLE] : null;
  const hat = game ? HAT[game] : null;
  const bright = game === "pokemon"; // yellow → dark letters, like the Pokémon banner
  return (
    <span aria-hidden="true" className={cn("relative inline-block w-10 shrink-0", hat ? "h-[52px]" : "h-9", className)}>
      <span
        className={cn("absolute bottom-0 left-0.5 grid size-9 place-items-center rounded-full text-[12px] font-extrabold tracking-tight shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)]", bright ? "text-[#2a1700]" : "text-white")}
        style={{ background: style?.bg ?? "linear-gradient(150deg,var(--t-special-rarity),var(--t-primary))" }}
      >
        {game ? LETTERS[game] ?? game.slice(0, 2).toUpperCase() : "★"}
      </span>
      {hat && (
        <svg viewBox="0 0 40 22" className="absolute left-0 top-0 h-[22px] w-10 drop-shadow-[0_1px_1px_rgba(0,0,0,0.25)]">{hat}</svg>
      )}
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
