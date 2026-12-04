import { LuLanguages } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";

/** Shown where a Pokémon AS name has no reliable translation – the original name is kept. */
export function NoTranslation({ compact, className }: { compact?: boolean; className?: string }) {
  const { t } = useI18n();
  return (
    <span
      title={t("db.noTranslationLong")}
      className={cn("inline-flex items-center gap-1 rounded-[6px] bg-sunken font-semibold text-muted", compact ? "px-1.5 py-0.5 text-[10.5px]" : "px-2 py-1 text-[11.5px]", className)}
    >
      <LuLanguages className={compact ? "size-3" : "size-3.5"} />
      {t("db.noTranslation")}
    </span>
  );
}
