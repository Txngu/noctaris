// Connection state for friendly error pages (owner, 29 Dec 2026): customers never see technical error texts –
// only "you're offline" or "something went wrong, try again".
import { useEffect, useState } from "react";

export const isOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

/** true while the browser has a connection; updates when it is lost or comes back. */
export function useOnline() {
  const [online, setOnline] = useState(isOnline);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}

/** Errors that mean "could not reach the server" (no internet, Wi-Fi dropped, server unreachable, timeout). */
export function isNetworkError(e: unknown): boolean {
  if (!isOnline()) return true;
  const m = String(e instanceof Error ? e.message : (e as { message?: string })?.message ?? e);
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timed? ?out|err_internet|err_network|connection/i.test(m);
}
