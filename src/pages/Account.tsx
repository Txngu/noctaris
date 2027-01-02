import { NotifyToggle } from "../components/NotifyToggle";
import { isNetworkError } from "../lib/net";
import { useEffect, useState, type FormEvent } from "react";
import { LuBookOpen, LuLibrary, LuLogOut, LuLoaderCircle, LuShieldAlert, LuHeart, LuEye, LuEyeOff, LuChevronRight, LuKeyRound, LuShoppingCart, LuTruck, LuSparkles } from "react-icons/lu";
import { AddressFields, Field, addressErrors, emptyAddress, type Address } from "../components/shop/AddressForm";
import { SavedAddress } from "../components/account/SavedAddress";
import { DeleteAccount, DELETED_FLAG } from "../components/account/DeleteAccount";
import { supabase } from "../lib/supabase";
import { useI18n } from "../lib/i18n";
import { useAuth, type AuthCode } from "../lib/auth";
import { preloadCaptcha } from "../lib/captcha";
import { Link, navigate } from "../lib/router";
import { button } from "../components/ui/Button";
import { cn } from "../lib/cn";
import { OrdersList } from "../components/account/OrdersList";
import { MyTrades } from "../components/account/MyTrades";
import { AccountTour, tourSeen } from "../components/account/AccountTour";
import { PageHero } from "../components/layout/PageHero";
import { useStore } from "../lib/store";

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
  // Sign-up only: password twice, name + address (the address names are the customer's name), billing same or own.
  const [password2, setPassword2] = useState("");
  const [ship, setShip] = useState<Address>(emptyAddress);
  const [bill, setBill] = useState<Address>(emptyAddress);
  const [sameBilling, setSameBilling] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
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
  // Load the free Cloudflare security check early while the sign-in form is shown (src/lib/captcha.ts).
  useEffect(() => { if (ready && !user) preloadCaptcha(); }, [ready, user]);
  // The account was just deleted (DeleteAccount signs out, the sign-in form shows this once).
  useEffect(() => {
    if (user) return;
    try {
      if (sessionStorage.getItem(DELETED_FLAG)) { sessionStorage.removeItem(DELETED_FLAG); setMsg({ kind: "ok", text: t("account.deleteDone") }); }
    } catch { /* private mode */ }
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  // Message from an e-mail link the visitor just opened.
  useEffect(() => {
    if (!notice || notice === "recovery") return;
    setMsg({ kind: notice === "confirmed" ? "ok" : "error", text: t(`auth.notice.${notice}`) });
    if (notice === "linkExpired" || notice === "linkOtherBrowser") setMode("forgot");
    clearNotice();
  }, [notice]); // eslint-disable-line react-hooks/exhaustive-deps

  const errText = (code: AuthCode, message?: string) =>
    code === "offline" ? t("state.notConnectedTitle") : code === "unknown" ? (isNetworkError(message) ? t("net.offlineTitle") : t("net.errorText")) : t(`auth.err.${code}`);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!validEmail) return setMsg({ kind: "error", text: t("auth.badEmail") });
    if (mode !== "forgot" && password.length < 8) return setMsg({ kind: "error", text: t("auth.short") });
    if (mode === "up") {
      const errs = { ...addressErrors(ship, "ship", t("cart.required")), ...(sameBilling ? {} : addressErrors(bill, "bill", t("cart.required"))) };
      if (password2 !== password) errs.password2 = t("auth.mismatch");
      setFieldErrors(errs);
      if (Object.keys(errs).length) return setMsg({ kind: "error", text: errs.password2 && Object.keys(errs).length === 1 ? t("auth.mismatch") : t("auth.fillIn") });
    }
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
    const clean = (a: Address) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    const r = await signUp(mail, password, {
      first_name: ship.first_name.trim(),
      last_name: ship.last_name.trim(),
      full_name: `${ship.first_name} ${ship.last_name}`.trim(),
      phone: ship.phone.trim(),
      shipping_address: clean(ship),
      billing_address: sameBilling ? null : clean(bill),
    });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: errText(r.code, r.message) });
    setPassword("");
    setPassword2("");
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

  const { wishlist } = useStore();
  const count = (n: number) => (n === 1 ? t("account.item") : t("account.items", { n }));
  const [pwSent, setPwSent] = useState(false);
  const sendPasswordLink = async () => {
    if (!user?.email || busy || cool.reset > 0) return;
    setBusy(true);
    const r = await requestReset(user.email);
    setBusy(false);
    if (r.ok) { setPwSent(true); setCool((c) => ({ ...c, reset: 60 })); }
  };
  const signedIn = ready && !!user && !recovery;
  // Owner, 30 Dec 2026: no separate address tab – the address sits with the saved lists; no cart shortcut (it's in the header).
  // Profile first (owner, 1 Jan 2027): opening "Account" shows your account; orders are one click away.
  const tabs = ["things", "orders", "trades", "settings"] as const;
  const [tab, setTab] = useState<(typeof tabs)[number]>(() => {
    const k = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("tab");
    return (tabs as readonly string[]).includes(k ?? "") ? (k as (typeof tabs)[number]) : "things";
  });
  // Initial for the avatar: first letter of the e-mail name.
  const initial = (user?.email ?? "?").trim().charAt(0).toUpperCase();
  // Welcome tour: opens by itself once per account (saved on the account, not the device).
  const [tourOpen, setTourOpen] = useState(false);
  useEffect(() => { if (signedIn && !tourSeen(user)) setTourOpen(true); }, [signedIn, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const shortcuts = [
    { to: "/collection", icon: LuLibrary, title: t("db.collection"), text: t("account.collectionText") },
    { to: "/wishlist", icon: LuHeart, title: t("wish.title"), text: t("account.wishText"), meta: wishlist.length ? count(wishlist.length) : undefined },
    { to: "/binder", icon: LuBookOpen, title: t("binder.title"), text: t("account.bindersText") },
  ];

  return (
    <>
      <PageHero
        crumbs={[{ label: t("auth.title") }]}
        titleA={signedIn ? `${t("account.welcome")}` : ""}
        titleB={signedIn ? "" : t("auth.title")}
        catalog={{ game: null }}
        back={false}
        compact
      >
        {signedIn && (
          <div className="flex flex-wrap items-center gap-3">
            <span aria-hidden="true" className="grid size-11 place-items-center rounded-full bg-white/15 text-[18px] font-extrabold text-white ring-1 ring-white/25">{initial}</span>
            <span className="min-w-0 text-[14.5px] text-white/85">{t("auth.signedInAs", { email: user?.email ?? "" })}</span>
            <button onClick={signOut} className="ml-auto inline-flex h-10 items-center gap-2 rounded-[8px] border border-white/25 bg-white/10 px-3.5 text-[14px] font-semibold text-white transition hover:bg-white/20 sm:ml-2">
              <LuLogOut className="size-[18px]" /> {t("auth.signOut")}
            </button>
          </div>
        )}
      </PageHero>

      <section className="container-x py-8 md:py-10">
        {!ready ? (
          <div className="mx-auto max-w-[880px] space-y-3">
            <div className="h-12 animate-pulse rounded-[8px] bg-sunken" />
            <div className="h-48 animate-pulse rounded-tile bg-sunken" />
          </div>
        ) : user && recovery ? (
          <div className="mx-auto max-w-md"><NewPassword /></div>
        ) : user ? (
          /* Signed in: tabs Profile · Orders · Settings (owner, 30 Dec 2026 / 1 Jan 2027) */
          <div>
            <AccountTour open={tourOpen} user={user} onClose={() => setTourOpen(false)} onGo={(to) => { setTourOpen(false); navigate(to); }} />
            <nav aria-label={t("auth.title")} className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto border-b border-line px-1">
              {tabs.map((k) => (
                <button key={k} type="button" onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
                  className={cn("relative h-12 shrink-0 px-4 text-[15px] font-bold transition", tab === k ? "text-ink after:absolute after:inset-x-3 after:bottom-[-1px] after:h-[3px] after:rounded-full after:bg-brand" : "text-muted hover:text-ink")}>
                  {t(`account.tab_${k}`)}
                </button>
              ))}
              <button type="button" onClick={() => setTourOpen(true)} className="ml-auto flex h-12 shrink-0 items-center gap-1.5 px-3 text-[14px] font-semibold text-muted hover:text-ink">
                <LuSparkles aria-hidden="true" className="size-4" /> {t("tour.show")}
              </button>
              {isAdmin && (
                <Link to="/admin" className="flex h-12 shrink-0 items-center gap-1.5 px-3 text-[14px] font-bold text-link hover:underline">
                  <LuShieldAlert aria-hidden="true" className="size-4" /> Admin
                </Link>
              )}
            </nav>
            <div className="mx-auto max-w-[880px] pt-6">
              {tab === "orders" && <OrdersList />}
              {tab === "trades" && <MyTrades />}
              {tab === "things" && (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {shortcuts.map(({ to, icon: Icon, title, text, meta }) => (
                    <li key={to}>
                      <Link to={to} className="group flex h-full items-center gap-4 rounded-tile border border-line bg-surface p-4 shadow-tile transition hover:border-brand/40">
                        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-tint text-tint-ink"><Icon aria-hidden="true" className="size-5" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15.5px] font-bold">{title}</span>
                          <span className="block text-[13px] text-muted">{text}</span>
                        </span>
                        {meta && <span className="shrink-0 rounded-full bg-tint px-2 py-0.5 text-[12px] font-semibold text-tint-ink">{meta}</span>}
                        <LuChevronRight aria-hidden="true" className="size-4 shrink-0 text-faint transition group-hover:translate-x-0.5 group-hover:text-ink" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {tab === "things" && <div className="mt-6"><SavedAddress /></div>}

              {tab === "settings" && (
                <div className="space-y-4">
                  <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
                    <h2 className="text-[16px] font-bold">{t("account.emailTitle")}</h2>
                    <p className="mt-1 text-[14px] text-muted">{user.email}</p>
                  </section>
                  <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
                    <h2 className="flex items-center gap-2 text-[16px] font-bold"><LuKeyRound aria-hidden="true" className="size-4 text-link" /> {t("account.passwordTitle")}</h2>
                    <p className="mt-1 text-[14px] text-muted">{t("account.passwordText", { email: user.email ?? "" })}</p>
                    <button type="button" onClick={() => void sendPasswordLink()} disabled={busy || cool.reset > 0} className={cn(button({ variant: "outline" }), "mt-3")}>
                      {busy && <LuLoaderCircle className="size-4 animate-spin" />}
                      {cool.reset > 0 ? t("auth.resendIn", { s: cool.reset }) : t("account.passwordSend")}
                    </button>
                    <p aria-live="polite" className="mt-1.5 text-[13px] text-ok">{pwSent ? t("account.passwordSent") : ""}</p>
                  </section>
                  <NotifyToggle />
                  <DeleteAccount />
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Signed out: sign-in form + "why an account" as one block, centred on the page (owner, 22 Dec 2026). */
          /* Centred and larger (owner, 30 Dec 2026): one card in the middle, the reasons for an account below it. */
          <div className={cn("mx-auto w-full", mode === "up" ? "max-w-[760px]" : "max-w-[540px]")}>
          <form onSubmit={submit} noValidate className="w-full space-y-5 rounded-tile border border-line bg-surface p-6 shadow-tile sm:p-9">
            <h2 className="text-center text-[26px] font-extrabold tracking-tight">{t(`auth.title_${mode}`)}</h2>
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
                {mode === "up" && (
                  <label className="mt-3 block">
                    <span className="mb-1.5 block text-[13.5px] font-semibold">{t("auth.password2")}</span>
                    <PasswordInput value={password2} onChange={(v) => { setPassword2(v); if (fieldErrors.password2) setFieldErrors(({ password2: _, ...rest }) => rest); }} autoComplete="new-password" />
                    {fieldErrors.password2 && <span className="mt-1 block text-[12.5px] text-sale">{fieldErrors.password2}</span>}
                  </label>
                )}
                {mode === "in" && (
                  <button type="button" onClick={() => switchMode("forgot")} className="mt-1.5 text-[13px] font-semibold text-link hover:underline">
                    {t("auth.forgot")}
                  </button>
                )}
              </div>
            )}
            {mode === "up" && (
              <fieldset className="space-y-3 border-t border-line pt-4">
                <legend className="sr-only">{t("auth.addressTitle")}</legend>
                <div>
                  <p className="text-[15px] font-bold">{t("auth.addressTitle")}</p>
                  <p className="text-[13px] text-muted">{t("auth.addressSub")}</p>
                </div>
                <AddressFields a={ship} set={setShip} errors={fieldErrors} prefix="ship" />
                <Field label={t("cart.phone")} type="tel" value={ship.phone} onChange={(v) => setShip({ ...ship, phone: v })} autoComplete="tel" />
                <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-[14px]">
                  <input type="checkbox" checked={sameBilling} onChange={(e) => setSameBilling(e.target.checked)} className="size-[18px] accent-brand" />
                  {t("cart.billingSame")}
                </label>
                {!sameBilling && (
                  <div className="border-t border-line pt-3">
                    <p className="mb-3 text-[15px] font-bold">{t("auth.billingTitle")}</p>
                    <AddressFields a={bill} set={setBill} errors={fieldErrors} prefix="bill" />
                  </div>
                )}
              </fieldset>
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
            <div className={mode === "up" ? "hidden" : "mt-8 px-2"}>
              <h2 className="text-center text-[16px] font-bold">{t("account.whyTitle")}</h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {[
                  { icon: LuTruck, text: t("account.why1") },
                  { icon: LuShoppingCart, text: t("account.why2") },
                  { icon: LuLibrary, text: t("account.why3") },
                  { icon: LuHeart, text: t("account.why4") },
                ].map(({ icon: Icon, text }) => (
                  <li key={text} className="flex items-start gap-3 text-[14px] text-muted">
                    <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-link" />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>
    </>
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
    if (!r.ok) return setMsg({ kind: "error", text: r.code === "unknown" ? (isNetworkError(r.message) ? t("net.offlineTitle") : t("net.errorText")) : t(`auth.err.${r.code}`) });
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
