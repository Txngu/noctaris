import { LuShieldCheck, LuTruck, LuPackage, LuHeadphones } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useSettings } from "../../data/useSettings";
import { cn } from "../../lib/cn";

export function TrustRow({ className }: { className?: string }) {
  const { t } = useI18n();
  const s = useSettings();
  const items = [
    [LuShieldCheck, t("trust.original"), t("trust.originalSub")],
    [LuTruck, t("trust.shipping"), t("trust.shippingSub")],
    [LuPackage, t("trust.returns", { days: s.return_days }), t("trust.returnsSub")],
    [LuHeadphones, t("trust.support"), t("trust.supportSub")],
  ] as const;

  return (
    <ul className={cn("container-x grid grid-cols-2 gap-x-4 gap-y-5 py-6 md:grid-cols-4 md:py-7", className)}>
      {items.map(([Icon, title, sub]) => (
        <li key={title} className="flex items-center gap-3.5 md:justify-center lg:justify-start lg:pl-[4%]">
          <Icon className="size-8 shrink-0 stroke-[1.5] text-ink" />
          <div className="leading-tight">
            <p className="text-[13.5px] font-bold">{title}</p>
            <p className="mt-0.5 text-[12.5px] text-muted">{sub}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
