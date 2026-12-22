// Game badges (public/badges/*.webp): the owner's own illustrated badges – game colour, two letters and a hat
// (owner's lower-risk versions, 19 Dec 2026).
import { cn } from "../../lib/cn";

export const HAT_GAMES = ["pokemon", "onepiece", "yugioh", "magic", "riftbound"] as const;
export type Hat = (typeof HAT_GAMES)[number];
const isHat = (v: unknown): v is Hat => typeof v === "string" && (HAT_GAMES as readonly string[]).includes(v);
const src = (file: string) => `${import.meta.env.BASE_URL}badges/${file}`;

export function GameBadge({ game, className }: { game: string | null; className?: string }) {
  return (
    <img
      src={src(isHat(game) ? `${game}.webp` : "all.svg")}
      alt=""
      aria-hidden="true"
      width={52}
      height={52}
      decoding="async"
      className={cn("size-[52px] shrink-0 select-none", className)}
    />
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
