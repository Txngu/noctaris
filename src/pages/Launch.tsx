// Launch countdown page (owner, 29 Dec 2026): before the launch, visitors see only this page. When the timer
// reaches zero the shop opens by itself. Texts and date come from Admin → Launch countdown (shop41.sql).
import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n";
import { LogoMark } from "../components/layout/Logo";
import { cn } from "../lib/cn";
import { msLeft, type Launch } from "../data/launch";

const pad = (n: number) => String(n).padStart(2, "0");

function Cell({ v, label }: { v: string; label: string }) {
  return (
    <div className="flex min-w-[4.2rem] flex-col items-center sm:min-w-[6.5rem]">
      <span key={v} className="launch-tick block text-[44px] font-extrabold leading-none tabular-nums tracking-tight sm:text-[84px]">{v}</span>
      <span className="mt-2 text-[10.5px] font-semibold uppercase tracking-[0.22em] text-faint sm:text-[12px]">{label}</span>
    </div>
  );
}

export function LaunchPage({ launch, onOpen, preview }: { launch: Launch; onOpen: () => void; preview?: boolean }) {
  const { t, lang } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  const left = msLeft(launch, now);
  const done = left === 0;

  // countdown over: a short "We're open", then the shop fades in by itself
  useEffect(() => {
    if (!done || preview) return;
    const a = window.setTimeout(() => setLeaving(true), 2600);
    const b = window.setTimeout(onOpen, 3300);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
  }, [done, preview, onOpen]);

  const s = Math.floor((left ?? 0) / 1000);
  const parts = [
    [pad(Math.floor(s / 86400)), t("launch.days")], [pad(Math.floor((s % 86400) / 3600)), t("launch.hours")],
    [pad(Math.floor((s % 3600) / 60)), t("launch.minutes")], [pad(s % 60), t("launch.seconds")],
  ] as const;
  const date = launch.at
    ? new Intl.DateTimeFormat(lang === "en" ? "en-GB" : `${lang}-LU`, { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Luxembourg" }).format(new Date(launch.at))
    : null;

  return (
    <main className={cn("surface-night on-night relative isolate grid min-h-dvh place-items-center overflow-hidden px-5 py-14 transition-opacity duration-700",
      leaving && "opacity-0")}>
      <LogoMark className="launch-star pointer-events-none absolute left-1/2 top-1/2 -z-10 size-[min(140vw,900px)] -translate-x-1/2 -translate-y-1/2 opacity-[0.07]" />
      <div className="w-full max-w-4xl text-center">
        <div className="flex items-center justify-center gap-3">
          <LogoMark className="size-10" />
          <span className="text-[12px] font-semibold uppercase tracking-[0.3em] text-muted">{t("launch.eyebrow")}</span>
        </div>
        <h1 className="mx-auto mt-8 max-w-3xl text-[36px] font-extrabold leading-[1.05] tracking-tight sm:text-[60px]">
          {done ? t("launch.open") : launch.title || t("launch.title")}
        </h1>
        {!done && <p className="mx-auto mt-5 max-w-xl text-[15.5px] text-muted sm:text-[17px]">{launch.text || t("launch.text")}</p>}

        {left != null && !done && (
          <div role="timer" aria-label={date ? t("launch.opensOn", { date }) : undefined}
            className="mt-12 flex items-start justify-center gap-1 sm:gap-4">
            {parts.map(([v, label], i) => (
              <div key={label} className="flex items-start">
                <Cell v={v} label={label} />
                {i < 3 && <span aria-hidden="true" className="px-0.5 text-[36px] font-light leading-none text-faint sm:text-[70px]">:</span>}
              </div>
            ))}
          </div>
        )}
        <p className="mt-10 text-[13.5px] font-semibold uppercase tracking-[0.18em] text-link">
          {done ? "" : date ? t("launch.opensOn", { date }) : t("launch.soon")}
        </p>
        {(done || preview) && (
          <button onClick={() => { setLeaving(true); window.setTimeout(onOpen, 600); }}
            className="mt-6 inline-flex h-12 items-center rounded-[10px] bg-brand px-6 text-[15px] font-semibold text-on-brand hover:bg-brand-hover">
            {t("launch.enter")}</button>
        )}
      </div>
    </main>
  );
}
