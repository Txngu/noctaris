import { LuRocket, LuTrophy, LuUsers, LuLandmark, LuRadio, LuStar, LuShield, LuHeartHandshake } from "react-icons/lu";
import type { EventType } from "../../data/community";

/**
 * Icon + colours per event type. Brand colours only (Sophie's guide, Dec 2026): types are told apart by
 * their icon and label, not by rainbow colours. Tiles are Plum or Aubergine with Blush text,
 * chips are the soft brand tint, calendar dots Plum / Orchid / ink. No orange – that is for buy, sale and rare.
 */
const PLUM = "linear-gradient(150deg, var(--t-primary) 0%, var(--t-night-3) 100%)";
const AUBERGINE = "linear-gradient(150deg, var(--t-night-3) 0%, var(--t-night) 100%)";
const CHIP = "bg-tint text-tint-ink";
export const EVENT_STYLE: Record<EventType, { icon: typeof LuStar; chip: string; dot: string; tile: string }> = {
  release: { icon: LuStar, chip: CHIP, dot: "bg-special", tile: PLUM },
  prerelease: { icon: LuRocket, chip: CHIP, dot: "bg-special", tile: PLUM },
  tournament: { icon: LuTrophy, chip: CHIP, dot: "bg-brand", tile: AUBERGINE },
  tradenight: { icon: LuUsers, chip: CHIP, dot: "bg-ink", tile: PLUM },
  league: { icon: LuShield, chip: CHIP, dot: "bg-brand", tile: AUBERGINE },
  convention: { icon: LuLandmark, chip: CHIP, dot: "bg-ink", tile: AUBERGINE },
  livestream: { icon: LuRadio, chip: CHIP, dot: "bg-special", tile: PLUM },
  community: { icon: LuHeartHandshake, chip: CHIP, dot: "bg-ink", tile: AUBERGINE },
};
