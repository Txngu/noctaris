/**
 * GitHub Pages keeps the old page in the browser for up to ~10 minutes after an upload, so visitors (and the
 * owner, 30 Dec 2026: "it still looks like the old version") keep seeing the old site. Every few minutes and when
 * the tab comes back, we compare the build file named in index.html with the one running. If a new one is online,
 * the next click to another page reloads the site – nobody loses what they typed on the current page.
 */
const running = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="assets/index-"]')?.src.split("/").pop() ?? null;

export function startVersionCheck() {
  const current = running();
  if (!current || import.meta.env.DEV) return;
  let outdated = false;
  let last = 0;
  const check = async () => {
    if (outdated || Date.now() - last < 60_000) return;
    last = Date.now();
    try {
      const html = await (await fetch(`${import.meta.env.BASE_URL}index.html?v=${Date.now()}`, { cache: "no-store" })).text();
      const online = /assets\/(index-[\w-]+\.js)/.exec(html)?.[1];
      if (online && online !== current) outdated = true;
    } catch { /* offline – try again later */ }
  };
  window.setInterval(() => void check(), 5 * 60_000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void check(); });
  window.addEventListener("hashchange", () => { if (outdated) window.location.reload(); else void check(); });
  void check();
}
