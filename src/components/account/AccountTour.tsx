import { supabase } from "../../lib/supabase";
import type { User } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import { LuX, LuHeart, LuLibrary, LuBookOpen, LuSparkles } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { button } from "../ui/Button";
import { cn } from "../../lib/cn";

/**
 * Short welcome tour on the account page (owner, 1 Jan 2027).
 * Opens by itself once per ACCOUNT (flag in the user's own auth metadata, so it follows the account
 * to every device), and again from "Show the tour". Steps only describe features that exist.
 */

const SEEN = "nx-account-tour:"; // local cache per user id, so it doesn't flash again before the account update lands
export function tourSeen(user: User | null): boolean {
  if (!user) return true;
  if (user.user_metadata?.account_tour_seen) return true;
  try { return localStorage.getItem(SEEN + user.id) === "1"; } catch { return false; }
}
export function markTourSeen(user: User | null) {
  if (!user) return;
  try { localStorage.setItem(SEEN + user.id, "1"); } catch { /* storage blocked */ }
  if (!user.user_metadata?.account_tour_seen) void supabase?.auth.updateUser({ data: { account_tour_seen: true } });
}

const STEPS = [
  { key: "welcome", icon: LuSparkles, to: null },
  { key: "wishlist", icon: LuHeart, to: "/wishlist" },
  { key: "collection", icon: LuLibrary, to: "/collection" },
  { key: "binder", icon: LuBookOpen, to: "/binder" },
] as const;

export function AccountTour({ open, user, onClose, onGo }: { open: boolean; user: User | null; onClose: () => void; onGo: (to: string) => void }) {
  const { t } = useI18n();
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setI(0);
    const prev = document.activeElement as HTMLElement | null;
    window.setTimeout(() => box.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, STEPS.length - 1));
      if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const close = () => { markTourSeen(user); onClose(); };
  const s = STEPS[i];
  const Icon = s.icon;
  const last = i === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4" onClick={close}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tour-title" onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[460px] rounded-tile bg-surface p-6 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.5)] outline-none sm:p-8">
        <button type="button" onClick={close} aria-label={t("tour.skip")} className="absolute right-3 top-3 grid size-9 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink">
          <LuX className="size-5" />
        </button>
        <span className="grid size-14 place-items-center rounded-full bg-tint text-tint-ink"><Icon aria-hidden="true" className="size-7" /></span>
        <h2 id="tour-title" className="mt-4 text-[22px] font-extrabold tracking-tight">{t(`tour.${s.key}Title`)}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-muted" aria-live="polite">{t(`tour.${s.key}Text`)}</p>
        {s.to && (
          <button type="button" onClick={() => { markTourSeen(user); onGo(s.to!); }} className="mt-3 text-[14px] font-semibold text-link hover:underline">{t("tour.open")} →</button>
        )}
        <div className="mt-6 flex items-center justify-between gap-3">
          <div className="flex gap-1.5" aria-label={t("tour.step", { n: i + 1, total: STEPS.length })}>
            {STEPS.map((x, k) => (
              <button key={x.key} type="button" onClick={() => setI(k)} aria-label={t("tour.step", { n: k + 1, total: STEPS.length })} aria-current={k === i ? "step" : undefined}
                className={cn("h-2 rounded-full transition-all", k === i ? "w-6 bg-brand" : "w-2 bg-line hover:bg-faint")} />
            ))}
          </div>
          <div className="flex gap-2">
            {i > 0 && <button type="button" onClick={() => setI(i - 1)} className={button({ variant: "outline", size: "sm" })}>{t("tour.back")}</button>}
            <button type="button" onClick={() => (last ? close() : setI(i + 1))} className={button({ size: "sm" })}>{last ? t("tour.done") : t("tour.next")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
