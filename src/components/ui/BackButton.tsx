import { LuArrowLeft } from "react-icons/lu";
import { canGoBack, navigate } from "../../lib/router";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";

/**
 * "Back" to the page the visitor really came from – with its filters, page and scroll position
 * (browser history). Opened directly (new tab, shared link): goes to `fallback` inside the shop instead.
 */
export function BackButton({ fallback, label, tone = "light", className }: { fallback: string; label?: string; tone?: "light" | "onDark" | "onBright"; className?: string }) {
  const { t } = useI18n();
  const go = () => (canGoBack() ? window.history.back() : navigate(fallback));
  return (
    <button
      type="button"
      onClick={go}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full pl-2.5 pr-3.5 text-[13.5px] font-semibold transition active:scale-[0.98]",
        tone === "light" && "border border-line bg-surface text-ink shadow-tile hover:border-brand/40 hover:text-link",
        tone === "onDark" && "border border-white/25 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20",
        tone === "onBright" && "border border-[#2a1700]/20 bg-white/35 text-[#2a1700] hover:bg-white/55",
        className,
      )}
    >
      <LuArrowLeft className="size-4" /> {label ?? t("page.back")}
    </button>
  );
}
