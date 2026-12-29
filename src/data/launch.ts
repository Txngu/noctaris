// Launch countdown (owner, 29 Dec 2026; shop41.sql): before the launch, visitors see only the countdown page.
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

export type Launch = { mode: boolean; at: string | null; title: string | null; text: string | null; offset: number };
const KEY = "nx-launch";
const OPEN: Launch = { mode: false, at: null, title: null, text: null, offset: 0 };

/** Closed = launch mode on and the countdown has not reached zero (no date = closed until switched off). */
export const isClosed = (l: Launch, now = Date.now()) => l.mode && (!l.at || now + l.offset < Date.parse(l.at));
/** Milliseconds left (server clock). */
export const msLeft = (l: Launch, now = Date.now()) => (l.at ? Math.max(0, Date.parse(l.at) - (now + l.offset)) : null);

function cached(): Launch | null {
  try { const v = localStorage.getItem(KEY); return v ? { ...OPEN, ...(JSON.parse(v) as Launch) } : null; } catch { return null; }
}
export async function fetchLaunch(): Promise<Launch> {
  if (!supabase) return OPEN;
  const { data, error } = await supabase.rpc("launch_info");
  if (error || !data) throw new Error(error?.message ?? "no launch info"); // e.g. shop41.sql not run yet
  const d = data as { mode: boolean; at: string | null; title: string | null; text: string | null; now: string };
  const l: Launch = { mode: !!d.mode, at: d.at, title: d.title, text: d.text, offset: Date.parse(d.now) - Date.now() };
  try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* private mode */ }
  return l;
}

let first: Promise<Launch> | null = null;
/** Started from main.tsx before React renders, so the answer is usually there at the first paint. */
export function startLaunch() {
  first ??= fetchLaunch().catch(() => cached() ?? OPEN);
  return first;
}

/** null while the very first answer is not known yet (only on a visitor's first visit; max ~2.5 s). */
export function useLaunch(): Launch | null {
  const [l, setL] = useState<Launch | null>(() => cached());
  useEffect(() => {
    let alive = true;
    void startLaunch().then((v) => alive && setL(v));
    // a slow or broken connection must not keep the page empty: open the normal shop after 2.5 s
    const id = window.setTimeout(() => alive && setL((cur) => cur ?? OPEN), 2500);
    // the admin may change the date: check again when the visitor comes back to the tab
    const again = () => { if (document.visibilityState === "visible") fetchLaunch().then((v) => alive && setL(v), () => {}); };
    document.addEventListener("visibilitychange", again);
    return () => { alive = false; window.clearTimeout(id); document.removeEventListener("visibilitychange", again); };
  }, []);
  return l;
}
