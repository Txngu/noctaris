import { cn } from "../../lib/cn";

/**
 * PLACEHOLDER logo – compass star + wordmark, drawn to match the references.
 * Replace with the official file when available (keep the same size props).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <circle cx="32" cy="32" r="19" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.2" />
      <path fill="#6d3bf5" d="M32 1l4.6 26.4L63 32l-26.4 4.6L32 63l-4.6-26.4L1 32l26.4-4.6z" />
      <path fill="#2a1d78" className="dark:fill-[#c6b4ff]" d="M32 1l4.6 26.4L32 32zM63 32l-26.4 4.6L32 32zM32 63l-4.6-26.4L32 32zM1 32l26.4-4.6L32 32z" opacity=".55" />
      <path fill="#6d3bf5" d="M32 14l2.2 15.8L50 32l-15.8 2.2L32 50l-2.2-15.8L14 32l15.8-2.2z" transform="rotate(45 32 32)" opacity=".8" />
      <circle cx="32" cy="32" r="2.6" fill="#fff" />
    </svg>
  );
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 text-ink", className)}>
      <LogoMark className={compact ? "size-9" : "size-11 md:size-14"} />
      <span className="flex flex-col leading-none">
        <span
          className={cn("font-semibold tracking-[0.06em]", compact ? "text-[19px]" : "text-[21px] md:text-[29px]")}
          style={{ fontFamily: '"Cinzel", "Trajan Pro", Georgia, "Times New Roman", serif' }}
        >
          NOCTARIS
        </span>
        <span className={cn("mt-1 self-center font-semibold tracking-[0.32em] text-muted", compact ? "text-[7px]" : "text-[8px] md:text-[10px]")}>
          TRADING CARDS
        </span>
      </span>
    </span>
  );
}
