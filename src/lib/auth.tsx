import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { AuthError, EmailOtpType, User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { captchaToken } from "./captcha";

/**
 * Accounts (Supabase Auth, e-mail + password, e-mail confirmation required).
 *
 * E-mail links (confirm sign-up, reset password) come back to the site as
 *   …/noctaris/?auth=signup&code=…            (PKCE – default Supabase e-mail templates)
 *   …/noctaris/?token_hash=…&type=recovery     (optional token-hash templates, see README)
 * They are read here once, removed from the address bar, and the visitor lands on #/konto.
 *
 * Security:
 *  - A reset link only proves access to the mailbox; with PKCE it also only works in the browser that asked for it.
 *  - Links are single use and expire (Supabase setting "Email OTP expiration").
 *  - "Forgot password" always answers the same way, whether an account exists or not (no account guessing).
 *  - After a new password is set, every other session of that account is signed out.
 *  - Passwords are never logged or stored by us.
 */

export type AuthCode =
  | "offline"
  | "invalid"
  | "notConfirmed"
  | "rateLimit"
  | "weak"
  | "samePassword"
  | "linkExpired"
  | "linkOtherBrowser"
  | "network"
  | "captcha"
  | "unknown";

export type AuthResult = { ok: true; session?: boolean } | { ok: false; code: AuthCode; message?: string };

/** What happened with an e-mail link the visitor just opened. */
export type LinkNotice = "confirmed" | "recovery" | "linkExpired" | "linkOtherBrowser" | null;

type Auth = {
  user: User | null;
  ready: boolean;
  /** True while the visitor came from a reset link and still has to choose a new password. */
  recovery: boolean;
  notice: LinkNotice;
  clearNotice: () => void;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  /** `profile` = name, phone and addresses from the sign-up form (saved into the profile by the database, shop38.sql). */
  signUp: (email: string, password: string, profile?: Record<string, unknown>) => Promise<AuthResult>;
  resendConfirmation: (email: string) => Promise<AuthResult>;
  requestReset: (email: string) => Promise<AuthResult>;
  setNewPassword: (password: string) => Promise<AuthResult>;
  /** Leave the "choose a new password" step after the success message was read. */
  endRecovery: () => void;
  signOut: () => Promise<void>;
};

const AuthCtx = createContext<Auth | null>(null);

/** Fresh CAPTCHA token (src/lib/captcha.ts). null = the check failed; undefined = CAPTCHA not set up. */
async function captcha(): Promise<string | undefined | null> {
  try { return await captchaToken(document.documentElement.lang); } catch { return null; }
}
const CAPTCHA_FAIL: AuthResult = { ok: false, code: "captcha" };

/** Base address of the site without query or hash, e.g. https://txngu.github.io/noctaris/ */
const base = () => `${window.location.origin}${window.location.pathname}`;

function mapError(e: AuthError | null | undefined): AuthResult {
  if (!e) return { ok: true };
  const code = (e as AuthError & { code?: string }).code ?? "";
  const msg = e.message ?? "";
  if (code === "invalid_credentials" || /invalid login credentials/i.test(msg)) return { ok: false, code: "invalid" };
  if (code === "email_not_confirmed" || /not confirmed/i.test(msg)) return { ok: false, code: "notConfirmed" };
  if (/rate limit|too many|over_email_send_rate_limit|over_request_rate_limit/i.test(code + msg) || e.status === 429)
    return { ok: false, code: "rateLimit" };
  if (code === "weak_password" || /password should|weak/i.test(msg)) return { ok: false, code: "weak", message: msg };
  if (code === "same_password" || /different from the old/i.test(msg)) return { ok: false, code: "samePassword" };
  if (/captcha/i.test(code + msg)) return { ok: false, code: "captcha" };
  if (/otp_expired|expired|invalid.*(token|link)/i.test(code + msg)) return { ok: false, code: "linkExpired" };
  if (/code verifier|code_verifier|flow_state/i.test(code + msg)) return { ok: false, code: "linkOtherBrowser" };
  if (/fetch|network/i.test(msg)) return { ok: false, code: "network" };
  return { ok: false, code: "unknown", message: msg };
}

/** Remove the link parameters from the address bar and go to the account page. */
function cleanUrl(to = "/account") {
  window.history.replaceState(null, "", `${base()}#${to}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** The link codes are single use – read them exactly once per page load. */
let linkOnce: Promise<LinkNotice> | null = null;
const handleLink = () => (linkOnce ??= readLink());

/** Read an e-mail link (code / token_hash / error). */
async function readLink(): Promise<LinkNotice> {
  if (!supabase) return null;
  const q = new URLSearchParams(window.location.search);
  // Supabase may also put errors behind the hash: #error=…&error_code=otp_expired
  const h = new URLSearchParams(window.location.hash.replace(/^#\/?/, "").split("?").pop() ?? "");
  const errCode = q.get("error_code") ?? h.get("error_code") ?? (q.get("error") || h.get("error") ? "error" : null);
  const kind = q.get("auth") ?? q.get("type");
  if (errCode) {
    cleanUrl();
    return "linkExpired";
  }
  const tokenHash = q.get("token_hash");
  const type = q.get("type") as EmailOtpType | null;
  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    cleanUrl();
    if (error) return mapError(error).ok ? null : "linkExpired";
    return type === "recovery" ? "recovery" : "confirmed";
  }
  const code = q.get("code");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    cleanUrl();
    if (error) {
      const r = mapError(error);
      // Sign-up link opened in another browser: the address IS confirmed (Supabase confirms before redirecting),
      // only the automatic sign-in failed. A reset link must be opened where it was requested.
      if (kind === "recovery") return r.ok ? null : r.code === "linkOtherBrowser" ? "linkOtherBrowser" : "linkExpired";
      return r.ok ? null : r.code === "linkOtherBrowser" ? "confirmed" : "linkExpired";
    }
    return kind === "recovery" ? "recovery" : "confirmed";
  }
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!supabase);
  // Kept for this tab: a reload during "choose a new password" must not skip that step.
  const [recovery, setRecoveryState] = useState(() => {
    try { return sessionStorage.getItem("noc-recovery") === "1"; } catch { return false; }
  });
  const setRecovery = (v: boolean) => {
    setRecoveryState(v);
    try { if (v) sessionStorage.setItem("noc-recovery", "1"); else sessionStorage.removeItem("noc-recovery"); } catch { /* ignore */ }
  };
  const [notice, setNotice] = useState<LinkNotice>(null);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (event === "SIGNED_OUT") setRecovery(false);
    });
    (async () => {
      const n = await handleLink().catch(() => "linkExpired" as const);
      const { data: s } = await supabase.auth.getSession();
      if (!alive) return;
      setUser(s.session?.user ?? null);
      if (n === "recovery") setRecovery(true);
      if (!s.session) setRecovery(false);
      setNotice(n);
      setReady(true);
    })();
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const value: Auth = {
    user,
    ready,
    recovery,
    notice,
    clearNotice: () => setNotice(null),
    signIn: async (email, password) => {
      if (!supabase) return { ok: false, code: "offline" };
      const captchaToken = await captcha();
      if (captchaToken === null) return CAPTCHA_FAIL;
      const { error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } });
      return mapError(error);
    },
    signUp: async (email, password, profile) => {
      if (!supabase) return { ok: false, code: "offline" };
      const captchaToken = await captcha();
      if (captchaToken === null) return CAPTCHA_FAIL;
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${base()}?auth=signup`, data: profile, captchaToken },
      });
      if (error) return mapError(error);
      // With confirmation switched off Supabase signs in right away; otherwise there is no session yet.
      return { ok: true, session: !!data.session };
    },
    resendConfirmation: async (email) => {
      if (!supabase) return { ok: false, code: "offline" };
      const captchaToken = await captcha();
      if (captchaToken === null) return CAPTCHA_FAIL;
      const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${base()}?auth=signup`, captchaToken } });
      const r = mapError(error);
      // Do not reveal whether the address exists – only rate limits / network problems are shown.
      return r.ok || (r.code !== "rateLimit" && r.code !== "network" && r.code !== "captcha") ? { ok: true } : r;
    },
    requestReset: async (email) => {
      if (!supabase) return { ok: false, code: "offline" };
      const captchaToken = await captcha();
      if (captchaToken === null) return CAPTCHA_FAIL;
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${base()}?auth=recovery`, captchaToken });
      const r = mapError(error);
      return r.ok || (r.code !== "rateLimit" && r.code !== "network" && r.code !== "captcha") ? { ok: true } : r;
    },
    setNewPassword: async (password) => {
      if (!supabase) return { ok: false, code: "offline" };
      const { error } = await supabase.auth.updateUser({ password });
      if (error) return mapError(error);
      // Someone who knew the old password is thrown out everywhere else.
      await supabase.auth.signOut({ scope: "others" }).catch(() => undefined);
      return { ok: true };
    },
    endRecovery: () => setRecovery(false),
    signOut: async () => {
      await supabase?.auth.signOut();
      setRecovery(false);
    },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth outside provider");
  return ctx;
}
