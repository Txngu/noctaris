import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import de, { type Dict } from "../locales/de";
import fr from "../locales/fr";
import en from "../locales/en";

export type Lang = "de" | "fr" | "en";
export const LANGS: Lang[] = ["de", "fr", "en"];
const dicts: Record<Lang, Dict> = { de, fr, en };
const KEY = "noctaris-lang";

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  /** t("hero.cta") or t("topbar.returns", { days: 30 }) */
  t: (key: string, vars?: Record<string, string | number>) => string;
};

const I18nCtx = createContext<Ctx | null>(null);

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY) as Lang | null;
    if (saved && LANGS.includes(saved)) return saved;
  } catch {
    /* ignore */
  }
  const nav = navigator.language.slice(0, 2) as Lang;
  return LANGS.includes(nav) ? nav : "de";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initial);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  const t: Ctx["t"] = (key, vars) => {
    const look = (k: string) => k.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown>)?.[p], dicts[lang]);
    // "key_one" is used when n = 1 (e.g. "1 product" instead of "1 products").
    const one = vars?.n === 1 ? look(`${key}_one`) : undefined;
    const value = typeof one === "string" ? one : look(key);
    let s = typeof value === "string" ? value : key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  };

  return <I18nCtx.Provider value={{ lang, setLang, t }}>{children}</I18nCtx.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nCtx);
  if (!ctx) throw new Error("useI18n outside provider");
  return ctx;
}

/** Pick the right language column from a DB row: pick(row, "name") → row.name_fr */
export function pick<T extends Record<string, unknown>>(row: T, field: string, lang: Lang): string {
  return (row[`${field}_${lang}`] as string) || (row[`${field}_de`] as string) || "";
}
