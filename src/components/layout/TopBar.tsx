import { LuTruck, LuShieldCheck, LuPackage, LuMoon, LuSun } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useTheme } from "../../lib/theme";
import { useSettings } from "../../data/useSettings";
import { formatPrice } from "../../lib/format";
import { Link } from "../../lib/router";
import { LanguageMenu } from "./LanguageMenu";

export function TopBar() {
  const { t, lang } = useI18n();
  const { theme, toggle } = useTheme();
  const s = useSettings();
  const amount = `${formatPrice(s.free_shipping_from_cents, lang).replace(/[,.]00/, "")} (${s.free_shipping_label})`;

  return (
    <div className="bg-topbar text-white dark:bg-[#0f0d22] dark:border-b dark:border-line">
      <div className="container-x flex h-9 items-center gap-6 text-[12.5px] font-medium md:h-10 md:text-[13px]">
        <p className="flex min-w-0 items-center gap-2 truncate">
          <LuTruck className="size-4 shrink-0 opacity-90" />
          <span className="truncate">{t("topbar.freeShipping", { amount })}</span>
        </p>
        <p className="mx-auto hidden items-center gap-2 lg:flex">
          <LuShieldCheck className="size-4 opacity-90" />
          {t("topbar.original")}
        </p>
        <p className="hidden items-center gap-2 lg:flex">
          <LuPackage className="size-4 opacity-90" />
          {t("topbar.returns", { days: s.return_days })}
        </p>
        <div className="ml-auto flex items-center gap-1 lg:ml-[8%]">
          <Link to="/info/kontakt" className="hidden rounded px-2 py-1 hover:bg-white/10 sm:block">
            {t("topbar.support")}
          </Link>
          <span className="hidden h-3.5 w-px bg-white/30 sm:block" />
          <LanguageMenu />
          <button
            onClick={toggle}
            className="grid size-7 place-items-center rounded-md hover:bg-white/10"
            aria-label={theme === "dark" ? t("header.themeLight") : t("header.themeDark")}
            title={theme === "dark" ? t("header.themeLight") : t("header.themeDark")}
          >
            {theme === "dark" ? <LuSun className="size-4" /> : <LuMoon className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
