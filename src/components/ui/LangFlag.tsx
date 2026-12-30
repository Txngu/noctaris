import type { ReactElement } from "react";
import { useI18n } from "../../lib/i18n";
import { langCode, langLabel } from "../db/games";
import { cn } from "../../lib/cn";

export { langKey } from "../../data/langKey";
import { langKey } from "../../data/langKey";

/**
 * Small flags (simplified, drawn here – emoji flags don't show on Windows).
 * Chinese (and simplified Chinese) use the Chinese flag; traditional Chinese (zh-tw) keeps a text badge.
 */
const FLAGS: Record<string, ReactElement> = {
  en: (
    <>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0L30 20M30 0L0 20" stroke="#fff" strokeWidth="4" />
      <path d="M0 0L30 20M30 0L0 20" stroke="#C8102E" strokeWidth="1.6" />
      <path d="M15 0V20M0 10H30" stroke="#fff" strokeWidth="6" />
      <path d="M15 0V20M0 10H30" stroke="#C8102E" strokeWidth="3.4" />
    </>
  ),
  de: (<><rect width="30" height="7" fill="#000" /><rect y="6.6" width="30" height="7" fill="#DD0000" /><rect y="13.3" width="30" height="6.7" fill="#FFCE00" /></>),
  fr: (<><rect width="10" height="20" fill="#002395" /><rect x="10" width="10" height="20" fill="#fff" /><rect x="20" width="10" height="20" fill="#ED2939" /></>),
  it: (<><rect width="10" height="20" fill="#009246" /><rect x="10" width="10" height="20" fill="#fff" /><rect x="20" width="10" height="20" fill="#CE2B37" /></>),
  es: (<><rect width="30" height="20" fill="#AA151B" /><rect y="5" width="30" height="10" fill="#F1BF00" /></>),
  pt: (<><rect width="30" height="20" fill="#FF0000" /><rect width="12" height="20" fill="#006600" /><circle cx="12" cy="10" r="3.6" fill="#FFCC00" /></>),
  nl: (<><rect width="30" height="7" fill="#AE1C28" /><rect y="6.6" width="30" height="7" fill="#fff" /><rect y="13.3" width="30" height="6.7" fill="#21468B" /></>),
  ja: (<><rect width="30" height="20" fill="#fff" /><circle cx="15" cy="10" r="6" fill="#BC002D" /></>),
  ko: (<><rect width="30" height="20" fill="#fff" /><path d="M9.5 10a5.5 5.5 0 0 1 11 0z" fill="#CD2E3A" /><path d="M9.5 10a5.5 5.5 0 0 0 11 0z" fill="#0047A0" /></>),
  th: (<><rect width="30" height="20" fill="#A51931" /><rect y="3.3" width="30" height="13.4" fill="#F4F5F8" /><rect y="6.7" width="30" height="6.6" fill="#2D2A4A" /></>),
  id: (<><rect width="30" height="10" fill="#FF0000" /><rect y="10" width="30" height="10" fill="#fff" /></>),
  // Chinese: Five-star Red Flag (owner, 30 Dec 2026). Traditional Chinese (zh-tw) keeps its text badge.
  zh: (<><rect width="30" height="20" fill="#EE1C25" /><path d="M5.00 2.00L5.67 4.07L7.85 4.07L6.09 5.35L6.76 7.43L5.00 6.15L3.24 7.43L3.91 5.35L2.15 4.07L4.33 4.07ZM9.14 2.51L9.62 1.97L9.25 1.34L9.91 1.63L10.39 1.08L10.33 1.80L11.00 2.09L10.29 2.25L10.22 2.97L9.85 2.35ZM11.01 4.14L11.66 3.82L11.56 3.10L12.07 3.62L12.72 3.30L12.38 3.95L12.88 4.47L12.17 4.34L11.83 4.99L11.73 4.27ZM11.04 6.73L11.76 6.70L11.96 6.00L12.21 6.68L12.94 6.66L12.37 7.10L12.62 7.79L12.01 7.38L11.44 7.83L11.64 7.13ZM9.22 8.38L9.90 8.63L10.35 8.06L10.32 8.79L11.00 9.05L10.30 9.24L10.26 9.96L9.87 9.36L9.16 9.55L9.62 8.98Z" fill="#FFFF00" /></>),
};
FLAGS["zh-cn"] = FLAGS.zh;
const TEXT_BADGE: Record<string, string> = { "zh-tw": "繁" };

/** Card language: flag (or text badge) + code, with the full language name as tooltip and for screen readers. */
/** hideName: the language name is already written next to the flag (filters) → not read out twice. */
export function LangFlag({ code, showCode = true, className, hideName }: { code: string | null | undefined; showCode?: boolean; className?: string; hideName?: boolean }) {
  const { lang } = useI18n();
  const k = langKey(code);
  if (!k) return null;
  const name = langLabel(k === "ja" ? "ja" : k, lang);
  const flag = FLAGS[k];
  return (
    <span title={hideName ? undefined : name} className={cn("inline-flex items-center gap-1.5 align-middle", className)}>
      {flag ? (
        <svg viewBox="0 0 30 20" className="h-[11px] w-[16.5px] shrink-0 overflow-hidden rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.12)]" aria-hidden="true">{flag}</svg>
      ) : (
        <span aria-hidden="true" className="grid h-[13px] min-w-[16px] place-items-center rounded-[3px] bg-ink/80 px-0.5 text-[9px] font-bold leading-none text-white">{TEXT_BADGE[k] ?? k.slice(0, 2).toUpperCase()}</span>
      )}
      {showCode ? <span className="font-bold">{langCode(k)}</span> : null}
      {!hideName && <span className="sr-only">{name}</span>}
    </span>
  );
}

/** Languages a card can physically exist in, as far as our data knows (for collection pickers). */
export function cardLanguages(game: string, region: string | null | undefined, setLang: string | null | undefined): string[] {
  if (game === "pokemon" && region === "as") return [langKey(setLang) || "ja"];
  if (game === "pokemon") return ["en", "de", "fr"];
  return ["en", "de", "fr", "it", "es", "pt", "ja"];
}
