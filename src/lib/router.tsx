import {
  createContext,
  useContext,
  useEffect,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from "react";
import { englishAddress } from "./routes";

/**
 * Small hash router. GitHub Pages serves static files only, so routes live
 * after the "#" (e.g. /#/pokemon/sealed). No server rewrites needed.
 */

type Location = { path: string; query: URLSearchParams };

function read(): Location {
  let raw = window.location.hash.replace(/^#/, "") || "/";
  const [p0, q0 = ""] = raw.split("?");
  // Old German address → English one, in place (no extra Back step). See lib/routes.ts.
  const en = englishAddress(p0 || "/", q0);
  if (en) {
    raw = en;
    try { window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#${en}`); } catch { /* ignore */ }
  }
  const [path, qs = ""] = raw.split("?");
  return { path: path || "/", query: new URLSearchParams(qs) };
}

const RouterCtx = createContext<Location>({ path: "/", query: new URLSearchParams() });

// ─── In-app history + scroll memory ─────────────────────────────
// Every page visit gets a number in history.state (nocIdx). A new visit has no number yet; Back/Forward
// (browser button, mobile swipe or our Back button) lands on an entry that already has one.
// Scroll positions are kept per address in sessionStorage and restored on Back/Forward and on reload.
const SCROLL = "noc-y:";
let idx = 0;
function stateIdx(): number | null {
  const v = (window.history.state as { nocIdx?: number } | null)?.nocIdx;
  return typeof v === "number" ? v : null;
}
function markEntry(n: number) {
  try { window.history.replaceState({ ...(window.history.state ?? {}), nocIdx: n }, ""); } catch { /* ignore */ }
}
function saveScroll(hash: string) {
  try { sessionStorage.setItem(SCROLL + hash, String(Math.round(window.scrollY))); } catch { /* ignore */ }
}
/** Scrolls back to where the visitor was – again and again for ~2.5 s while lists and pictures load. */
function restoreScroll(hash: string) {
  let y = 0;
  try { y = Number(sessionStorage.getItem(SCROLL + hash) ?? 0); } catch { /* ignore */ }
  if (!(y > 0)) { window.scrollTo({ top: 0 }); return; }
  const until = Date.now() + 2500;
  let stop = false;
  const cancel = () => { stop = true; };
  window.addEventListener("wheel", cancel, { once: true, passive: true });
  window.addEventListener("touchstart", cancel, { once: true, passive: true });
  const step = () => {
    if (stop || window.location.hash !== hash) return;
    window.scrollTo({ top: y });
    if (Math.abs(window.scrollY - y) > 2 && Date.now() < until) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
/** True when there is an earlier page of this shop in this tab (so "Back" can go there). */
export function canGoBack() {
  return (stateIdx() ?? idx) > 0;
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [loc, setLoc] = useState<Location>(read);
  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    let hash = window.location.hash;
    const known = stateIdx();
    if (known == null) markEntry(0); else { idx = known; restoreScroll(hash); } // reload → same place
    let t = 0;
    const onScroll = () => { window.clearTimeout(t); t = window.setTimeout(() => saveScroll(window.location.hash), 100); };
    const on = () => {
      saveScroll(hash); // still the old page's position
      hash = window.location.hash;
      setLoc(read());
      const n = stateIdx();
      if (n == null) { idx += 1; markEntry(idx); window.scrollTo({ top: 0 }); }
      else { idx = n; restoreScroll(hash); }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("hashchange", on);
    return () => { window.removeEventListener("hashchange", on); window.removeEventListener("scroll", onScroll); window.clearTimeout(t); };
  }, []);
  return <RouterCtx.Provider value={loc}>{children}</RouterCtx.Provider>;
}

export const useLocation = () => useContext(RouterCtx);

export function navigate(to: string) {
  window.location.hash = to.startsWith("/") ? to : `/${to}`;
}

/** Match "/product/:slug" against a path. Returns params or null. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split("/").filter(Boolean);
  const a = path.split("/").filter(Boolean);
  if (p.length !== a.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(":")) params[p[i].slice(1)] = decodeURIComponent(a[i]);
    else if (p[i] !== a[i]) return null;
  }
  return params;
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { to: string };

export function Link({ to, ...rest }: LinkProps) {
  return <a href={`#${to.startsWith("/") ? to : `/${to}`}`} {...rest} />;
}
