// Admin → 2-step login (audit S-8, 29 Dec 2026). Uses Supabase Auth's built-in MFA (TOTP authenticator app,
// e.g. Proton Pass, Google/Microsoft Authenticator, 2FAS) – free, no extra service. Database side: shop40.sql.
import { useCallback, useEffect, useState } from "react";
import { LuShieldCheck, LuShieldAlert, LuLoaderCircle, LuTrash2, LuKeyRound } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";

type Factor = { id: string; friendly_name?: string; status: string; created_at: string };
type State = { level: string | null; next: string | null; factors: Factor[]; required: boolean | null };

async function loadState(): Promise<State> {
  const db = supabase!;
  const [aal, list, set] = await Promise.all([
    db.auth.mfa.getAuthenticatorAssuranceLevel(),
    db.auth.mfa.listFactors(),
    db.from("shop_settings").select("admin_mfa_required").limit(1).maybeSingle(),
  ]);
  return {
    level: aal.data?.currentLevel ?? null,
    next: aal.data?.nextLevel ?? null,
    factors: ((list.data?.all ?? []) as Factor[]).filter((f) => (f as { factor_type?: string }).factor_type !== "phone"),
    required: set.error ? null : !!(set.data as { admin_mfa_required?: boolean } | null)?.admin_mfa_required, // null = shop40.sql not run
  };
}

/** 6-digit code field + check (used for sign-in and for confirming a new authenticator). */
function CodeForm({ factorId, onDone, label }: { factorId: string; onDone: () => void; label: string }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setErr("Enter the 6 digits from your authenticator app.");
    setBusy(true); setErr("");
    const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (error) { setCode(""); return setErr("That code did not work. Wait for the next code and try again."); }
    onDone();
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label className="block">
        <span className="mb-1 block text-[13px] font-semibold">{label}</span>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus
          aria-invalid={!!err} className="h-11 w-40 rounded-[8px] border border-line bg-surface px-3 text-center font-mono text-[20px] tracking-[0.3em] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10" />
      </label>
      <button disabled={busy} className={button()}>{busy && <LuLoaderCircle className="size-4 animate-spin" />}Confirm</button>
      {err && <p role="alert" className="w-full text-[13px] text-sale">{err}</p>}
    </form>
  );
}

/**
 * Wraps the admin area. An admin who has an authenticator must type the code once per sign-in before the admin
 * pages open (Supabase "aal2"). With "required" ON the database itself refuses admin actions without it.
 */
export function MfaGate({ children }: { children: React.ReactNode }) {
  const [s, setS] = useState<State | null>(null);
  const refresh = useCallback(() => { void loadState().then(setS).catch(() => setS({ level: null, next: null, factors: [], required: null })); }, []);
  useEffect(refresh, [refresh]);
  if (!s) return <div className="h-40 animate-pulse rounded-tile bg-sunken" />;
  const verified = s.factors.find((f) => f.status === "verified");
  if (verified && s.level !== "aal2") {
    return (
      <div className="mx-auto max-w-md rounded-tile border border-line bg-surface p-6">
        <LuKeyRound className="size-7 text-link" />
        <h1 className="mt-2 text-[20px] font-bold">2-step login</h1>
        <p className="mb-4 mt-1 text-[14px] text-muted">Open your authenticator app and enter the current 6-digit code for Noctaris.</p>
        <CodeForm factorId={verified.id} onDone={refresh} label="Code" />
        <p className="mt-4 text-[12.5px] text-faint">Lost your phone? Another admin – or the owner in the Supabase dashboard – can remove the old authenticator (see Admin → 2-step login).</p>
      </div>
    );
  }
  if (s.required && !verified) {
    return <div className="space-y-4"><p role="alert" className="rounded-[8px] bg-sale/10 px-4 py-3 text-[14px] text-sale">2-step login is required for admins. Set up your authenticator app below – until then admin data stays locked.</p><Security /></div>;
  }
  return <>{children}</>;
}

/** Admin tool page: set up / remove the authenticator, switch the requirement on or off. */
export function Security() {
  const [s, setS] = useState<State | null>(null);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const refresh = useCallback(() => { void loadState().then(setS); }, []);
  useEffect(refresh, [refresh]);

  const start = async () => {
    setErr(""); setBusy("enroll");
    // Leftover half-finished set-ups block a new one – remove them first.
    for (const f of s?.factors ?? []) if (f.status !== "verified") await supabase!.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase!.auth.mfa.enroll({ factorType: "totp", friendlyName: `Noctaris admin ${new Date().toISOString().slice(0, 10)}` });
    setBusy("");
    if (error || !data) return setErr(error?.message.includes("disabled") ? "MFA is switched off in Supabase → Authentication → Multi-Factor. Switch TOTP on there first." : `Could not start: ${error?.message ?? ""}`);
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };
  const remove = async (id: string) => {
    if (!window.confirm("Remove this authenticator? You can set up a new one afterwards.")) return;
    setErr(""); setBusy(id);
    const { error } = await supabase!.auth.mfa.unenroll({ factorId: id });
    setBusy("");
    if (error) return setErr(`Not removed: ${error.message}`);
    refresh();
  };
  const setRequired = async (on: boolean) => {
    if (on && !window.confirm("From now on every admin must enter the 6-digit code after signing in. Admins without an authenticator lose admin access until they set one up. Continue?")) return;
    setErr(""); setBusy("req");
    const { error } = await supabase!.from("shop_settings").update({ admin_mfa_required: on }).not("id", "is", null);
    setBusy("");
    if (error) return setErr(error.message.includes("mfa_first") ? "Set up your authenticator and sign in with the code first – then you can switch this on." : error.message);
    refresh();
  };

  if (!s) return <div className="h-40 animate-pulse rounded-tile bg-sunken" />;
  const verified = s.factors.filter((f) => f.status === "verified");
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-[24px] font-bold">2-step login</h1>
        <p className="mt-1 max-w-2xl text-[14px] text-muted">Admins confirm each sign-in with a 6-digit code from an authenticator app (Supabase's built-in MFA – free). Customers are not affected.</p>
      </header>
      {err && <p role="alert" className="rounded-[8px] bg-sale/10 px-4 py-3 text-[14px] text-sale">{err}</p>}
      {s.required === null && <p className="rounded-[8px] bg-low/10 px-4 py-3 text-[14px]">Run <b>supabase/shop40.sql</b> first – then the requirement can be switched on.</p>}

      <section className="rounded-tile border border-line bg-surface p-5">
        <h2 className="flex items-center gap-2 text-[16px] font-bold">
          {verified.length ? <LuShieldCheck className="size-5 text-ok" /> : <LuShieldAlert className="size-5 text-low" />}
          Your authenticator {verified.length ? "is set up" : "is not set up yet"}
        </h2>
        <p className="mt-1 text-[13.5px] text-muted">This session: {s.level === "aal2" ? "confirmed with code" : "password only"}.</p>
        {verified.length > 0 && (
          <ul className="mt-3 divide-y divide-line rounded-[8px] border border-line">
            {verified.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[13.5px]">
                <span>{f.friendly_name ?? "Authenticator"} <span className="text-faint">· added {new Date(f.created_at).toLocaleDateString()}</span></span>
                <button onClick={() => void remove(f.id)} disabled={!!busy || s.level !== "aal2"} title={s.level !== "aal2" ? "Sign in with the code first" : undefined} className="inline-flex items-center gap-1 text-sale hover:underline disabled:opacity-40"><LuTrash2 className="size-4" /> Remove</button>
              </li>
            ))}
          </ul>
        )}
        {!enroll ? (
          <button onClick={() => void start()} disabled={!!busy} className={cn(button({ variant: verified.length ? "outline" : "primary" }), "mt-4")}>
            {busy === "enroll" && <LuLoaderCircle className="size-4 animate-spin" />}{verified.length ? "Add a second authenticator (backup)" : "Set up authenticator app"}
          </button>
        ) : (
          <div className="mt-4 grid gap-4 rounded-[8px] bg-sunken p-4 sm:grid-cols-[180px_1fr]">
            <img src={enroll.qr} alt="QR code for your authenticator app" className="size-[180px] rounded-[6px] bg-white p-2" />
            <div className="space-y-3 text-[13.5px]">
              <ol className="list-decimal space-y-1 pl-5">
                <li>Open your authenticator app and scan the QR code.</li>
                <li>No camera? Enter this key by hand: <code className="select-all break-all rounded bg-surface px-1.5 py-0.5 text-[12.5px]">{enroll.secret}</code></li>
                <li>Type the 6-digit code the app shows.</li>
              </ol>
              <CodeForm factorId={enroll.id} label="Code from the app" onDone={() => { setEnroll(null); refresh(); }} />
            </div>
          </div>
        )}
        <p className="mt-3 text-[12.5px] text-faint">Tip: add a second authenticator (e.g. on a second phone or in a password manager) so a lost phone never locks you out.</p>
      </section>

      <section className="rounded-tile border border-line bg-surface p-5">
        <h2 className="text-[16px] font-bold">Require 2-step login for all admins</h2>
        <p className="mt-1 max-w-2xl text-[13.5px] text-muted">When on, the database only accepts admin actions from a session confirmed with the code – opening the admin page or the API directly is not enough. Only possible from a session confirmed with the code, so you can't lock yourself out.</p>
        <p className="mt-2 text-[13.5px]">Status: <b>{s.required ? "required" : "not required"}</b></p>
        <button onClick={() => void setRequired(!s.required)} disabled={!!busy || s.required === null || (!s.required && (!verified.length || s.level !== "aal2"))} className={cn(button({ variant: s.required ? "outline" : "primary" }), "mt-3")}>
          {busy === "req" && <LuLoaderCircle className="size-4 animate-spin" />}{s.required ? "Turn off" : "Turn on"}
        </button>
        <p className="mt-3 text-[12.5px] text-faint">Emergency (all admins lost their phones): Supabase dashboard → SQL editor → <code>update public.shop_settings set admin_mfa_required = false;</code> then remove the old factor in Authentication → Users.</p>
      </section>
    </div>
  );
}
