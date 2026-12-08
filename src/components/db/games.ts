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
  const native = AS_LANG_LABEL[code];
  return native && native !== local ? `${local} (${native})` : local;
}

export const AS_LANG_LABEL: Record<string, string> = {
  ja: "日本語",
  "zh-tw": "繁體中文",
  "zh-cn": "简体中文",
  ko: "한국어",
  id: "Bahasa Indonesia",
  th: "ภาษาไทย",
};
