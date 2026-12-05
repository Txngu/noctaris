import { useEffect, useState } from "react";
import { LuBellRing } from "react-icons/lu";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";

/** "E-mail me when something on my wishlist is back in stock" – stored on the customer's profile. */
export function NotifyToggle() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!user || !supabase) return;
    supabase.from("profiles").select("notify_restock").eq("id", user.id).maybeSingle().then(({ data }) => setOn(data ? !!(data as { notify_restock: boolean }).notify_restock : null));
    // Remember the site language for e-mails.
    supabase.from("profiles").update({ lang }).eq("id", user.id).then(() => undefined);
  }, [user, lang]);
  if (!user || on === null) return null;
  const change = async (v: boolean) => {
    setOn(v);
    const { error } = await supabase!.from("profiles").update({ notify_restock: v }).eq("id", user.id);
    if (error) setOn(!v);
  };
  return (
    <label className="flex items-start gap-3 rounded-[10px] border border-line bg-surface p-3 text-[13.5px]">
      <input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} className="mt-0.5 size-4 accent-[#6d3bf5]" />
      <span>
        <b className="flex items-center gap-1.5"><LuBellRing className="size-4 text-brand" /> {t("notify.label")}</b>
        <span className="text-muted">{t("notify.text")}</span>
      </span>
    </label>
  );
}
