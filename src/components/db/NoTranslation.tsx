import { LuLanguages, LuTag } from "react-icons/lu";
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

/** Asian set: English name from the Noctaris Excel (not an official translation) – the original name is shown too. */
export function NoctarisName({ original, className }: { original: string; className?: string }) {
  const { t } = useI18n();
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      <span title={t("db.noctarisNameLong")} className="inline-flex items-center gap-1 rounded-[6px] bg-tint px-2 py-0.5 text-[11px] font-semibold text-tint-ink">
        <LuTag className="size-3" /> {t("db.noctarisName")}
      </span>
      <span className="text-[12px] text-faint">{original}</span>
    </span>
  );
}

/** Label for an Asian set name: Noctaris name, or "no translation". */
export function AsSetNameNote({ set, lang, className }: { set: { region: string; name: string; names?: Record<string, string>; name_noctaris?: string | null }; lang: string; className?: string }) {
  if (set.region !== "as" || set.names?.[lang]) return null;
  return set.name_noctaris ? <NoctarisName original={set.name} className={className} /> : <NoTranslation className={className} />;
}
