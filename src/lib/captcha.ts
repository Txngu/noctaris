/**
 * Cloudflare Turnstile (free) for sign-up, sign-in, resend and password reset (owner, 1 Jan 2027).
 *
 * - The site key is PUBLIC (VITE_TURNSTILE_SITEKEY). The secret key goes ONLY into
 *   Supabase → Authentication → Bot and Abuse Protection. Never into this code.
 * - Empty site key = no CAPTCHA, so nothing breaks before the owner has set it up.
 *   Order: 1) put the site key in .env.production and upload, 2) THEN switch CAPTCHA on in Supabase.
 * - Usually invisible. Only if Cloudflare is unsure, a small check box appears at the bottom of the page.
 * - Tokens are single-use: every request gets a fresh one.
 */
const SITEKEY = (import.meta.env.VITE_TURNSTILE_SITEKEY as string | undefined)?.trim() || "";
const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type Turnstile = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  execute: (id: string) => void;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: Turnstile } }

export const captchaEnabled = !!SITEKEY;

let loading: Promise<Turnstile> | null = null;
function load(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) {
    loading = new Promise<Turnstile>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SRC;
      s.async = true;
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("captcha")));
      s.onerror = () => { loading = null; s.remove(); reject(new Error("captcha")); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

/** Warm up the script when a sign-in form is shown, so the first click is fast. */
export function preloadCaptcha() {
  if (SITEKEY) void load().catch(() => undefined);
}

/** A fresh token, or undefined when CAPTCHA is not set up. Throws "captcha" when the check failed. */
export async function captchaToken(lang?: string): Promise<string | undefined> {
  if (!SITEKEY) return undefined;
  const ts = await load();
  const box = document.createElement("div");
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Security check");
  box.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:90";
  document.body.appendChild(box);
  let id = "";
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("captcha")), 120_000);
      id = ts.render(box, {
        sitekey: SITEKEY,
        execution: "execute",
        appearance: "interaction-only",
        language: lang || "auto",
        callback: (tok: string) => { window.clearTimeout(timer); resolve(tok); },
        "error-callback": () => { window.clearTimeout(timer); reject(new Error("captcha")); },
        "expired-callback": () => { window.clearTimeout(timer); reject(new Error("captcha")); },
      });
      ts.execute(id);
    });
  } finally {
    try { if (id) ts.remove(id); } catch { /* already gone */ }
    box.remove();
  }
}
