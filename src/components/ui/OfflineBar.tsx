// Small bar at the bottom while the internet is gone, and a short "Back online" when it returns.
import { useEffect, useRef, useState } from "react";
import { LuWifiOff, LuWifi } from "react-icons/lu";
import { useOnline } from "../../lib/net";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";

export function OfflineBar() {
  const online = useOnline();
  const { t } = useI18n();
  const [back, setBack] = useState(false);
  const was = useRef(online);
  useEffect(() => {
    if (online && !was.current) {
      setBack(true);
      const id = window.setTimeout(() => setBack(false), 3000);
      was.current = online;
      return () => window.clearTimeout(id);
    }
    was.current = online;
  }, [online]);
  const show = !online || back;
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex justify-center px-4">
      {show && (
        <span className={cn("pointer-events-auto inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-semibold shadow-pop",
          online ? "bg-ok text-white" : "bg-night text-night-ink")}>
          {online ? <LuWifi className="size-4" /> : <LuWifiOff className="size-4" />}
          {online ? t("net.backOnline") : t("net.offlineBar")}
        </span>
      )}
    </div>
  );
}
