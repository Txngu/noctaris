import type { CSSProperties } from "react";
import type { TcgGame } from "../../data/catalog";

/** Visual identity per game (no official logos – those are trademarks we don't host). */
export const GAME_STYLE: Record<TcgGame, { bg: string; mark: string; markClass: string; serif?: boolean }> = {
  pokemon: { bg: "linear-gradient(150deg,#ffd75e 0%,#f3a514 55%,#a8580a 100%)", mark: "Pokémon", markClass: "font-extrabold tracking-tight" },
  yugioh: { bg: "linear-gradient(150deg,#b38cff 0%,#6b2fd6 55%,#2a0c63 100%)", mark: "Yu-Gi-Oh!", markClass: "font-extrabold italic tracking-tight" },
  onepiece: { bg: "linear-gradient(150deg,#f0616b 0%,#b3243a 55%,#4d0c1d 100%)", mark: "ONE PIECE", markClass: "font-extrabold tracking-[0.02em]" },
  magic: { bg: "linear-gradient(150deg,#5b74e8 0%,#2a3394 55%,#0f1240 100%)", mark: "MAGIC", markClass: "font-semibold tracking-[0.12em]", serif: true },
  lorcana: { bg: "linear-gradient(150deg,#e8c76a 0%,#2f6f8f 55%,#0d2a3d 100%)", mark: "Lorcana", markClass: "font-semibold italic tracking-[0.02em]", serif: true },
  digimon: { bg: "linear-gradient(150deg,#ff9a3d 0%,#2f6fd6 60%,#0d2260 100%)", mark: "DIGIMON", markClass: "font-extrabold tracking-[0.06em]" },
  riftbound: { bg: "linear-gradient(150deg,#3fd1c4 0%,#1c5f7a 55%,#0a1b2e 100%)", mark: "RIFTBOUND", markClass: "font-bold tracking-[0.14em]" },
};

/**
 * Selected game button (Single cards, Graded, Sealed rows): one solid colour from the game's own banner colours
 * (approved exception: games keep their colours) + text that stays readable on it (all ≥ 6.5:1).
 */
export const GAME_SELECTED: Record<TcgGame, string> = {
  pokemon: "bg-[#f3a514] border-[#f3a514] text-[#2a1700]",
  onepiece: "bg-[#b3243a] border-[#b3243a] text-white",
  magic: "bg-[#2a3394] border-[#2a3394] text-white",
  yugioh: "bg-[#6b2fd6] border-[#6b2fd6] text-white",
  riftbound: "bg-[#1c5f7a] border-[#1c5f7a] text-white",
  lorcana: "bg-[#2f6f8f] border-[#2f6f8f] text-white",
  digimon: "bg-[#2f6fd6] border-[#2f6fd6] text-white",
};

/** Short code customers see for a card language. Japanese is "JP" (the data keeps the ISO code "ja"). */
export function langCode(code: string | null | undefined) {
  const c = String(code ?? "").trim().toLowerCase();
  if (!c) return "";
  if (c === "ja" || c === "jp" || c === "jpn") return "JP";
  return c.toUpperCase();
}

/** Card language in the website language, with the native name, e.g. "Japanisch (日本語)". */
export function langLabel(code: string, siteLang: string) {
  const tag = code === "zh-tw" ? "zh-Hant" : code === "zh-cn" ? "zh-Hans" : code.toLowerCase() === "jp" ? "ja" : code.toLowerCase();
  let local = code.toUpperCase();
  try {
    local = new Intl.DisplayNames([siteLang], { type: "language" }).of(tag) ?? local;
  } catch {
    /* unknown code → show it as is */
  }
  // Only Latin letters on the site – the native script is not shown.
  return local;
}

export const AS_LANG_LABEL: Record<string, string> = {
  ja: "日本語",
  "zh-tw": "繁體中文",
  "zh-cn": "简体中文",
  ko: "한국어",
  id: "Bahasa Indonesia",
  th: "ภาษาไทย",
};

/** Each game gets its own backdrop – original patterns, no official logos. */
export const GAME_PATTERN: Record<TcgGame, CSSProperties> = {
  pokemon: { backgroundImage: "radial-gradient(circle at 18% 120%, rgba(255,255,255,.28) 0 22%, transparent 22.5%), radial-gradient(circle at 18% 120%, transparent 0 26%, rgba(255,255,255,.18) 26.5% 27.5%, transparent 28%), radial-gradient(rgba(255,255,255,.18) 1.2px, transparent 1.6px)", backgroundSize: "100% 100%, 100% 100%, 16px 16px" },
  onepiece: { backgroundImage: "repeating-radial-gradient(circle at 85% 110%, rgba(255,255,255,.10) 0 2px, transparent 2px 34px), linear-gradient(0deg, rgba(0,0,0,.25), transparent 60%)" },
  yugioh: { backgroundImage: "linear-gradient(60deg, rgba(255,255,255,.06) 25%, transparent 25.5%, transparent 75%, rgba(255,255,255,.06) 75.5%), linear-gradient(-60deg, rgba(255,255,255,.06) 25%, transparent 25.5%, transparent 75%, rgba(255,255,255,.06) 75.5%), radial-gradient(60% 90% at 80% 50%, rgba(255,215,110,.18), transparent 70%)", backgroundSize: "44px 76px, 44px 76px, 100% 100%" },
  magic: { backgroundImage: "radial-gradient(50% 80% at 78% 40%, rgba(255,214,150,.20), transparent 70%), radial-gradient(rgba(255,255,255,.35) 1px, transparent 1.5px)", backgroundSize: "100% 100%, 90px 70px" },
  lorcana: { backgroundImage: "radial-gradient(rgba(255,236,170,.55) 1px, transparent 2px), radial-gradient(rgba(255,255,255,.35) 1px, transparent 1.5px), radial-gradient(60% 90% at 75% 45%, rgba(255,226,140,.25), transparent 70%)", backgroundSize: "70px 70px, 37px 53px, 100% 100%", backgroundPosition: "0 0, 20px 10px, 0 0" },
  digimon: { backgroundImage: "linear-gradient(rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(120deg, transparent 60%, rgba(255,160,60,.25))", backgroundSize: "26px 26px, 26px 26px, 100% 100%" },
  riftbound: { backgroundImage: "linear-gradient(115deg, transparent 0 55%, rgba(255,255,255,.08) 55% 56%, transparent 56% 70%, rgba(255,255,255,.06) 70% 71%, transparent 71%), radial-gradient(50% 80% at 80% 50%, rgba(63,209,196,.25), transparent 70%)" },
};

/** The general (all games) catalogue banner: same build as the game banners, in the active theme's night colours. */
export const NOCTARIS_BANNER = {
  bg: "linear-gradient(150deg, var(--t-night-3) 0%, var(--t-night-2) 55%, var(--t-night) 100%)",
  pattern: { backgroundImage: "radial-gradient(55% 90% at 82% 45%, color-mix(in srgb, var(--t-special-rarity) 22%, transparent), transparent 70%), radial-gradient(rgba(255,255,255,.14) 1px, transparent 1.5px)", backgroundSize: "100% 100%, 22px 22px" } as CSSProperties,
};
