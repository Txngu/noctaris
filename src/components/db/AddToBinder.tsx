import { useEffect, useState } from "react";
import { LuBookOpen, LuCheck } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { Link } from "../../lib/router";
import { addToBinder, fetchMyBinders, type Binder } from "../../data/binders";
import { button } from "../ui/Button";

/** "Put this card into one of my binders" (custom binders only – set binders fill themselves). */
export function AddToBinder({ cardId }: { cardId: number }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [binders, setBinders] = useState<Binder[] | null>(null);
  const [pick, setPick] = useState("");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!user || !supabase) return;
    fetchMyBinders(supabase).then((b) => {
      const custom = b.filter((x) => x.kind === "custom");
      setBinders(custom);
      setPick(custom[0]?.id ?? "");
    }).catch(() => setBinders([]));
  }, [user]);
  if (!user || !binders) return null;
  if (!binders.length) {
    return <p className="text-[13px] text-muted"><LuBookOpen className="mr-1 inline size-4" /> <Link to="/binder" className="font-semibold text-brand hover:underline">{t("binder.createFirst")}</Link></p>;
  }
  const add = async () => {
    if (!supabase || !pick) return;
    setErr(false);
    try {
      await addToBinder(supabase, pick, cardId);
      setDone(true);
      window.setTimeout(() => setDone(false), 2000);
    } catch {
      setErr(true);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <LuBookOpen className="size-4 text-faint" />
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t("binder.title")} className="h-9 min-w-0 flex-1 rounded-[8px] border border-line bg-surface px-2 text-[13.5px]">
        {binders.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <button onClick={add} className={button({ variant: "outline", size: "sm" })}>
        {done ? <LuCheck className="size-4 text-ok" /> : null} {done ? t("binder.added") : t("binder.addToBinder")}
      </button>
      {err && <span className="text-[12.5px] text-sale">{t("db.saveError")}</span>}
    </div>
  );
}
