import { useEffect, useState } from "react";
import { LuX, LuChevronDown, LuUser, LuHeart, LuMoon, LuSun } from "react-icons/lu";
import { useI18n, LANGS } from "../../lib/i18n";
import { useTheme } from "../../lib/theme";
import { Link } from "../../lib/router";
import { cn } from "../../lib/cn";
import { Logo } from "./Logo";
import { NAV } from "./navData";

export function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang, setLang } = useI18n();
  const { theme, toggle } = useTheme();
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("hashchange", onClose);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("hashchange", onClose);
    };
  }, [open, onClose]);

  return (
    <div className={cn("fixed inset-0 z-50 lg:hidden", !open && "pointer-events-none")} aria-hidden={!open}>
      <div
        className={cn("absolute inset-0 bg-[#0b0a16]/50 transition-opacity", open ? "opacity-100" : "opacity-0")}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t("header.menu")}
        className={cn(
          "absolute inset-y-0 left-0 flex w-[min(88vw,380px)] flex-col bg-surface shadow-pop transition-transform duration-300",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-[68px] items-center justify-between border-b border-line px-4">
          <Logo compact />
          <button onClick={onClose} className="grid size-10 place-items-center rounded-lg hover:bg-sunken" aria-label={t("header.close")}>
            <LuX className="size-6" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-2">
          <ul>
            {NAV.map((item) =>
              "columns" in item ? (
                <li key={item.label} className="border-b border-line/70 last:border-0">
                  <button
                    onClick={() => setExpanded((e) => (e === item.label ? null : item.label))}
                    aria-expanded={expanded === item.label}
                    className="flex w-full items-center justify-between px-3 py-3.5 text-[16px] font-semibold"
                  >
                    {t(item.label)}
                    <LuChevronDown className={cn("size-5 text-muted transition-transform", expanded === item.label && "rotate-180")} />
                  </button>
                  {expanded === item.label && (
                    <div className="pb-3">
                      {item.columns.map((col) => (
                        <div key={col.title + col.to} className="px-3 pb-2">
                          {item.columns.length > 1 && (
                            <Link to={col.to} className="block py-1.5 text-[14px] font-bold text-ink">
                              {t(col.title)}
                            </Link>
                          )}
                          <ul className="border-l-2 border-line pl-3">
                            {col.links.map((l) => (
                              <li key={l.to}>
                                <Link to={l.to} className="block py-1.5 text-[14.5px] text-muted">
                                  {t(l.label)}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              ) : (
                <li key={item.label} className="border-b border-line/70">
                  <Link to={item.to} className="block px-3 py-3.5 text-[16px] font-semibold">
                    {t(item.label)}
                  </Link>
                </li>
              ),
            )}
          </ul>

          <div className="mt-4 grid grid-cols-2 gap-2 px-1">
            <Link to="/konto" className="flex items-center gap-2 rounded-[10px] border border-line px-3 py-3 text-[14px] font-semibold">
              <LuUser className="size-5" /> {t("header.account")}
            </Link>
            <Link to="/wunschliste" className="flex items-center gap-2 rounded-[10px] border border-line px-3 py-3 text-[14px] font-semibold">
              <LuHeart className="size-5" /> {t("header.wishlist")}
            </Link>
          </div>
        </nav>

        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
          <div className="flex rounded-[10px] bg-sunken p-1" role="group" aria-label={t("header.language")}>
            {LANGS.map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                aria-pressed={l === lang}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[13px] font-bold",
                  l === lang ? "bg-surface text-brand shadow-tile" : "text-muted",
                )}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <button onClick={toggle} className="flex items-center gap-2 rounded-[10px] px-3 py-2 text-[13.5px] font-semibold hover:bg-sunken">
            {theme === "dark" ? <LuSun className="size-4" /> : <LuMoon className="size-4" />}
            {theme === "dark" ? t("header.themeLight") : t("header.themeDark")}
          </button>
        </div>
      </aside>
    </div>
  );
}
