// Game badges (public/badges/*.webp): the owner's own illustrated badges – game colour, two letters and a hat
// (owner's lower-risk versions, 19 Dec 2026). The same hats can be chosen as the customer's account avatar.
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

// Badge geometry (all images share it): circle centre at 50 % / 68 %; the letters are covered by a disk of 47 %.
const CIRCLE: Record<Hat, [string, string]> = {
  pokemon: ["#fe9b01", "#f08402"],
  onepiece: ["#e80a19", "#c2091c"],
  yugioh: ["#8e01f8", "#7404d7"],
  magic: ["#1546c4", "#0b39a9"],
  riftbound: ["#03a3c2", "#027b96"],
};

/** Customer avatar: the chosen hat badge with the customer's initial instead of the game letters (or a plain circle). */
export function Avatar({ initial, hat, size = 56, className }: { initial: string; hat?: string | null; size?: number; className?: string }) {
  if (!isHat(hat)) {
    return (
      <span aria-hidden="true" className={cn("grid shrink-0 place-items-center rounded-full bg-brand font-extrabold text-on-brand", className)} style={{ width: size, height: size, fontSize: size * 0.4 }}>
        {initial}
      </span>
    );
  }
  const [c1, c2] = CIRCLE[hat];
  return (
    <span aria-hidden="true" className={cn("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      <img src={src(`${hat}.webp`)} alt="" width={size} height={size} className="absolute inset-0 size-full select-none" decoding="async" />
      <span
        className="absolute grid place-items-center rounded-full font-extrabold leading-none text-white"
        style={{ left: "26.5%", top: "44.5%", width: "47%", height: "47%", background: `radial-gradient(circle at 40% 35%, ${c1}, ${c2})`, fontSize: size * 0.27, textShadow: "0 1px 0 #2a1a3a, 0 0 2px #2a1a3a" }}
      >
        {initial}
      </span>
    </span>
  );
}

export const hatOf = (meta: unknown): Hat | null => {
  const v = (meta as { avatar_hat?: unknown } | null)?.avatar_hat;
  return isHat(v) ? v : null;
};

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
