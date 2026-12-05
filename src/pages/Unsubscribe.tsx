import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n";
import { supabase } from "../lib/supabase";
import { StateNotice } from "../components/ui/StateNotice";
import { ButtonLink } from "../components/ui/Button";

/** Link from the restock e-mail: turns those e-mails off, no sign-in needed. */
export function Unsubscribe({ token }: { token: string | null }) {
  const { t } = useI18n();
  const [state, setState] = useState<"busy" | "ok" | "bad">("busy");
  useEffect(() => {
    if (!supabase || !token || !/^[0-9a-f-]{36}$/i.test(token)) return setState("bad");
    supabase.rpc("unsubscribe_restock", { p_token: token }).then(({ data, error }) => setState(!error && data ? "ok" : "bad"));
  }, [token]);
  return (
    <div className="container-x py-12">
      {state === "busy" ? (
        <div className="h-40 animate-pulse rounded-tile bg-sunken" />
      ) : state === "ok" ? (
        <StateNotice kind="empty" title={t("notify.unsubOk")} text={t("notify.unsubOkText")} action={<ButtonLink to="/wunschliste">{t("wish.title")}</ButtonLink>} />
      ) : (
        <StateNotice kind="error" title={t("notify.unsubBad")} />
      )}
    </div>
  );
}
