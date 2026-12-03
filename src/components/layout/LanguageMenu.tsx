import { useCallback, useRef, useState } from "react";
import { LuChevronDown, LuCheck } from "react-icons/lu";
import { LANGS, useI18n, type Lang } from "../../lib/i18n";
import { useDismiss } from "../ui/useDismiss";
import { cn } from "../../lib/cn";

const LABEL: Record<Lang, string> = { de: "Deutsch", fr: "Français", en: "English" };

export function LanguageMenu() {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={t("header.language")}
        className="flex items-center gap-1.5 rounded px-2 py-1 font-semibold hover:bg-white/10"
      >
        {lang.toUpperCase()} <span className="opacity-60">|</span> €
        <LuChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute right-0 top-full z-50 mt-2 w-40 overflow-hidden rounded-[10px] border border-line bg-surface py-1 text-[13.5px] text-ink shadow-pop"
        >
          {LANGS.map((l) => (
            <li key={l}>
              <button
                role="option"
                aria-selected={l === lang}
                onClick={() => {
                  setLang(l);
                  close();
                }}
                className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-sunken"
              >
                <span>
                  <span className="mr-2 font-semibold text-muted">{l.toUpperCase()}</span>
                  {LABEL[l]}
                </span>
                {l === lang && <LuCheck className="size-4 text-brand" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
