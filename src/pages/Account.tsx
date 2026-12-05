import { NotifyToggle } from "../components/NotifyToggle";
import { useEffect, useState, type FormEvent } from "react";
import { LuBookOpen, LuLibrary, LuLogOut, LuLoaderCircle, LuShieldAlert, LuHeart } from "react-icons/lu";
import { supabase } from "../lib/supabase";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { Link } from "../lib/router";
import { button } from "../components/ui/Button";
import { cn } from "../lib/cn";

const input =
  "h-12 w-full rounded-[8px] border border-line bg-surface px-3.5 text-[15px] outline-none transition focus:border-brand/60 focus:ring-4 focus:ring-brand/10";

export function Account() {
  const { t } = useI18n();
  const { user, ready, signIn, signUp, signOut } = useAuth();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    if (!user || !supabase) return setIsAdmin(false);
    supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle().then(({ data }) => setIsAdmin(!!data?.is_admin));
  }, [user]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setMsg({ kind: "error", text: t("auth.short") });
    setBusy(true);
    setMsg(null);
    const err = mode === "in" ? await signIn(email.trim(), password) : await signUp(email.trim(), password);
    setBusy(false);
    if (err === "offline") return setMsg({ kind: "error", text: t("state.notConnectedTitle") });
    if (err) return setMsg({ kind: "error", text: mode === "in" && /invalid/i.test(err) ? t("auth.invalid") : err });
    if (mode === "up") setMsg({ kind: "ok", text: t("auth.checkMail") });
  };

  return (
    <section className="container-x py-12 md:py-16">
      <div className="mx-auto max-w-md">
        <h1 className="text-[30px] font-extrabold tracking-tight">{t("auth.title")}</h1>

        {!ready ? (
          <div className="mt-6 h-40 animate-pulse rounded-tile bg-sunken" />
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
        ) : (
          <form onSubmit={submit} noValidate className="mt-6 space-y-4 rounded-tile border border-line bg-surface p-6 shadow-tile">
            <h2 className="text-[18px] font-bold">{mode === "in" ? t("auth.signInTitle") : t("auth.signUpTitle")}</h2>
            <label className="block">
              <span className="mb-1.5 block text-[13.5px] font-semibold">{t("auth.email")}</span>
              <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13.5px] font-semibold">{t("auth.password")}</span>
              <input
                type="password"
                autoComplete={mode === "in" ? "current-password" : "new-password"}
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={input}
              />
              {mode === "up" && <span className="mt-1 block text-[12.5px] text-faint">{t("auth.passwordHint")}</span>}
            </label>
            {msg && (
              <p role="status" className={cn("rounded-[8px] px-3 py-2 text-[13.5px]", msg.kind === "error" ? "bg-sale/10 text-sale" : "bg-ok/10 text-ok")}>
                {msg.text}
              </p>
            )}
            <button type="submit" disabled={busy} className={cn(button({ size: "lg" }), "w-full")}>
              {busy && <LuLoaderCircle className="size-5 animate-spin" />}
              {mode === "in" ? t("auth.signIn") : t("auth.signUp")}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode((m) => (m === "in" ? "up" : "in"));
                setMsg(null);
              }}
              className="w-full text-center text-[13.5px] font-semibold text-brand hover:underline"
            >
              {mode === "in" ? t("auth.toSignUp") : t("auth.toSignIn")}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
