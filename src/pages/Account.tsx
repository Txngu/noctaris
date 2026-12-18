import { NotifyToggle } from "../components/NotifyToggle";
import { useEffect, useState, type FormEvent } from "react";
import { LuBookOpen, LuLibrary, LuLogOut, LuLoaderCircle, LuShieldAlert, LuHeart, LuEye, LuEyeOff } from "react-icons/lu";
import { supabase } from "../lib/supabase";
import { useI18n } from "../lib/i18n";
import { useAuth, type AuthCode } from "../lib/auth";
import { Link } from "../lib/router";
import { button } from "../components/ui/Button";
import { cn } from "../lib/cn";
import { MyOrders } from "./shop/Track";

const input =
  "h-12 w-full rounded-[8px] border border-line bg-surface px-3.5 text-[15px] outline-none transition focus:border-brand/60 focus:ring-4 focus:ring-brand/10";

type Mode = "in" | "up" | "forgot";
type Msg = { kind: "error" | "ok" | "info"; text: string; resend?: boolean } | null;

export function Account() {
  const { t } = useI18n();
  const { user, ready, recovery, notice, clearNotice, signIn, signUp, signOut, resendConfirmation, requestReset } = useAuth();
  const [mode, setMode] = useState<Mode>("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  // Separate waiting times for "send reset link" and "resend confirmation" (Supabase also limits e-mails server-side).
  const [cool, setCool] = useState({ reset: 0, confirm: 0 });
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    if (!user || !supabase) return setIsAdmin(false);
    supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle().then(({ data }) => setIsAdmin(!!data?.is_admin));
  }, [user]);
  useEffect(() => {
    if (cool.reset <= 0 && cool.confirm <= 0) return;
    const id = setTimeout(() => setCool((c) => ({ reset: Math.max(0, c.reset - 1), confirm: Math.max(0, c.confirm - 1) })), 1000);
    return () => clearTimeout(id);
  }, [cool]);
  // Message from an e-mail link the visitor just opened.
  useEffect(() => {
    if (!notice || notice === "recovery") return;
    setMsg({ kind: notice === "confirmed" ? "ok" : "error", text: t(`auth.notice.${notice}`) });
    if (notice === "linkExpired" || notice === "linkOtherBrowser") setMode("forgot");
    clearNotice();
  }, [notice]); // eslint-disable-line react-hooks/exhaustive-deps

  const errText = (code: AuthCode, message?: string) =>
    code === "offline" ? t("state.notConnectedTitle") : code === "unknown" && message ? message : t(`auth.err.${code}`);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!validEmail) return setMsg({ kind: "error", text: t("auth.badEmail") });
    if (mode !== "forgot" && password.length < 8) return setMsg({ kind: "error", text: t("auth.short") });
    setBusy(true);
    setMsg(null);
    const mail = email.trim();
    if (mode === "forgot") {
      const r = await requestReset(mail);
      setBusy(false);
      if (!r.ok) return setMsg({ kind: "error", text: errText(r.code, r.message) });
      setCool((c) => ({ ...c, reset: 60 }));
      return setMsg({ kind: "ok", text: t("auth.resetSent") });
    }
    if (mode === "in") {
      const r = await signIn(mail, password);
      setBusy(false);
      if (!r.ok) return setMsg({ kind: "error", text: errText(r.code, r.message), resend: r.code === "notConfirmed" });
      setPassword("");
      return;
    }
    const r = await signUp(mail, password);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: errText(r.code, r.message) });
    setPassword("");
    if (r.session) return; // confirmation switched off in Supabase → already signed in
    setCool((c) => ({ ...c, confirm: 60 }));
    setMsg({ kind: "ok", text: t("auth.checkMail"), resend: true });
  };

  const resend = async () => {
    if (!validEmail || cool.confirm > 0) return;
    setBusy(true);
    const r = await resendConfirmation(email.trim());
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: errText(r.code, r.message), resend: true });
    setCool((c) => ({ ...c, confirm: 60 }));
    setMsg({ kind: "ok", text: t("auth.resent"), resend: true });
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setMsg(null);
    setPassword("");
  };

  return (
    <section className="container-x py-12 md:py-16">
      <div className="mx-auto max-w-md">
        <h1 className="text-[30px] font-extrabold tracking-tight">{t("auth.title")}</h1>

        {!ready ? (
          <div className="mt-6 h-40 animate-pulse rounded-tile bg-sunken" />
        ) : user && recovery ? (
          <NewPassword />
        ) : user ? (
          <div className="mt-6 rounded-tile border border-line bg-surface p-6 shadow-tile">
            <p className="text-[14.5px] text-muted">{t("auth.signedInAs", { email: user.email ?? "" })}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to="/sammlung" className={button()}>
                <LuLibrary className="size-[18px]" /> {t("db.collection")}
              </Link>
              <Link to="/wunschliste" className={button({ variant: "outline" })}>
                <LuHeart className="size-[18px]" /> {t("wish.title")}
              </Link>
              {isAdmin && (
                <Link to="/admin" className={button({ variant: "outline" })}>
                  <LuShieldAlert className="size-[18px]" /> Admin
                </Link>
              )}
              <Link to="/binder" className={button({ variant: "outline" })}>
                <LuBookOpen className="size-[18px]" /> {t("binder.title")}
              </Link>
              <button onClick={signOut} className={button({ variant: "outline" })}>
                <LuLogOut className="size-[18px]" /> {t("auth.signOut")}
              </button>
            </div>
            <div className="mt-5"><NotifyToggle /></div>
          </div>
        ) : null}
        {ready && user && !recovery && <MyOrders />}
        {!ready || user ? null : (
          <form onSubmit={submit} noValidate className="mt-6 space-y-4 rounded-tile border border-line bg-surface p-6 shadow-tile">
            <h2 className="text-[18px] font-bold">{t(`auth.title_${mode}`)}</h2>
            {mode === "forgot" && <p className="text-[13.5px] leading-relaxed text-muted">{t("auth.forgotText")}</p>}
            <label className="block">
              <span className="mb-1.5 block text-[13.5px] font-semibold">{t("auth.email")}</span>
              <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
            </label>
            {mode !== "forgot" && (
              <div>
                <label className="block">
                  <span className="mb-1.5 block text-[13.5px] font-semibold">{t("auth.password")}</span>
                  <PasswordInput value={password} onChange={setPassword} autoComplete={mode === "in" ? "current-password" : "new-password"} />
                </label>
                {mode === "up" && <span className="mt-1 block text-[12.5px] text-faint">{t("auth.passwordHint")}</span>}
                {mode === "in" && (
                  <button type="button" onClick={() => switchMode("forgot")} className="mt-1.5 text-[13px] font-semibold text-link hover:underline">
                    {t("auth.forgot")}
                  </button>
                )}
              </div>
            )}
            {msg && (
              <div role="status" className={cn("rounded-[8px] px-3 py-2 text-[13.5px] leading-relaxed", msg.kind === "error" ? "bg-sale/10 text-sale" : "bg-ok/10 text-ok")}>
                {msg.text}
                {msg.resend && (
                  <button type="button" onClick={resend} disabled={busy || cool.confirm > 0} className="mt-1.5 block font-semibold text-link underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-faint disabled:no-underline">
                    {cool.confirm > 0 ? t("auth.resendIn", { s: cool.confirm }) : t("auth.resend")}
                  </button>
                )}
              </div>
            )}
            <button type="submit" disabled={busy || (mode === "forgot" && cool.reset > 0)} className={cn(button({ size: "lg" }), "w-full")}>
              {busy && <LuLoaderCircle className="size-5 animate-spin" />}
              {mode === "forgot" && cool.reset > 0 ? t("auth.resendIn", { s: cool.reset }) : t(`auth.submit_${mode}`)}
            </button>
            <div className="flex flex-col gap-1.5">
              {mode !== "up" && (
                <button type="button" onClick={() => switchMode("up")} className="w-full text-center text-[13.5px] font-semibold text-link hover:underline">
                  {t("auth.toSignUp")}
                </button>
              )}
              {mode !== "in" && (
                <button type="button" onClick={() => switchMode("in")} className="w-full text-center text-[13.5px] font-semibold text-link hover:underline">
                  {t("auth.toSignIn")}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

function PasswordInput({ value, onChange, autoComplete }: { value: string; onChange: (v: string) => void; autoComplete: string }) {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <input
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        required
        minLength={8}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(input, "pr-12")}
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? t("auth.hidePassword") : t("auth.showPassword")}
        className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-[6px] text-muted hover:bg-sunken hover:text-ink"
      >
        {show ? <LuEyeOff className="size-[18px]" /> : <LuEye className="size-[18px]" />}
      </button>
    </span>
  );
}

/** Shown after opening a reset link: the visitor must choose a new password before anything else. */
function NewPassword() {
  const { t } = useI18n();
  const { user, setNewPassword, signOut, endRecovery } = useAuth();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [done, setDone] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (pw.length < 8) return setMsg({ kind: "error", text: t("auth.short") });
    if (pw !== pw2) return setMsg({ kind: "error", text: t("auth.mismatch") });
    setBusy(true);
    setMsg(null);
    const r = await setNewPassword(pw);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.code === "unknown" && r.message ? r.message : t(`auth.err.${r.code}`) });
    setPw("");
    setPw2("");
    setDone(true);
  };
  if (done)
    return (
      <div role="status" className="mt-6 rounded-tile border border-line bg-surface p-6 text-[14.5px] shadow-tile">
        <p className="font-semibold text-ok">{t("auth.passwordChanged")}</p>
        <button onClick={endRecovery} className={cn(button(), "mt-4")}>{t("auth.goOn")}</button>
      </div>
    );
  return (
    <form onSubmit={submit} noValidate className="mt-6 space-y-4 rounded-tile border border-line bg-surface p-6 shadow-tile">
      <h2 className="text-[18px] font-bold">{t("auth.newPasswordTitle")}</h2>
      <p className="text-[13.5px] leading-relaxed text-muted">{t("auth.newPasswordText", { email: user?.email ?? "" })}</p>
      <label className="block">
        <span className="mb-1.5 block text-[13.5px] font-semibold">{t("auth.newPassword")}</span>
        <PasswordInput value={pw} onChange={setPw} autoComplete="new-password" />
        <span className="mt-1 block text-[12.5px] text-faint">{t("auth.passwordHint")}</span>
      </label>
      <label className="block">
        <span className="mb-1.5 block text-[13.5px] font-semibold">{t("auth.repeatPassword")}</span>
        <PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" />
      </label>
      {msg && <p role="status" className="rounded-[8px] bg-sale/10 px-3 py-2 text-[13.5px] text-sale">{msg.text}</p>}
      <button type="submit" disabled={busy} className={cn(button({ size: "lg" }), "w-full")}>
        {busy && <LuLoaderCircle className="size-5 animate-spin" />}
        {t("auth.savePassword")}
      </button>
      <button type="button" onClick={signOut} className="w-full text-center text-[13.5px] font-semibold text-link hover:underline">
        {t("auth.cancelReset")}
      </button>
    </form>
  );
}
