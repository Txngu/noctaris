import { useI18n } from "../../lib/i18n";
import { formatPrice } from "../../lib/format";
import { cn } from "../../lib/cn";
import type { TcgCard } from "../../data/catalog";

/**
 * Compact EUR price for card tiles.
 * - "No price" is shown as such – never as 0 €.
 * - Converted prices carry a ≈ and a "converted" hint.
 */
export function PriceTag({ card, className }: { card: Pick<TcgCard, "eur_market" | "eur_foil" | "converted" | "price_scope" | "original_currency">; className?: string }) {
  const { t, lang } = useI18n();
  const value = card.eur_market ?? card.eur_foil;
  if (value == null) return <span className={cn("text-[12.5px] text-faint", className)}>{t("db.noPrice")}</span>;
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-1.5", className)}>
      <span className="text-[15px] font-extrabold tracking-tight">
        {card.converted && "≈ "}
        {formatPrice(Math.round(Number(value) * 100), lang)}
      </span>
      {card.converted && (
        <span className="text-[11px] font-semibold text-faint" title={t("db.convertedFrom", { cur: card.original_currency ?? "USD" })}>
          {t("db.converted")}
        </span>
      )}
      {card.price_scope === "card_name" && (
        <span className="text-[11px] font-semibold text-faint" title={t("db.perNameLong")}>
          {t("db.perName")}
        </span>
      )}
    </span>
  );
}

export function formatDate(iso: string | null | undefined, lang: string) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(lang === "en" ? "en-GB" : `${lang}-LU`, { day: "numeric", month: "short", year: "numeric" });
}
