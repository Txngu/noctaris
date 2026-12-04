import { LuRocket, LuTrophy, LuUsers, LuLandmark, LuRadio, LuStar, LuShield, LuHeartHandshake } from "react-icons/lu";
import type { EventType } from "../../data/community";

/** One colour + icon per event type (reference calendar chips). */
export const EVENT_STYLE: Record<EventType, { icon: typeof LuStar; chip: string; dot: string; tile: string }> = {
  release: { icon: LuStar, chip: "bg-[#ffe3ee] text-[#b4235a] dark:bg-[#4a1630] dark:text-[#ff9cc2]", dot: "bg-[#e64b8b]", tile: "linear-gradient(150deg,#ff7aa8,#c2185b)" },
  prerelease: { icon: LuRocket, chip: "bg-[#ffe3ee] text-[#b4235a] dark:bg-[#4a1630] dark:text-[#ff9cc2]", dot: "bg-[#e64b8b]", tile: "linear-gradient(150deg,#ff7aa8,#c2185b)" },
  tournament: { icon: LuTrophy, chip: "bg-[#fff1d6] text-[#a35a00] dark:bg-[#43300a] dark:text-[#ffc861]", dot: "bg-[#f59e0b]", tile: "linear-gradient(150deg,#ffc04d,#c26a00)" },
  tradenight: { icon: LuUsers, chip: "bg-[#ece4ff] text-[#5a2be0] dark:bg-[#2b1d66] dark:text-[#c6b4ff]", dot: "bg-brand", tile: "linear-gradient(150deg,#9b7bff,#4b26c4)" },
  league: { icon: LuShield, chip: "bg-[#ddf5e6] text-[#137a3a] dark:bg-[#123d24] dark:text-[#7ee2a5]", dot: "bg-ok", tile: "linear-gradient(150deg,#4fd68a,#137a3a)" },
  convention: { icon: LuLandmark, chip: "bg-[#dcecff] text-[#1d5fb8] dark:bg-[#132f55] dark:text-[#8cc0ff]", dot: "bg-[#3b82f6]", tile: "linear-gradient(150deg,#5aa2ff,#1d4fb8)" },
  livestream: { icon: LuRadio, chip: "bg-[#ece4ff] text-[#5a2be0] dark:bg-[#2b1d66] dark:text-[#c6b4ff]", dot: "bg-[#8b5cf6]", tile: "linear-gradient(150deg,#8b6bff,#3a1fa0)" },
  community: { icon: LuHeartHandshake, chip: "bg-[#dcecff] text-[#1d5fb8] dark:bg-[#132f55] dark:text-[#8cc0ff]", dot: "bg-[#3b82f6]", tile: "linear-gradient(150deg,#5aa2ff,#1d4fb8)" },
};
