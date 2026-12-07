import { useCallback, useRef, useState } from "react";
import { LuChevronDown, LuArrowRight } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { Link, useLocation } from "../../lib/router";
import { cn } from "../../lib/cn";
import { useDismiss } from "../ui/useDismiss";
import { NAV, type NavItem } from "./navData";

const under = (path: string, to: string) => {
  const base = to.split("?")[0];
  return path === base || path.startsWith(base + "/");
};

/** A top-level item is active when its own link matches; dropdown children count only if no top-level link does. */
function isActive(item: NavItem, path: string) {
  if (under(path, item.to)) return true;
  if (NAV.some((n) => under(path, n.to))) return false;
  return "columns" in item && item.columns.some((c) => under(path, c.to) || c.links.some((l) => under(path, l.to)));
}

const itemCls =
  "relative flex h-12 items-center gap-1.5 text-[14.5px] font-semibold text-ink transition-colors hover:text-link";

function Dropdown({ item }: { item: Extract<NavItem, { columns: unknown }> }) {
  const { t } = useI18n();
  const { path } = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLLIElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const active = isActive(item, path);
  const wide = item.columns.length > 2;

  return (
    <li
      ref={ref}
      className={cn(!wide && "relative")}
      onMouseEnter={() => {
        window.clearTimeout(timer.current);
        setOpen(true);
      }}
      onMouseLeave={() => {
        timer.current = window.setTimeout(close, 120);
      }}
    >
      <button
        className={cn(itemCls, (active || open) && "text-link")}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {t(item.label)}
        <LuChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        {active && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-brand" />}
      </button>

      {open && (
        <div
          className={cn(
            "absolute top-full z-40 pt-1",
            wide ? "inset-x-0" : "left-1/2 -translate-x-1/2",
          )}
        >
          <div
            className={cn(
              "rounded-b-[14px] rounded-t-[6px] border border-line bg-surface shadow-pop",
              wide ? "container-x !px-0" : "min-w-[240px]",
            )}
          >
            <div className={cn("grid gap-2 p-5", wide ? "grid-cols-4 gap-6 p-7" : item.columns.length === 2 ? "grid-cols-2 gap-6" : "")}>
              {item.columns.map((col) => (
                <div key={col.title + col.to}>
                  {item.columns.length > 1 && (
                    <Link
                      to={col.to}
                      onClick={close}
                      className="group mb-2 flex items-center gap-1.5 text-[15px] font-bold text-ink hover:text-link"
                    >
                      {t(col.title)}
                      <LuArrowRight className="size-3.5 -translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" />
                    </Link>
                  )}
                  <ul className="space-y-0.5">
                    {col.links.map((l) => (
                      <li key={l.to}>
                        <Link
                          to={l.to}
                          onClick={close}
                          className="-mx-2 block rounded-md px-2 py-1.5 text-[14px] text-muted hover:bg-sunken hover:text-ink"
                        >
                          {t(l.label)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </li>
  );
}

export function MainNav() {
  const { t } = useI18n();
  const { path } = useLocation();
  return (
    <nav aria-label="Hauptnavigation" className="relative hidden border-y border-line bg-surface lg:block">
      <ul className="container-x flex items-center justify-between">
        {NAV.map((item) =>
          "columns" in item ? (
            <Dropdown key={item.label} item={item} />
          ) : (
            <li key={item.label}>
              <Link to={item.to} className={cn(itemCls, isActive(item, path) && "text-link")}>
                {item.to === "/neuheiten" ? <span className="btn-shine -my-1 rounded-full px-3 py-1 text-[14px] font-bold">{t(item.label)}</span> : t(item.label)}
                {isActive(item, path) && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-brand" />}
              </Link>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}
