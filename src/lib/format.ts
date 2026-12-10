import type { Lang } from "./i18n";

const locales: Record<Lang, string> = { de: "de-LU", fr: "fr-LU", en: "en-IE" };

/** Amount in any currency (personal binder prices keep the currency the user gave; never converted). */
export function formatMoney(cents: number, currency: string | null | undefined, lang: Lang) {
  try { return new Intl.NumberFormat(locales[lang], { style: "currency", currency: currency || "EUR" }).format(cents / 100); }
  catch { return formatPrice(cents, lang); }
}

export function formatPrice(cents: number, lang: Lang) {
  return new Intl.NumberFormat(locales[lang], { style: "currency", currency: "EUR" }).format(cents / 100);
}
