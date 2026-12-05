import type { Lang } from "./i18n";

const locales: Record<Lang, string> = { de: "de-LU", fr: "fr-LU", en: "en-IE" };

export function formatPrice(cents: number, lang: Lang) {
  return new Intl.NumberFormat(locales[lang], { style: "currency", currency: "EUR" }).format(cents / 100);
}
