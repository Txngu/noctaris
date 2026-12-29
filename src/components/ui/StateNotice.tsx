import type { ReactNode } from "react";
import { LuPlugZap, LuPackageOpen, LuTriangleAlert } from "react-icons/lu";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { useOnline } from "../../lib/net";
import { IssueScene } from "./IssuePage";

const ICONS = {
  offline: LuPlugZap,
  empty: LuPackageOpen,
  error: LuTriangleAlert,
};

/** Designed empty / error / not-connected state used across the shop. */
export function StateNotice({
  kind,
  title,
  text,
  action,
  className,
}: {
  kind: keyof typeof ICONS;
  title: string;
  text?: string;
  action?: ReactNode;
  className?: string;
}) {
  const online = useOnline();
  const { t } = useI18n();
  // A failed load while the internet is gone: say so (and the page reloads by itself when it comes back).
  if (kind === "error" && !online) { title = t("net.offlineTitle"); text = t("net.offlineText"); }
  const scene = kind === "error" ? (online ? "error" : "offline") : null;
  const Icon = ICONS[kind];
  return (
    <div
      role={kind === "error" ? "alert" : undefined}
      className={cn(
        "flex flex-col items-center justify-center rounded-tile border border-dashed border-line bg-surface px-6 py-12 text-center",
        className,
      )}
    >
      {scene ? <IssueScene kind={scene} className="h-20" /> : (
        <span className="grid size-12 place-items-center rounded-full bg-tint text-tint-ink">
          <Icon className="size-6" />
        </span>
      )}
      <p className="mt-4 text-[16px] font-bold">{title}</p>
      {text && <p className="mt-1.5 max-w-md text-[14px] text-muted">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
