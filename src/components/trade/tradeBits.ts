import { finishOf } from "../ui/Finish";
import { cardLanguages } from "../ui/LangFlag";
import type { TradeGame, TradeLine } from "../../data/trade";

/**
 * Variants a customer can pick per game. Stored as the same text the inventory uses ("Reverse Holo" …),
 * shown with the existing finish names (components/ui/Finish.tsx) – no second definition.
 */
export const OTHER_VARIANT = "Other";
export const VARIANTS: Record<TradeGame, string[]> = {
  pokemon: ["Normal", "Holo", "Reverse Holo", "Poké Ball Holo", "Master Ball Holo", "1st Edition"],
  magic: ["Normal", "Foil", "Etched Foil"],
  onepiece: ["Normal", "Parallel"],
  yugioh: ["Normal", "1st Edition"],
  riftbound: ["Normal", "Foil"],
};

export function variantName(v: string, t: (k: string) => string) {
  if (v === OTHER_VARIANT) return t("trade.variantOther");
  const f = finishOf(v);
  return f ? t(`finish.${f}`) : v;
}

/** Physical languages offered for a card (same list as the collection). Manual cards: the common ones. */
export function languagesFor(l: Pick<TradeLine, "game" | "region" | "set_lang">): string[] {
  const base = cardLanguages(l.game, l.region, l.set_lang);
  if (l.region === "as" && l.game === "pokemon") return base;
  const extra = l.game === "pokemon" ? ["it", "es", "pt", "ja", "ko", "zh-tw", "zh-cn"] : ["ja", "ko", "zh-cn"];
  return [...new Set([...base, ...extra])];
}

export const newUid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

/** What's kept in this browser so a reload or closing the tab never loses the list. */
export type LocalState = { v: 1; lines: TradeLine[]; method: "cash" | "credit" | null; submitKey: string; draftId: string | null; draftName: string };
const KEY = "nx-trade-list";
export function loadLocal(): LocalState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as LocalState;
      if (s && s.v === 1 && Array.isArray(s.lines)) return { ...s, submitKey: s.submitKey || newUid() };
    }
  } catch { /* storage blocked or broken */ }
  return { v: 1, lines: [], method: null, submitKey: newUid(), draftId: null, draftName: "" };
}
export function saveLocal(s: LocalState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
}
