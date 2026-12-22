// One game button for the game rows (Single cards, Graded, Sealed …). Text only – no logos or badges (owner, 22 Dec 2026).
// Unselected: neutral surface; hover only tints the border and text. Selected: the game's own colour
// (GAME_SELECTED), or Plum for "All games" / "Graded cards".
import type { ReactNode } from "react";
import { Link } from "../../lib/router";
import { cn } from "../../lib/cn";
import { GAME_SELECTED } from "../db/games";
import type { TcgGame } from "../../data/catalog";

const BASE =
  "flex h-14 shrink-0 flex-col justify-center rounded-[10px] border px-4 text-left transition-colors focus-visible:outline-offset-2 motion-reduce:transition-none";
const OFF = "border-line bg-surface text-ink hover:border-brand/50 hover:text-link";
const ON_BRAND = "border-brand bg-brand text-on-brand";

function look(on: boolean, game?: string | null) {
  if (!on) return OFF;
  return (game && GAME_SELECTED[game as TcgGame]) || ON_BRAND;
}

function Label({ label, sub, on }: { label: ReactNode; sub?: ReactNode; on: boolean }) {
  return (
    <>
      <span className="whitespace-nowrap text-[14px] font-bold leading-tight">{label}</span>
      {sub != null && <span className={cn("whitespace-nowrap text-[12px] leading-tight", on ? "opacity-85" : "text-muted")}>{sub}</span>}
    </>
  );
}

type Common = { label: ReactNode; sub?: ReactNode; on: boolean; game?: string | null; className?: string };

/** A tab inside a role="tablist" row. */
export function GameTab({ label, sub, on, game, className, onClick }: Common & { onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={on} onClick={onClick} className={cn(BASE, look(on, game), className)}>
      <Label label={label} sub={sub} on={on} />
    </button>
  );
}

/** The same look as a link to another page (e.g. "Graded cards"). */
export function GameTabLink({ label, sub, on, game, className, to }: Common & { to: string }) {
  return (
    <Link to={to} aria-current={on ? "page" : undefined} className={cn(BASE, look(on, game), className)}>
      <Label label={label} sub={sub} on={on} />
    </Link>
  );
}
