// Small shared pieces for the binder screens: dialog, confirm, switch, collapsible section, relative time.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LuChevronDown, LuX } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";

export function Dialog({ title, onClose, children, wide, footer, labelledBy }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode; labelledBy?: string }) {
  const { t } = useI18n();
  // Registered once (onClose through a ref): re-registering on every render could drop a key press that
  // arrives while another listener's state update re-renders the page.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);
  return (
    <div role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : labelledBy} className="fixed inset-0 z-[80] grid place-items-center bg-night/70 p-2 text-ink backdrop-blur-[2px] sm:p-4" onClick={onClose}>
      <div className={cn("anim-pop flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-[16px] bg-surface shadow-pop", wide ? "max-w-[720px]" : "max-w-[460px]")} onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="text-[16.5px] font-extrabold leading-tight">{title}</h2>
          <button onClick={onClose} aria-label={t("bnd.close")} className="grid size-9 place-items-center rounded-full hover:bg-sunken"><LuX className="size-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-[14px]">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function Confirm({ title, text, confirm, danger, onYes, onNo, children }: { title: string; text?: ReactNode; confirm: string; danger?: boolean; onYes: () => void; onNo: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <Dialog
      title={title}
      onClose={onNo}
      footer={<>
        <button onClick={onNo} className={button({ variant: "ghost", size: "sm" })}>{t("bnd.cancel")}</button>
        <button onClick={onYes} autoFocus className={cn(button({ size: "sm" }), danger && "bg-sale shadow-none hover:bg-sale")}>{confirm}</button>
      </>}
    >
      {text && <p className="text-muted">{text}</p>}
      {children}
    </Dialog>
  );
}

export function Switch({ checked, onChange, label, hint, dark, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; dark?: boolean; disabled?: boolean }) {
  return (
    <label className={cn("flex cursor-pointer items-start justify-between gap-3 py-1.5", disabled && "cursor-wait opacity-60")}>
      <span className="text-[13.5px]">{label}{hint && <span className={cn("block text-[12px]", dark ? "text-white/50" : "text-muted")}>{hint}</span>}</span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span className={cn("h-5 w-9 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand", checked ? "bg-brand" : dark ? "bg-white/20" : "bg-line")} />
        <span className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow transition", checked ? "left-[18px]" : "left-0.5")} />
      </span>
    </label>
  );
}

export function Section({ title, children, defaultOpen = true, icon }: { title: string; children: ReactNode; defaultOpen?: boolean; icon?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-white/10 py-3 last:border-0">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 text-left text-[12px] font-bold uppercase tracking-wide text-white/55 hover:text-white">
        {icon}<span className="flex-1">{title}</span><LuChevronDown className={cn("size-4 transition", !open && "-rotate-90")} />
      </button>
      {open && <div className="mt-2.5">{children}</div>}
    </section>
  );
}

/** "3 min ago" + exact time as title. */
export function useRelTime() {
  const { lang } = useI18n();
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const df = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { dateStyle: "medium", timeStyle: "short" });
  return (iso: string) => {
    const d = new Date(iso);
    const s = Math.round((d.getTime() - Date.now()) / 1000);
    const a = Math.abs(s);
    const rel = a < 60 ? rtf.format(s, "second") : a < 3600 ? rtf.format(Math.round(s / 60), "minute") : a < 86400 ? rtf.format(Math.round(s / 3600), "hour") : rtf.format(Math.round(s / 86400), "day");
    return { rel, exact: df.format(d) };
  };
}
