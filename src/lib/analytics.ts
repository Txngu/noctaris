// Cloudflare Web Analytics (free, no cookies – owner, 29 Dec 2026).
// Loads only in the built site and only when a token is set (VITE_CF_ANALYTICS_TOKEN in .env.production).
// The token is public by design (Cloudflare puts it in the page); it is not a secret.
// Note: Cloudflare does not support hash links (#/…) – visits, countries, devices, referrers and Core Web Vitals
// are counted, the split by page is not reliable.
export function loadAnalytics() {
  const token = (import.meta.env.VITE_CF_ANALYTICS_TOKEN as string | undefined)?.trim();
  if (!token || import.meta.env.DEV || typeof document === "undefined") return;
  if (document.querySelector("script[data-cf-beacon]")) return; // never twice (would double the counts)
  const s = document.createElement("script");
  s.defer = true;
  s.src = "https://static.cloudflareinsights.com/beacon.min.js";
  s.setAttribute("data-cf-beacon", JSON.stringify({ token }));
  document.head.appendChild(s);
}
