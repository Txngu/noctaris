import { useEffect, useState } from "react";
import { LuX, LuChevronDown, LuUser, LuHeart, LuMoon, LuSun } from "react-icons/lu";
import { useI18n, LANGS } from "../../lib/i18n";
import { useTheme } from "../../lib/theme";
import { Link, useLocation } from "../../lib/router";
import { isActive, under } from "./MainNav";
import { cn } from "../../lib/cn";
import { Logo } from "./Logo";
import { NAV } from "./navData";

export function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang, setLang } = useI18n();
  const { theme, toggle } = useTheme();
  const { path, query } = useLocation();
  // The one menu link that best matches the current page (path + its ?filters), so only that one is highlighted.
  const current = (() => {
    const all = NAV.flatMap((n) => ("columns" in n ? n.columns.flatMap((c) => [c.to, ...c.links.map((l) => l.to)]) : [n.to])).concat(["/konto", "/wunschliste"]);
    let best: string | null = null;
    let score = -1;
    for (const to of all) {
      const [p, qs = ""] = to.split("?");
      if (!under(path, p)) continue;
      const params = [...new URLSearchParams(qs)];
      if (!params.every(([k, v]) => query.get(k) === v)) continue;
      const sc = (path === p ? 100 : 0) + p.length + params.length * 10;
      if (sc > score) { score = sc; best = to; }
    }
    return best;
  })();
  const [expanded, setExpanded] = useState<string | null>(null);
  // The link just tapped: highlighted at once, further taps ignored, menu closes right after.
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setPending(null);
    // Open the group of the current page, so the customer sees where they are.
    const cur = NAV.find((n) => "columns" in n && isActive(n, path));
    setExpanded(cur ? cur.label : null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (to: string) => () => {
    if (pending) return;
    setPending(to);
    // Close also when the tapped page is the current one (no address change happens then).
    window.setTimeout(onClose, 140);
  };
  const here = (to: string) => (pending ? pending === to : current === to);
  const linkCls = (to: string, base: string) =>
    cn(base, "relative rounded-[8px] transition-colors", here(to) ? "bg-brand/10 font-semibold text-link" : "active:bg-sunken");
  const bar = (to: string) => here(to) && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-brand" aria-hidden="true" />;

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
        className={cn("absolute inset-0 bg-night/35 transition-opacity", open ? "opacity-100" : "opacity-0")}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t("header.menu")}
        className={cn(
          "absolute inset-y-0 left-0 flex w-[min(78vw,320px)] flex-col bg-surface shadow-pop transition-transform duration-200",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-3">
          <Logo compact />
          <button onClick={onClose} className="grid size-10 place-items-center rounded-lg hover:bg-sunken" aria-label={t("header.close")}>
            <LuX className="size-5" />
          </button>
        </div>

        <nav className={cn("flex-1 overflow-y-auto overscroll-contain px-2 py-1.5", pending && "pointer-events-none")}>
          <ul>
            {NAV.map((item) =>
              "columns" in item ? (
                <li key={item.label} className="border-b border-line/70 last:border-0">
                  <button
                    onClick={() => setExpanded((e) => (e === item.label ? null : item.label))}
                    aria-expanded={expanded === item.label}
                    className={cn("flex w-full items-center justify-between rounded-[8px] px-3 py-2.5 text-[15px] font-semibold", isActive(item, path) && "text-link")}
                  >
                    {t(item.label)}
                    <LuChevronDown className={cn("size-5 text-muted transition-transform", expanded === item.label && "rotate-180")} />
                  </button>
                  {expanded === item.label && (
                    <div className="pb-2">
                      {item.columns.map((col) => (
                        <div key={col.title + col.to} className="px-2 pb-1.5">
                          {item.columns.length > 1 && (
                            <Link to={col.to} onClick={go(col.to)} aria-current={here(col.to) ? "page" : undefined} className={linkCls(col.to, "block px-2 py-1.5 text-[14px] font-bold text-ink")}>
                              {bar(col.to)}
                              {t(col.title)}
                            </Link>
                          )}
                          <ul className="ml-2 border-l-2 border-line pl-1.5">
                            {col.links.map((l) => (
                              <li key={l.to}>
                                <Link to={l.to} onClick={go(l.to)} aria-current={here(l.to) ? "page" : undefined} className={linkCls(l.to, "block px-2.5 py-1.5 text-[14px] text-muted")}>
                                  {bar(l.to)}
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
                <li key={item.label} className="border-b border-line/70 py-0.5">
                  <Link to={item.to} onClick={go(item.to)} aria-current={here(item.to) ? "page" : undefined} className={linkCls(item.to, "block px-3 py-2.5 text-[15px] font-semibold")}>
                    {bar(item.to)}
                    {t(item.label)}
                  </Link>
                </li>
              ),
            )}
          </ul>

          <div className="mt-3 grid grid-cols-2 gap-2 px-1">
            <Link to="/konto" onClick={go("/konto")} className={cn("flex items-center gap-2 rounded-[10px] border px-3 py-2.5 text-[13.5px] font-semibold", here("/konto") ? "border-brand/40 bg-brand/10 text-link" : "border-line")}>
              <LuUser className="size-[18px]" /> {t("header.account")}
            </Link>
            <Link to="/wunschliste" onClick={go("/wunschliste")} className={cn("flex items-center gap-2 rounded-[10px] border px-3 py-2.5 text-[13.5px] font-semibold", here("/wunschliste") ? "border-brand/40 bg-brand/10 text-link" : "border-line")}>
              <LuHeart className="size-[18px]" /> {t("header.wishlist")}
            </Link>
          </div>
        </nav>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-3 py-2.5">
          <div className="flex rounded-[10px] bg-sunken p-1" role="group" aria-label={t("header.language")}>
            {LANGS.map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                aria-pressed={l === lang}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[13px] font-bold",
                  l === lang ? "bg-surface text-link shadow-tile" : "text-muted",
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
