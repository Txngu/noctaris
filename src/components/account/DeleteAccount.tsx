// Account → Settings: the customer deletes their own account (owner, 29 Dec 2026; edge function delete-account,
// shop42.sql). Orders stay 10 years for the accounting rules, everything else of the account is deleted.
import { useState } from "react";
import { LuLoaderCircle, LuTrash2 } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { isNetworkError } from "../../lib/net";
import { cn } from "../../lib/cn";
import { button } from "../ui/Button";

export const DELETED_FLAG = "nx-account-deleted";

export function DeleteAccount() {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [mail, setMail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!user) return null;
  const match = mail.trim().toLowerCase() === (user.email ?? "").toLowerCase();

  const go = async () => {
    if (!supabase || !match || busy) return;
    setBusy(true); setErr("");
    const { data, error } = await supabase.functions.invoke("delete-account", { body: { confirm_email: mail.trim() } });
    let code = (data as { error?: string } | null)?.error ?? "";
    try { code ||= (await (error as { context?: Response })?.context?.json())?.error ?? ""; } catch { /* ignore */ }
    setBusy(false);
    if (!error && (data as { ok?: boolean })?.ok) {
      try { sessionStorage.setItem(DELETED_FLAG, "1"); } catch { /* private mode */ }
      await signOut();
      return;
    }
    setErr(isNetworkError(error) ? t("net.offlineTitle") : code === "admin" ? t("account.deleteAdmin") : t("net.errorText"));
  };

  return (
    <div className="rounded-[10px] border border-line bg-surface p-3 text-[13.5px]">
      <b className="flex items-center gap-1.5"><LuTrash2 aria-hidden="true" className="size-4 text-sale" /> {t("account.deleteTitle")}</b>
      {!open ? (
        <>
          <p className="mt-0.5 text-muted">{t("account.deleteShort")}</p>
          <button type="button" onClick={() => setOpen(true)} className={cn(button({ variant: "outline", size: "sm" }), "mt-2.5")}>{t("account.deleteStart")}</button>
        </>
      ) : (
        <div className="mt-2 space-y-2.5">
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>{t("account.deleteGone")}</li>
            <li>{t("account.deleteKept")}</li>
            <li>{t("account.deleteFinal")}</li>
          </ul>
          <label className="block">
            <span className="mb-1 block font-semibold">{t("account.deleteConfirm", { email: user.email ?? "" })}</span>
            <input type="email" autoComplete="off" value={mail} onChange={(e) => setMail(e.target.value)}
              className="h-10 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px]" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!match || busy} onClick={() => void go()}
              className={cn(button({ size: "sm" }), "bg-sale text-white shadow-none hover:bg-sale/90")}>
              {busy && <LuLoaderCircle className="size-4 animate-spin" />}{t("account.deleteNow")}</button>
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setMail(""); setErr(""); }} className={button({ variant: "ghost", size: "sm" })}>{t("account.deleteCancel")}</button>
          </div>
          <p role="alert" className="text-[12.5px] text-sale">{err}</p>
        </div>
      )}
    </div>
  );
}
